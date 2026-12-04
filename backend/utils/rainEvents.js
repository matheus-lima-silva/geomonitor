// Risco dinamico (Fase 8, docs/plans/erosao-acessos-geodados.md): chuva recente
// x risco da torre -> "vistoriar apos evento". Funcoes puras; a busca no
// Open-Meteo fica em utils/openMeteo.js (fetchRainCells), a gravacao em
// repositories/rainRepository.js e a atualizacao preguicosa em utils/rainRefresh.js.
//
// Limiares PROVISORIOS, inspirados nos avisos do INMET (chuva de 30 a 60 mm/dia =
// potencial de dano; acima de 50 mm/dia ja e chuva intensa) e nos limiares de 72 h
// usados para escorregamentos na Serra do Mar. Ainda nao foram validados contra as
// erosoes cadastradas (falta cruzar a data da vistoria com a chuva do ERA5).

const CELL_SIZE = 0.25; // grau (~27 km): a resolucao util do Open-Meteo nessa escala
const LOOKBACK_DAYS = 7;
const FORECAST_DAYS = 3;

const LIMIARES = {
    forte: { mm24h: 50, mm72h: 80 },
    moderado: { mm24h: 30, mm72h: 50 },
};

// nivel do alerta pela classe de risco da torre (Fase 7) e pela intensidade do evento
const MATRIZ = {
    muito_alta: { forte: 'vistoriar', moderado: 'vistoriar' },
    alta: { forte: 'vistoriar', moderado: 'atencao' },
    moderada: { forte: 'atencao', moderado: null },
    baixa: { forte: null, moderado: null },
};

const NIVEL_ORD = { vistoriar: 2, atencao: 1 };

const round1 = (v) => Math.round(v * 10) / 10;

/** Celula da grade que contem o ponto: id estavel e centro (lat/lon). */
function cellOf(lat, lon, size = CELL_SIZE) {
    const blank = (v) => v === null || v === undefined || v === '';
    if (blank(lat) || blank(lon)) return null;
    const la = Number(lat);
    const lo = Number(lon);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    const i = Math.floor(la / size);
    const j = Math.floor(lo / size);
    return { cellId: `${i}:${j}`, latitude: (i + 0.5) * size, longitude: (j + 0.5) * size };
}

function intensity(max24h, max72h) {
    if (max24h >= LIMIARES.forte.mm24h || max72h >= LIMIARES.forte.mm72h) return 'forte';
    if (max24h >= LIMIARES.moderado.mm24h || max72h >= LIMIARES.moderado.mm72h) return 'moderado';
    return null;
}

/** Maior chuva em 1 dia e em 3 dias seguidos, com a data do fim da janela de 72 h. */
function peaks(days) {
    let max24h = 0;
    let max72h = 0;
    let dataEvento = null;
    let dataPico = null;
    days.forEach((d, i) => {
        const mm = Number(d.mm) || 0;
        if (mm > max24h) { max24h = mm; dataPico = d.date; }
        const janela = days.slice(Math.max(0, i - 2), i + 1).reduce((s, x) => s + (Number(x.mm) || 0), 0);
        if (janela > max72h) { max72h = janela; dataEvento = d.date; }
    });
    return { max24h: round1(max24h), max72h: round1(max72h), dataEvento: max72h > 0 ? dataEvento : null, dataPico: max24h > 0 ? dataPico : null };
}

/**
 * Resume a chuva de uma celula: dias ate hoje (observados) e depois de hoje (previsao).
 * days: [{ date: 'YYYY-MM-DD', mm }]; today: 'YYYY-MM-DD' (fuso de Sao Paulo).
 */
function summarizeRain(days = [], today) {
    const valid = (Array.isArray(days) ? days : [])
        .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(String(d.date)) && d.mm !== null && d.mm !== undefined)
        .sort((a, b) => (a.date < b.date ? -1 : 1));
    const observed = valid.filter((d) => d.date <= today).slice(-LOOKBACK_DAYS);
    const forecast = valid.filter((d) => d.date > today).slice(0, FORECAST_DAYS);
    const obs = peaks(observed);
    const prev = peaks(forecast);
    return {
        total7d: round1(observed.reduce((s, d) => s + (Number(d.mm) || 0), 0)),
        max24h: obs.max24h,
        max72h: obs.max72h,
        dataEvento: obs.dataEvento,
        evento: intensity(obs.max24h, obs.max72h),
        previsao24h: prev.max24h,
        previsao72h: prev.max72h,
        previsao: intensity(prev.max24h, prev.max72h),
        dias: observed.length,
    };
}

