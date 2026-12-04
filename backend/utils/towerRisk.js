// Modelo estatistico de risco de erosao por torre (Fase 7,
// docs/plans/erosao-acessos-geodados.md). Funcoes puras: atributos a partir do
// meio fisico (tower_environment.payload), regressao logistica com penalidade L2,
// validacao deixando um empreendimento de fora, escolha do modelo, probabilidade,
// classe e motivos. Consultas em towerRiskRepository; treino em
// scripts/trainTowerRisk.js.
//
// Regra de escolha: o modelo "rusle" (logistica so com o indice RUSLE) e a base.
// O modelo "completo" (todos os atributos) so substitui a base quando ganha dela
// dentro do empreendimento com folga e com seguranca no bootstrap por
// empreendimento. Com a base atual (nov/2026: 326 torres vistoriadas, 52 com
// erosao) ele nao ganha; o treino deve ser refeito quando entrarem vistorias.

const { computeAuc, computeAucWithinGroups } = require('./rusleValidation');

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const ln = (v) => (v === null || v <= 0 ? null : Math.log(v));
const ln1p = (v) => (v === null || v < 0 ? null : Math.log1p(v));

const SOLAPAMENTO_ORD = { baixa: 0, moderada: 1, alta: 2, muito_alta: 3 };
const USO_AGRICOLA = new Set(['Mosaico de usos', 'Soja', 'Outras lavouras temporarias', 'Cana', 'Cafe', 'Outras lavouras perenes', 'Citrus']);

/**
 * Atributos do modelo completo. A elevacao fica de fora de proposito: na base de
 * treino ela so identifica a regiao (torres baixas = poucas linhas com muita
 * erosao) e nao generaliza para outras linhas.
 */
const FEATURES = [
    { key: 'logRusle', nome: 'Indice RUSLE (log)', of: (e) => ln1p(num(e?.rusle?.perdaSoloIndice)) },
    { key: 'logR', nome: 'Chuva (R, log)', of: (e) => ln(num(e?.rusle?.fatores?.R)) },
    { key: 'k', nome: 'Erodibilidade (K)', of: (e) => num(e?.rusle?.fatores?.K) },
    { key: 'c', nome: 'Cobertura (C)', of: (e) => num(e?.rusle?.fatores?.C) },
    { key: 'logLs', nome: 'Relevo (LS, log)', of: (e) => ln(num(e?.rusle?.fatores?.LS)) },
    { key: 'logLsFluxo', nome: 'LS por fluxo (log)', of: (e) => ln(num(e?.lsFluxo?.ls)) },
    { key: 'declividade', nome: 'Declividade media', of: (e) => num(e?.declividadeMediaGraus) },
    { key: 'declividadeMax', nome: 'Declividade maxima', of: (e) => num(e?.declividadeMaxGraus) },
    { key: 'logDrenagem', nome: 'Distancia a drenagem (log)', of: (e) => ln1p(num(e?.drenagem?.distanciaM)) },
    { key: 'strahler', nome: 'Strahler', of: (e) => num(e?.drenagem?.strahler) },
    { key: 'logAreaMontante', nome: 'Area a montante (log)', of: (e) => ln1p(num(e?.drenagem?.areaMontanteKm2)) },
    { key: 'densidadeDrenagem', nome: 'Densidade de drenagem', of: (e) => num(e?.drenagem?.densidadeKmKm2) },
    { key: 'solapamento', nome: 'Risco de solapamento', of: (e) => SOLAPAMENTO_ORD[e?.drenagem?.solapamento?.classe] ?? null },
    { key: 'usoPastagem', nome: 'Uso: pastagem', of: (e) => (e?.mapbiomas?.classePredominante ? Number(e.mapbiomas.classePredominante === 'Pastagem') : null) },
    { key: 'usoFloresta', nome: 'Uso: formacao natural', of: (e) => (e?.mapbiomas?.classePredominante ? Number(String(e.mapbiomas.classePredominante).startsWith('Forma')) : null) },
    { key: 'usoAgricola', nome: 'Uso: agricola', of: (e) => (e?.mapbiomas?.classePredominante ? Number(USO_AGRICOLA.has(e.mapbiomas.classePredominante)) : null) },
    { key: 'soloArgissolo', nome: 'Solo: Argissolo', of: (e) => soloIs(e, 'ARGISSOLO') },
    { key: 'soloLatossolo', nome: 'Solo: Latossolo', of: (e) => soloIs(e, 'LATOSSOLO') },
    { key: 'soloCambissolo', nome: 'Solo: Cambissolo', of: (e) => soloIs(e, 'CAMBISSOLO') },
    { key: 'soloNeossolo', nome: 'Solo: Neossolo', of: (e) => soloIs(e, 'NEOSSOLO') },
];

