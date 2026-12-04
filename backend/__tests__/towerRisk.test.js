const {
    extractFeatures, fitLogistic, predict, leaveOneProjectOut, bootstrapWithinDiff,
    trainTowerRisk, riskClass, buildReasons, scoreTowers, seededRandom,
} = require('../utils/towerRisk');

const env = (indice, extra = {}) => ({
    rusle: { perdaSoloIndice: indice, fatores: { R: 7000, K: 0.02, C: 0.1, LS: 1 } },
    declividadeMediaGraus: 8,
    declividadeMaxGraus: 12,
    drenagem: { distanciaM: 300, strahler: 1, areaMontanteKm2: 1, densidadeKmKm2: 0.5, solapamento: { classe: 'baixa' } },
    mapbiomas: { classePredominante: 'Pastagem' },
    solo: { ibge: { ordem: 'ARGISSOLO' } },
    ...extra,
});

// Base sintetica: erosao mais provavel com indice RUSLE alto, em 6 empreendimentos.
function syntheticSet(seed = 1) {
    const rnd = seededRandom(seed);
    const rows = [];
    for (let p = 0; p < 6; p += 1) {
        for (let i = 0; i < 40; i += 1) {
            const indice = Math.exp(rnd() * 6);
            const prob = 1 / (1 + Math.exp(-(-3 + 0.8 * Math.log1p(indice))));
            rows.push({ projectId: `P${p}`, towerNumber: String(i), erosao: rnd() < prob ? 1 : 0, env: env(indice, { elevacaoM: rnd() * 1000 }) });
        }
    }
    return rows;
}

