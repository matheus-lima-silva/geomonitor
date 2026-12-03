// Validacao do indice RUSLE contra torres vistoriadas (Fase 6,
// docs/plans/erosao-acessos-geodados.md). Funcoes puras: a consulta fica em
// towerEnvironmentRepository.listForRusleValidation.
//
// AUC (Mann-Whitney): chance de uma torre com erosao ter valor maior que uma sem
// erosao. 0,5 = acaso, 1,0 = separacao perfeita. Empates contam meio.

/** rows: [{ erosao: 0|1, valor }] -> { auc, positivos, negativos } (auc null se faltar um grupo) */
function computeAuc(rows) {
    const pos = [];
    const neg = [];
    rows.forEach((r) => {
        if (!Number.isFinite(r.valor)) return;
        (r.erosao ? pos : neg).push(r.valor);
    });
    if (pos.length === 0 || neg.length === 0) return { auc: null, positivos: pos.length, negativos: neg.length };
    let score = 0;
    pos.forEach((a) => neg.forEach((b) => { score += a > b ? 1 : a === b ? 0.5 : 0; }));
    return { auc: score / (pos.length * neg.length), positivos: pos.length, negativos: neg.length };
}

/**
 * AUC so com pares do mesmo grupo (ex.: empreendimento), para tirar o efeito de
 * comparar regioes diferentes. rows: [{ grupo, erosao, valor }]
 */
function computeAucWithinGroups(rows) {
    const groups = new Map();
    rows.forEach((r) => {
        if (!Number.isFinite(r.valor)) return;
        if (!groups.has(r.grupo)) groups.set(r.grupo, { pos: [], neg: [] });
        groups.get(r.grupo)[r.erosao ? 'pos' : 'neg'].push(r.valor);
    });
    let score = 0;
    let pares = 0;
    groups.forEach(({ pos, neg }) => {
        pos.forEach((a) => neg.forEach((b) => { score += a > b ? 1 : a === b ? 0.5 : 0; pares += 1; }));
    });
    return { auc: pares ? score / pares : null, pares };
}

/** Taxa de erosao por classe. rows: [{ erosao, classe }] -> [{ classe, comErosao, total, taxa }] */
function erosionRateByClass(rows, classes = ['baixa', 'moderada', 'alta', 'muito_alta']) {
    return classes.map((classe) => {
        const subset = rows.filter((r) => r.classe === classe);
        const comErosao = subset.filter((r) => r.erosao).length;
        return { classe, comErosao, total: subset.length, taxa: subset.length ? comErosao / subset.length : null };
    });
}

const MEDIDAS_VALIDACAO = [
    ['indice', 'Indice RUSLE'],
    ['ls', 'LS gravado na RUSLE'],
    ['indiceRampa', 'Indice com LS rampa 50 m'],
    ['indiceFluxo', 'Indice com LS por fluxo'],
    ['lsRampa', 'LS rampa 50 m'],
    ['lsFluxo', 'LS por fluxo acumulado'],
    ['drenagemProximidade', 'Proximidade da drenagem'],
    ['drenagemDensidade', 'Densidade de drenagem'],
    ['drenagemStrahler', 'Strahler da drenagem'],
    ['declividadeCopernicus', 'Declividade Copernicus'],
    ['declividadeAnadem', 'Declividade ANADEM'],
    ['c', 'C (cobertura)'],
    ['k', 'K (solo)'],
    ['r', 'R (chuva)'],
];

/**
 * Resumo da validacao a partir das linhas de listForRusleValidation: AUC geral e
 * dentro do empreendimento de cada medida e taxa de erosao por classe. Os dois LS
 * (rampa e fluxo) sao recalculados aqui para comparar no mesmo conjunto de torres.
 */
function summarizeRusleValidation(rawRows) {
    // require tardio: soilErosion nao depende deste modulo, mas evita ciclo futuro
    const { lsFactor } = require('./soilErosion');
    const rows = (rawRows || [])
        .filter((r) => Number.isFinite(r.indice))
        .map((r) => {
            const lsRampa = lsFactor(r.declividadeCopernicus);
            const base = [r.r, r.k, r.c].every(Number.isFinite) ? r.r * r.k * r.c : null;
            return {
                ...r,
                lsRampa,
                indiceRampa: base !== null && Number.isFinite(lsRampa) ? base * lsRampa : null,
                indiceFluxo: base !== null && Number.isFinite(r.lsFluxo) ? base * r.lsFluxo : null,
                // mais perto = maior risco: AUC compara valores maiores
                drenagemProximidade: Number.isFinite(r.drenagemDistanciaM) ? -r.drenagemDistanciaM : null,
            };
        });
    const round = (v) => (v === null ? null : Math.round(v * 1000) / 1000);
    const medidas = MEDIDAS_VALIDACAO.map(([campo, nome]) => {
        const base = rows.map((r) => ({ grupo: r.projectId, erosao: r.erosao, valor: r[campo] }));
        const geral = computeAuc(base);
        const dentro = computeAucWithinGroups(base);
        return { campo, nome, aucGeral: round(geral.auc), aucDentroDoEmpreendimento: round(dentro.auc), pares: dentro.pares };
    });
    return {
        torres: rows.length,
        comErosao: rows.filter((r) => r.erosao).length,
        medidas,
        taxaPorClasse: erosionRateByClass(rows),
    };
}

module.exports = {
    MEDIDAS_VALIDACAO,
    summarizeRusleValidation,
    computeAuc,
    computeAucWithinGroups,
    erosionRateByClass,
};
