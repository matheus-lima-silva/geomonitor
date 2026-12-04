// Atualizacao preguicosa da chuva por celula (Fase 8). O homelab nao tem cron:
// a leitura dos alertas dispara a atualizacao quando o retrato passa de
// MAX_AGE_MS, uma de cada vez (single-flight), e uma falha espera COOLDOWN_MS
// antes de tentar de novo para nao martelar o Open-Meteo (limite gratuito de
// 10 mil chamadas/dia; cada celula conta como uma chamada, ~500 celulas).

const { CELL_SIZE, FORECAST_DAYS, LOOKBACK_DAYS } = require('./rainEvents');
const { fetchRainCells } = require('./openMeteo');

const MAX_AGE_MS = Number(process.env.RAIN_MAX_AGE_MS) || 6 * 60 * 60 * 1000;
const COOLDOWN_MS = 15 * 60 * 1000;

let inflight = null;
let lastFailureAt = 0;

function isStale(status, now = Date.now(), maxAgeMs = MAX_AGE_MS) {
    if (!status || !status.cells || !status.oldest) return true;
    return now - Date.parse(status.oldest) > maxAgeMs;
}

/** Busca e grava a chuva de todas as celulas com torres. Devolve quantas gravou. */
function refreshRain({ repository, fetchImpl, now = Date.now } = {}) {
    if (inflight) return inflight;
    inflight = (async () => {
        try {
            const cells = await repository.listTowerCells(CELL_SIZE);
            const rain = await fetchRainCells(cells, { pastDays: LOOKBACK_DAYS, forecastDays: FORECAST_DAYS, fetchImpl });
            const byId = new Map(rain.map((r) => [r.cellId, r.days]));
            const saved = await repository.replaceCells(cells.map((c) => ({ ...c, days: byId.get(c.cellId) || [] })));
            lastFailureAt = 0;
            return saved;
        } catch (error) {
            lastFailureAt = now();
            throw error;
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

/**
 * Garante um retrato recente. Sem retrato nenhum, espera a primeira busca; com
 * retrato velho, atualiza em segundo plano e devolve na hora. Nunca lanca.
 * Retorna { atualizando, erro }.
 */
async function ensureFreshRain({ repository, fetchImpl, now = Date.now, logger = console } = {}) {
    const status = await repository.getStatus();
    if (!isStale(status, now())) return { atualizando: false, erro: null };
    if (!inflight && lastFailureAt && now() - lastFailureAt < COOLDOWN_MS) {
        return { atualizando: false, erro: 'Open-Meteo indisponivel na ultima tentativa; nova tentativa em alguns minutos.' };
    }
    const job = refreshRain({ repository, fetchImpl, now });
    if (!status.cells) {
        try {
            await job;
            return { atualizando: false, erro: null };
        } catch (error) {
            logger.error('[rain] falha ao buscar a chuva:', error?.message || error);
            return { atualizando: false, erro: 'Nao foi possivel buscar a chuva no Open-Meteo.' };
        }
    }
    job.catch((error) => logger.error('[rain] falha ao atualizar a chuva:', error?.message || error));
    return { atualizando: true, erro: null };
}

function resetRainRefreshState() {
    inflight = null;
    lastFailureAt = 0;
}

module.exports = {
    COOLDOWN_MS,
    MAX_AGE_MS,
    ensureFreshRain,
    isStale,
    refreshRain,
    resetRainRefreshState,
};