/**
 * Nivel do alerta para uma torre: 'vistoriar' (evento ja ocorreu), 'atencao' ou null.
 * `previsto` repete a regra para a previsao (antecipar a vistoria ou a equipe).
 */
function dynamicRisk(classe, chuva) {
    if (!chuva) return { nivel: null, previsto: null };
    const linha = MATRIZ[classe] || {};
    return {
        nivel: (chuva.evento && linha[chuva.evento]) || null,
        previsto: (chuva.previsao && linha[chuva.previsao]) || null,
    };
}

function compareNivel(a, b) {
    return (NIVEL_ORD[b] || 0) - (NIVEL_ORD[a] || 0);
}

/** Data de hoje (YYYY-MM-DD) no fuso de Sao Paulo, onde o Open-Meteo agrupa os dias. */
function todayInSaoPaulo(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Junta torres (com classe de risco e celula) e chuva por celula nos alertas.
 * towers: [{ projectId, towerNumber, probabilidade, classe, cellId }]
 * cells: [{ cellId, days }]; names: Map projectId -> nome.
 * Com `allTowers`, devolve todas as torres (para a ilustracao de uma linha);
 * sem, so as com alerta observado ou previsto, limitadas a `limit`.
 */
function buildRainAlerts({ towers = [], cells = [], names = new Map(), today, allTowers = false, limit = 300 }) {
    const rainByCell = new Map(cells.map((c) => [c.cellId, summarizeRain(c.days, today)]));
    const byProject = new Map();
    const out = [];
    const resumo = { vistoriar: 0, atencao: 0, previstos: 0, semChuva: 0 };

    towers.forEach((t) => {
        const chuva = rainByCell.get(t.cellId) || null;
        const { nivel, previsto } = dynamicRisk(t.classe, chuva);
        if (!chuva) resumo.semChuva += 1;
        if (nivel === 'vistoriar') resumo.vistoriar += 1;
        if (nivel === 'atencao') resumo.atencao += 1;
        if (previsto) resumo.previstos += 1;

        let p = byProject.get(t.projectId);
        if (!p) {
            p = {
                projectId: t.projectId,
                nome: names.get(t.projectId) || t.projectId,
                torres: 0, vistoriar: 0, atencao: 0, previstos: 0, maxChuva72h: 0, maxPrevisao72h: 0, dataEvento: null,
            };
            byProject.set(t.projectId, p);
        }
        p.torres += 1;
        if (nivel === 'vistoriar') p.vistoriar += 1;
        if (nivel === 'atencao') p.atencao += 1;
        if (previsto) p.previstos += 1;
        if (chuva && chuva.max72h > p.maxChuva72h) { p.maxChuva72h = chuva.max72h; p.dataEvento = chuva.dataEvento; }
        if (chuva && chuva.previsao72h > p.maxPrevisao72h) p.maxPrevisao72h = chuva.previsao72h;

        if (allTowers || nivel || previsto) {
            out.push({
                projectId: t.projectId,
                towerNumber: t.towerNumber,
                probabilidade: t.probabilidade,
                classe: t.classe,
                nivel,
                previsto,
                chuva: chuva && {
                    max24h: chuva.max24h,
                    max72h: chuva.max72h,
                    total7d: chuva.total7d,
                    dataEvento: chuva.dataEvento,
                    evento: chuva.evento,
                    previsao72h: chuva.previsao72h,
                    previsao: chuva.previsao,
                },
            });
        }
    });

    out.sort((a, b) => compareNivel(a.nivel, b.nivel)
        || compareNivel(a.previsto, b.previsto)
        || b.probabilidade - a.probabilidade);
    const projects = [...byProject.values()]
        .filter((p) => allTowers || p.vistoriar || p.atencao || p.previstos)
        .sort((a, b) => b.vistoriar - a.vistoriar || b.atencao - a.atencao || b.previstos - a.previstos
            || b.maxChuva72h - a.maxChuva72h);

    return {
        resumo,
        projects,
        towers: allTowers ? out : out.slice(0, limit),
        totalTowers: out.length,
    };
}

module.exports = {
    CELL_SIZE,
    FORECAST_DAYS,
    LIMIARES,
    LOOKBACK_DAYS,
    MATRIZ,
    buildRainAlerts,
    cellOf,
    compareNivel,
    dynamicRisk,
    intensity,
    summarizeRain,
    todayInSaoPaulo,
};