function soloIs(env, ordem) {
    const o = env?.solo?.ibge?.ordem;
    return o ? Number(o === ordem) : null;
}

const MODEL_FEATURES = {
    rusle: ['logRusle'],
    completo: FEATURES.map((f) => f.key),
};

/** Vetor de atributos (objeto por chave; null = faltando). */
function extractFeatures(env) {
    const out = {};
    FEATURES.forEach((f) => { out[f.key] = f.of(env); });
    return out;
}

const median = (values) => {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Resolve A x = b (Gauss com pivoteamento parcial). A e b sao copiados. */
function solve(Ain, bin) {
    const n = bin.length;
    const A = Ain.map((row) => [...row]);
    const b = [...bin];
    for (let col = 0; col < n; col += 1) {
        let piv = col;
        for (let r = col + 1; r < n; r += 1) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
        [A[col], A[piv]] = [A[piv], A[col]];
        [b[col], b[piv]] = [b[piv], b[col]];
        const d = A[col][col];
        if (Math.abs(d) < 1e-12) throw new Error('sistema singular no ajuste da logistica');
        for (let r = col + 1; r < n; r += 1) {
            const f = A[r][col] / d;
            if (f === 0) continue;
            for (let c = col; c < n; c += 1) A[r][c] -= f * A[col][c];
            b[r] -= f * b[col];
        }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r -= 1) {
        let s = b[r];
        for (let c = r + 1; c < n; c += 1) s -= A[r][c] * x[c];
        x[r] = s / A[r][r];
    }
    return x;
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/**
 * Regressao logistica com penalidade L2 (mesma forma do scikit-learn: C * soma da
 * log-verossimilhanca + 0,5 * |w|^2, sem penalizar o intercepto), por Newton.
 * Atributos faltando viram a mediana do treino; todos sao padronizados.
 * rows: [{ features: {key: valor|null}, erosao: 0|1 }]
 */
function fitLogistic(rows, featureKeys, { C = 0.3, maxIter = 50 } = {}) {
    const medians = {};
    const means = {};
    const stds = {};
    featureKeys.forEach((k) => {
        const vals = rows.map((r) => r.features[k]).filter((v) => v !== null && v !== undefined);
        medians[k] = median(vals) ?? 0;
        const filled = rows.map((r) => r.features[k] ?? medians[k]);
        const mean = filled.reduce((a, b) => a + b, 0) / (filled.length || 1);
        const sd = Math.sqrt(filled.reduce((a, b) => a + (b - mean) ** 2, 0) / (filled.length || 1));
        means[k] = mean;
        stds[k] = sd > 1e-12 ? sd : 1;
    });
    const X = rows.map((r) => [1, ...featureKeys.map((k) => ((r.features[k] ?? medians[k]) - means[k]) / stds[k])]);
    const y = rows.map((r) => (r.erosao ? 1 : 0));
    const p = featureKeys.length + 1;
    let w = new Array(p).fill(0);
    const lambda = 1 / C;
    for (let it = 0; it < maxIter; it += 1) {
        const grad = new Array(p).fill(0);
        const H = Array.from({ length: p }, () => new Array(p).fill(0));
        X.forEach((xi, i) => {
            const mu = sigmoid(xi.reduce((s, v, j) => s + v * w[j], 0));
            const wi = Math.max(mu * (1 - mu), 1e-10);
            for (let a = 0; a < p; a += 1) {
                grad[a] += (mu - y[i]) * xi[a];
                for (let b = a; b < p; b += 1) H[a][b] += wi * xi[a] * xi[b];
            }
        });
        for (let a = 0; a < p; a += 1) {
            for (let b = 0; b < a; b += 1) H[a][b] = H[b][a];
            if (a > 0) {
                grad[a] += lambda * w[a];
                H[a][a] += lambda;
            }
        }
        const step = solve(H, grad);
        w = w.map((v, j) => v - step[j]);
        if (Math.max(...step.map(Math.abs)) < 1e-8) break;
    }
    return {
        features: featureKeys,
        intercept: w[0],
        coef: Object.fromEntries(featureKeys.map((k, j) => [k, w[j + 1]])),
        medians,
        means,
        stds,
        C,
    };
}

/** Probabilidade e contribuicao de cada atributo (coeficiente x valor padronizado). */
function predict(model, features) {
    let z = model.intercept;
    const contribuicoes = {};
    model.features.forEach((k) => {
        const v = features[k] ?? model.medians[k];
        const c = model.coef[k] * ((v - model.means[k]) / model.stds[k]);
        contribuicoes[k] = c;
        z += c;
    });
    return { probabilidade: sigmoid(z), contribuicoes };
}

/** Previsoes fora da amostra deixando um empreendimento de fora por vez. */
function leaveOneProjectOut(rows, featureKeys, opts) {
    const projects = [...new Set(rows.map((r) => r.projectId))];
    const preds = new Array(rows.length).fill(null);
    projects.forEach((pid) => {
        const train = rows.filter((r) => r.projectId !== pid);
        if (!train.some((r) => r.erosao) || train.every((r) => r.erosao)) return;
        const model = fitLogistic(train, featureKeys, opts);
        rows.forEach((r, i) => {
            if (r.projectId === pid) preds[i] = predict(model, r.features).probabilidade;
        });
    });
    return preds;
}

/** Gerador pseudoaleatorio com semente (mulberry32), para o bootstrap ser reprodutivel. */
function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Bootstrap por empreendimento da diferenca de AUC dentro do empreendimento
 * (desafiante - base), com as previsoes fora da amostra. Sorteia empreendimentos
 * com reposicao (cada copia vira um grupo proprio).
 */
function bootstrapWithinDiff(rows, predA, predB, { reps = 300, seed = 7 } = {}) {
    const rnd = seededRandom(seed);
    const byProject = new Map();
    rows.forEach((r, i) => {
        if (predA[i] === null || predB[i] === null) return;
        if (!byProject.has(r.projectId)) byProject.set(r.projectId, []);
        byProject.get(r.projectId).push(i);
    });
    const projects = [...byProject.keys()];
    const diffs = [];
    for (let b = 0; b < reps; b += 1) {
        const a = [];
        const bb = [];
        for (let s = 0; s < projects.length; s += 1) {
            const pid = projects[Math.floor(rnd() * projects.length)];
            byProject.get(pid).forEach((i) => {
                a.push({ grupo: `${s}`, erosao: rows[i].erosao, valor: predA[i] });
                bb.push({ grupo: `${s}`, erosao: rows[i].erosao, valor: predB[i] });
            });
        }
        const auA = computeAucWithinGroups(a).auc;
        const auB = computeAucWithinGroups(bb).auc;
        if (auA !== null && auB !== null) diffs.push(auA - auB);
    }
    if (!diffs.length) return { media: null, probMelhor: null, reps: 0 };
    return {
        media: diffs.reduce((s, v) => s + v, 0) / diffs.length,
        probMelhor: diffs.filter((d) => d > 0).length / diffs.length,
        reps: diffs.length,
    };
}

const round3 = (v) => (v === null || v === undefined ? null : Math.round(v * 1000) / 1000);

function aucs(rows, preds) {
    const base = rows.map((r, i) => ({ grupo: r.projectId, erosao: r.erosao, valor: preds[i] ?? NaN }));
    return {
        aucGeral: round3(computeAuc(base).auc),
        aucDentroDoEmpreendimento: round3(computeAucWithinGroups(base).auc),
    };
}

// Folga minima para o modelo completo substituir a base.
const PROMOCAO = { ganhoMinimoDentro: 0.02, perdaMaximaGeral: 0.01, probMelhorMinima: 0.8 };

/**
 * Treina e escolhe o modelo. trainingRows: [{ projectId, towerNumber, erosao, env }].
 * So entram torres com indice RUSLE (a base precisa dele).
 */
function trainTowerRisk(trainingRows, { C = 0.3, bootstrapReps = 300 } = {}) {
    const rows = trainingRows
        .map((r) => ({ projectId: r.projectId, towerNumber: r.towerNumber, erosao: r.erosao ? 1 : 0, features: extractFeatures(r.env) }))
        .filter((r) => r.features.logRusle !== null);
    const positivos = rows.filter((r) => r.erosao).length;
    if (rows.length < 30 || positivos < 10) {
        throw new Error(`base de treino pequena demais: ${rows.length} torre(s), ${positivos} com erosao (minimo 30 e 10)`);
    }
    const predBase = leaveOneProjectOut(rows, MODEL_FEATURES.rusle, { C: 1e6 });
    const predFull = leaveOneProjectOut(rows, MODEL_FEATURES.completo, { C });
    const metricBase = aucs(rows, predBase);
    const metricFull = aucs(rows, predFull);
    const boot = bootstrapWithinDiff(rows, predFull, predBase, { reps: bootstrapReps });
    const promove = metricFull.aucDentroDoEmpreendimento !== null
        && metricBase.aucDentroDoEmpreendimento !== null
        && metricFull.aucDentroDoEmpreendimento >= metricBase.aucDentroDoEmpreendimento + PROMOCAO.ganhoMinimoDentro
        && metricFull.aucGeral >= metricBase.aucGeral - PROMOCAO.perdaMaximaGeral
        && (boot.probMelhor ?? 0) >= PROMOCAO.probMelhorMinima;
    const escolhido = promove ? 'completo' : 'rusle';
    const model = fitLogistic(rows, MODEL_FEATURES[escolhido], { C: escolhido === 'rusle' ? 1e6 : C });
    return {
        escolhido,
        model,
        metrics: {
            torres: rows.length,
            comErosao: positivos,
            empreendimentos: new Set(rows.map((r) => r.projectId)).size,
            validacao: 'deixando um empreendimento de fora',
            // referencia: o proprio indice, sem ajuste (nao passa pela validacao)
            indiceRusle: aucs(rows, rows.map((r) => r.features.logRusle)),
            rusle: metricBase,
            completo: { ...metricFull, C },
            bootstrapDentro: { diferencaMedia: round3(boot.media), probMelhor: round3(boot.probMelhor), reps: boot.reps },
            regraPromocao: PROMOCAO,
            coeficientesCompleto: Object.fromEntries(
                Object.entries(fitLogistic(rows, MODEL_FEATURES.completo, { C }).coef).map(([k, v]) => [k, round3(v)]),
            ),
        },
    };
}

const RISK_CLASSES = [
    { classe: 'baixa', ate: 0.10 },
    { classe: 'moderada', ate: 0.20 },
    { classe: 'alta', ate: 0.30 },
    { classe: 'muito_alta', ate: Infinity },
];

function riskClass(probabilidade) {
    if (!Number.isFinite(probabilidade)) return null;
    return RISK_CLASSES.find((c) => probabilidade < c.ate).classe;
}

const fmt = (v, d = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Motivos legiveis: fatores da RUSLE bem acima da mediana do empreendimento,
 * erosao ja cadastrada e risco de solapamento alto (este fora do modelo, por nao
 * ter validacao). medianas: { R, K, LS, C } do empreendimento.
 */
function buildReasons(env, medianas = {}, { erosaoCadastrada = false } = {}) {
    const motivos = [];
    const f = env?.rusle?.fatores || {};
    const ratio = (k) => (num(f[k]) !== null && num(medianas[k]) > 0 ? num(f[k]) / num(medianas[k]) : null);
    const rLs = ratio('LS');
    if (rLs !== null && rLs >= 1.5) {
        const decl = num(env?.declividadeMediaGraus);
        motivos.push({ peso: rLs, texto: `relevo: LS ${fmt(rLs)}× a mediana da linha${decl !== null ? ` (${Math.round(decl)}°)` : ''}` });
    }
    const rC = ratio('C');
    if (rC !== null && rC >= 1.5) {
        const uso = env?.mapbiomas?.classePredominante;
        motivos.push({ peso: rC, texto: `cobertura: ${uso ? `${uso.toLowerCase()}, ` : ''}C ${fmt(rC)}× a mediana` });
    }
    const rK = ratio('K');
    if (rK !== null && rK >= 1.3) {
        const ordem = env?.solo?.ibge?.ordem;
        const solo = ordem ? `${ordem.charAt(0)}${ordem.slice(1).toLowerCase()}, ` : '';
        motivos.push({ peso: rK, texto: `solo: ${solo}K ${fmt(rK)}× a mediana` });
    }
    const rR = ratio('R');
    if (rR !== null && rR >= 1.2) motivos.push({ peso: rR, texto: `chuva: R ${fmt(rR)}× a mediana` });
    motivos.sort((a, b) => b.peso - a.peso);
    const textos = motivos.map((m) => m.texto);
    if (erosaoCadastrada) textos.unshift('erosão já cadastrada');
    const solap = env?.drenagem?.solapamento;
    if (solap && (solap.classe === 'alta' || solap.classe === 'muito_alta')) {
        const dist = num(env?.drenagem?.distanciaM);
        const porte = String(solap.motivo || '').startsWith('rio de porte') ? 'rio de porte' : 'curso d’água';
        textos.push(`atenção: ${porte}${dist !== null ? ` a ${Math.round(dist)} m` : ''} (solapamento de margem, fora do modelo)`);
    }
    return textos;
}

/**
 * Pontua todas as torres com o modelo escolhido. envRows: [{ projectId,
 * towerNumber, env }]; erosaoCadastrada: Set "PROJ|torre". Torre sem indice
 * RUSLE fica de fora. Retorna [{ projectId, towerNumber, probabilidade, classe,
 * percentilLinha, motivos }].
 */
function scoreTowers(model, envRows, { erosaoCadastrada = new Set() } = {}) {
    const byProject = new Map();
    envRows.forEach((r) => {
        if (!byProject.has(r.projectId)) byProject.set(r.projectId, []);
        byProject.get(r.projectId).push(r);
    });
    const out = [];
    byProject.forEach((rows, projectId) => {
        const fatores = { R: [], K: [], LS: [], C: [] };
        rows.forEach((r) => Object.keys(fatores).forEach((k) => {
            const v = num(r.env?.rusle?.fatores?.[k]);
            if (v !== null) fatores[k].push(v);
        }));
        const medianas = Object.fromEntries(Object.entries(fatores).map(([k, vs]) => [k, median(vs)]));
        const scored = rows
            .map((r) => {
                const features = extractFeatures(r.env);
                if (features.logRusle === null) return null;
                const { probabilidade } = predict(model, features);
                return {
                    projectId,
                    towerNumber: r.towerNumber,
                    probabilidade: Math.round(probabilidade * 10000) / 10000,
                    classe: riskClass(probabilidade),
                    motivos: buildReasons(r.env, medianas, { erosaoCadastrada: erosaoCadastrada.has(`${projectId}|${r.towerNumber}`) }),
                };
            })
            .filter(Boolean);
        const sorted = [...scored].map((s) => s.probabilidade).sort((a, b) => a - b);
        scored.forEach((s) => {
            const abaixo = sorted.filter((v) => v < s.probabilidade).length;
            s.percentilLinha = sorted.length > 1 ? Math.round((abaixo / (sorted.length - 1)) * 100) : 100;
            out.push(s);
        });
    });
    return out;
}

module.exports = {
    FEATURES,
    MODEL_FEATURES,
    PROMOCAO,
    RISK_CLASSES,
    extractFeatures,
    fitLogistic,
    predict,
    leaveOneProjectOut,
    bootstrapWithinDiff,
    trainTowerRisk,
    riskClass,
    buildReasons,
    scoreTowers,
    seededRandom,
};