describe('towerRisk', () => {
    it('extrai atributos do meio fisico e marca o que falta', () => {
        const f = extractFeatures(env(9));
        expect(f.logRusle).toBeCloseTo(Math.log(10));
        expect(f.usoPastagem).toBe(1);
        expect(f.soloArgissolo).toBe(1);
        expect(f.soloLatossolo).toBe(0);
        expect(f.solapamento).toBe(0);
        const vazio = extractFeatures({});
        expect(vazio.logRusle).toBeNull();
        expect(vazio.usoPastagem).toBeNull();
        expect(Object.keys(vazio)).not.toContain('elevacao');
    });

    it('logistica recupera o sinal e preve probabilidade crescente', () => {
        const rows = syntheticSet().map((r) => ({ ...r, features: extractFeatures(r.env) }));
        const m = fitLogistic(rows, ['logRusle'], { C: 1e6 });
        expect(m.coef.logRusle).toBeGreaterThan(0);
        const baixo = predict(m, { logRusle: Math.log1p(1) }).probabilidade;
        const alto = predict(m, { logRusle: Math.log1p(300) }).probabilidade;
        expect(alto).toBeGreaterThan(baixo);
        // atributo faltando vira a mediana do treino
        expect(predict(m, { logRusle: null }).probabilidade).toBeCloseTo(predict(m, { logRusle: m.medians.logRusle }).probabilidade);
    });

    it('a penalidade L2 encolhe os coeficientes', () => {
        const rows = syntheticSet().map((r) => ({ ...r, features: extractFeatures(r.env) }));
        const livre = fitLogistic(rows, ['logRusle', 'declividade'], { C: 1e6 });
        const forte = fitLogistic(rows, ['logRusle', 'declividade'], { C: 0.001 });
        expect(Math.abs(forte.coef.logRusle)).toBeLessThan(Math.abs(livre.coef.logRusle));
    });

    it('validacao deixa cada empreendimento de fora e o bootstrap e reprodutivel', () => {
        const rows = syntheticSet().map((r) => ({ ...r, features: extractFeatures(r.env) }));
        const preds = leaveOneProjectOut(rows, ['logRusle'], { C: 1e6 });
        expect(preds.every((p) => p !== null && p > 0 && p < 1)).toBe(true);
        const a = bootstrapWithinDiff(rows, preds, preds, { reps: 20, seed: 3 });
        expect(a.media).toBe(0);
        expect(a.probMelhor).toBe(0);
        expect(bootstrapWithinDiff(rows, preds, preds.map((p) => -p), { reps: 20, seed: 3 }))
            .toEqual(bootstrapWithinDiff(rows, preds, preds.map((p) => -p), { reps: 20, seed: 3 }));
    });

    it('treino escolhe a base RUSLE quando o completo nao ganha com folga', () => {
        const out = trainTowerRisk(syntheticSet(), { bootstrapReps: 50 });
        expect(out.escolhido).toBe('rusle');
        expect(out.model.features).toEqual(['logRusle']);
        expect(out.metrics.torres).toBe(240);
        expect(out.metrics.empreendimentos).toBe(6);
        expect(out.metrics.rusle.aucGeral).toBeGreaterThan(0.6);
        expect(out.metrics.indiceRusle.aucGeral).toBeGreaterThan(0.6);
        expect(out.metrics.coeficientesCompleto).toHaveProperty('logRusle');
    });

    it('treino recusa base pequena', () => {
        expect(() => trainTowerRisk(syntheticSet().slice(0, 20))).toThrow(/pequena demais/);
    });

    it('classes de risco pela probabilidade', () => {
        expect(riskClass(0.05)).toBe('baixa');
        expect(riskClass(0.15)).toBe('moderada');
        expect(riskClass(0.25)).toBe('alta');
        expect(riskClass(0.6)).toBe('muito_alta');
        expect(riskClass(NaN)).toBeNull();
    });

    it('motivos: fatores acima da mediana da linha, erosao cadastrada e solapamento', () => {
        const e = env(80, {
            rusle: { perdaSoloIndice: 80, fatores: { R: 7000, K: 0.032, C: 0.2, LS: 3 } },
            declividadeMediaGraus: 18,
            drenagem: { distanciaM: 12, solapamento: { classe: 'muito_alta', motivo: 'rio de porte a menos de 50 m' } },
        });
        const motivos = buildReasons(e, { R: 7000, K: 0.02, C: 0.1, LS: 1 }, { erosaoCadastrada: true });
        expect(motivos[0]).toBe('erosão já cadastrada');
        expect(motivos[1]).toBe('relevo: LS 3,0× a mediana da linha (18°)');
        expect(motivos[2]).toBe('cobertura: pastagem, C 2,0× a mediana');
        expect(motivos[3]).toBe('solo: Argissolo, K 1,6× a mediana');
        expect(motivos[4]).toBe('atenção: rio de porte a 12 m (solapamento de margem, fora do modelo)');
        expect(buildReasons(env(5), { R: 7000, K: 0.02, C: 0.1, LS: 1 })).toEqual([]);
    });

    it('pontua por empreendimento com percentil na linha e pula torre sem RUSLE', () => {
        const model = fitLogistic(syntheticSet().map((r) => ({ ...r, features: extractFeatures(r.env) })), ['logRusle'], { C: 1e6 });
        const scores = scoreTowers(model, [
            { projectId: 'A', towerNumber: '1', env: env(2) },
            { projectId: 'A', towerNumber: '2', env: env(200) },
            { projectId: 'A', towerNumber: '3', env: env(20) },
            { projectId: 'A', towerNumber: '4', env: {} },
            { projectId: 'B', towerNumber: '1', env: env(20) },
        ], { erosaoCadastrada: new Set(['A|2']) });
        expect(scores).toHaveLength(4);
        const a2 = scores.find((s) => s.projectId === 'A' && s.towerNumber === '2');
        expect(a2.percentilLinha).toBe(100);
        expect(a2.motivos).toContain('erosão já cadastrada');
        expect(scores.find((s) => s.projectId === 'A' && s.towerNumber === '1').percentilLinha).toBe(0);
        expect(scores.find((s) => s.projectId === 'B').percentilLinha).toBe(100);
        expect(a2.classe).toBe(riskClass(a2.probabilidade));
    });
});
