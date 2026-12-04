const { ensureFreshRain, isStale, refreshRain, resetRainRefreshState, MAX_AGE_MS, COOLDOWN_MS } = require('../utils/rainRefresh');
const { fetchRainCells } = require('../utils/openMeteo');

function okJson(body) {
    return { ok: true, json: async () => body };
}

function makeRepo(status) {
    return {
        getStatus: jest.fn(async () => status),
        listTowerCells: jest.fn(async () => [
            { cellId: '-91:-181', latitude: -22.625, longitude: -45.125, towers: 3 },
            { cellId: '-92:-185', latitude: -22.875, longitude: -46.125, towers: 1 },
        ]),
        replaceCells: jest.fn(async (cells) => cells.length),
    };
}

const twoPoints = [
    { daily: { time: ['2026-12-03', '2026-12-04'], precipitation_sum: [12.5, null] } },
    { daily: { time: ['2026-12-03', '2026-12-04'], precipitation_sum: [0, 3] } },
];

describe('fetchRainCells', () => {
    it('pede as celulas numa requisicao e mapeia o array na mesma ordem', async () => {
        const fetchImpl = jest.fn(async () => okJson(twoPoints));
        const cells = [{ cellId: 'a', latitude: -22.625, longitude: -45.125 }, { cellId: 'b', latitude: -22.875, longitude: -46.125 }];
        const out = await fetchRainCells(cells, { fetchImpl });
        const url = new URL(fetchImpl.mock.calls[0][0]);
        expect(url.searchParams.get('latitude')).toBe('-22.6250,-22.8750');
        expect(url.searchParams.get('daily')).toBe('precipitation_sum');
        expect(url.searchParams.get('past_days')).toBe('7');
        expect(url.searchParams.get('forecast_days')).toBe('4');
        expect(out).toEqual([
            { cellId: 'a', days: [{ date: '2026-12-03', mm: 12.5 }, { date: '2026-12-04', mm: null }] },
            { cellId: 'b', days: [{ date: '2026-12-03', mm: 0 }, { date: '2026-12-04', mm: 3 }] },
        ]);
    });

    it('divide em lotes de 100 pontos', async () => {
        const cells = Array.from({ length: 150 }, (_, i) => ({ cellId: String(i), latitude: -22, longitude: -45 }));
        const fetchImpl = jest.fn(async (url) => {
            const n = new URL(url).searchParams.get('latitude').split(',').length;
            return okJson(Array.from({ length: n }, () => ({ daily: { time: [], precipitation_sum: [] } })));
        });
        expect(await fetchRainCells(cells, { fetchImpl })).toHaveLength(150);
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it('rejeita resposta com numero de pontos diferente e status de erro', async () => {
        const cells = [{ cellId: 'a', latitude: 1, longitude: 1 }, { cellId: 'b', latitude: 2, longitude: 2 }];
        await expect(fetchRainCells(cells, { fetchImpl: async () => okJson([twoPoints[0]]) })).rejects.toMatchObject({ status: 502 });
        await expect(fetchRainCells(cells, { fetchImpl: async () => ({ ok: false, status: 429 }) })).rejects.toMatchObject({ code: 'WEATHER_UPSTREAM' });
    });
});

describe('rainRefresh', () => {
    beforeEach(() => resetRainRefreshState());

    it('isStale: sem retrato ou mais velho que o limite', () => {
        const now = Date.parse('2026-12-04T12:00:00Z');
        expect(isStale({ cells: 0 }, now)).toBe(true);
        expect(isStale({ cells: 5, oldest: new Date(now - MAX_AGE_MS - 1).toISOString() }, now)).toBe(true);
        expect(isStale({ cells: 5, oldest: new Date(now - 1000).toISOString() }, now)).toBe(false);
    });

    it('sem retrato espera a primeira busca e grava as celulas', async () => {
        const repo = makeRepo({ cells: 0, oldest: null });
        const result = await ensureFreshRain({ repository: repo, fetchImpl: async () => okJson(twoPoints) });
        expect(result).toEqual({ atualizando: false, erro: null });
        expect(repo.replaceCells.mock.calls[0][0][0]).toMatchObject({ cellId: '-91:-181', days: [{ date: '2026-12-03', mm: 12.5 }, { date: '2026-12-04', mm: null }] });
    });

    it('retrato recente nao busca nada', async () => {
        const repo = makeRepo({ cells: 2, oldest: new Date().toISOString() });
        const fetchImpl = jest.fn();
        expect(await ensureFreshRain({ repository: repo, fetchImpl })).toEqual({ atualizando: false, erro: null });
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('retrato velho atualiza em segundo plano, uma vez so', async () => {
        const repo = makeRepo({ cells: 2, oldest: '2026-01-01T00:00:00Z' });
        let release;
        const fetchImpl = jest.fn(() => new Promise((resolve) => { release = () => resolve(okJson(twoPoints)); }));
        const [a, b] = await Promise.all([
            ensureFreshRain({ repository: repo, fetchImpl }),
            ensureFreshRain({ repository: repo, fetchImpl }),
        ]);
        expect(a.atualizando).toBe(true);
        expect(b.atualizando).toBe(true);
        await new Promise((r) => setImmediate(r));
        release();
        await refreshRain({ repository: repo, fetchImpl }); // junta-se ao mesmo job ou roda depois
        expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(2);
        expect(repo.replaceCells).toHaveBeenCalled();
    });

    it('falha da primeira busca nao lanca e respeita o intervalo antes de tentar de novo', async () => {
        const repo = makeRepo({ cells: 0, oldest: null });
        const logger = { error: jest.fn() };
        let t = Date.parse('2026-12-04T12:00:00Z');
        const now = () => t;
        const fetchImpl = jest.fn(async () => ({ ok: false, status: 500 }));
        const first = await ensureFreshRain({ repository: repo, fetchImpl, now, logger });
        expect(first.erro).toMatch(/Open-Meteo/);
        expect(logger.error).toHaveBeenCalled();
        const second = await ensureFreshRain({ repository: repo, fetchImpl, now, logger });
        expect(second.erro).toMatch(/nova tentativa/);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        t += COOLDOWN_MS + 1;
        await ensureFreshRain({ repository: repo, fetchImpl, now, logger });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
});
