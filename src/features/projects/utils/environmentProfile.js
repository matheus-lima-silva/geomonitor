// Meio fisico ao longo da linha (ilustracao no cadastro do empreendimento).
// Funcoes puras: montam as linhas por torre a partir do tower-environment, as
// classes de cada indicador, os trechos de solo e o resumo por classe de solo.
import { compareTowerNumbers } from './kmlUtils';

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Classe de erodibilidade da Embrapa (texto do mapa) normalizada. */
export function normalizeErodibilityClass(raw) {
  const t = String(raw || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!t) return null;
  if (t.startsWith('muito baixa')) return 'muito_baixa';
  if (t.startsWith('baixa')) return 'baixa';
  if (t.startsWith('media')) return 'media';
  if (t.startsWith('muito alta') || t.startsWith('extremamente')) return 'muito_alta';
  if (t.startsWith('alta')) return 'alta';
  return 'sem_solo'; // agua, area urbana, afloramento de rocha
}

const SOIL_LABELS = {
  LATOSSOLO: 'Latossolo', ARGISSOLO: 'Argissolo', NEOSSOLO: 'Neossolo', CAMBISSOLO: 'Cambissolo',
  PLANOSSOLO: 'Planossolo', GLEISSOLO: 'Gleissolo', NITOSSOLO: 'Nitossolo', PLINTOSSOLO: 'Plintossolo',
  CHERNOSSOLO: 'Chernossolo', LUVISSOLO: 'Luvissolo', ESPODOSSOLO: 'Espodossolo', ORGANOSSOLO: 'Organossolo',
  VERTISSOLO: 'Vertissolo',
};

export function soilLabel(order) {
  if (!order) return 'Sem classe';
  return SOIL_LABELS[order] || order.charAt(0) + order.slice(1).toLowerCase();
}

/**
 * Classe do risco dinamico (Fase 8): alerta observado, senao previsto, senao sem
 * alerta; null quando a torre nao tem chuva (sem risco calculado ou sem celula).
 */
export function rainClass(item) {
  if (!item || !item.chuva) return null;
  if (item.nivel) return item.nivel;
  if (item.previsto) return 'previsto';
  return 'sem_alerta';
}

/** Linhas por torre, na ordem natural das torres, juntando cadastro, meio fisico, risco e chuva. */
export function buildProfileRows(project, environmentItems = [], riskItems = [], rainItems = []) {
  const byTower = new Map();
  environmentItems.forEach((item) => {
    const key = String(item?.towerNumber ?? '').trim();
    if (key) byTower.set(key, item);
  });
  const riskByTower = new Map();
  riskItems.forEach((item) => {
    const key = String(item?.towerNumber ?? '').trim();
    if (key) riskByTower.set(key, item);
  });
  const rainByTower = new Map();
  rainItems.forEach((item) => {
    const key = String(item?.towerNumber ?? '').trim();
    if (key) rainByTower.set(key, item);
  });
  const towers = Array.isArray(project?.torresCoordenadas) ? project.torresCoordenadas : [];
  return towers
    .map((t) => {
      const numero = String(t?.numero ?? '').trim();
      const env = byTower.get(numero) || null;
      const risco = riskByTower.get(numero) || null;
      const chuva = rainByTower.get(numero) || null;
      const solo = env?.solo || null;
      const rusle = env?.rusle && typeof env.rusle === 'object' ? env.rusle : null;
      const drenagem = env?.drenagem || null;
      const urbana = Boolean(solo?.areaUrbana || rusle?.urbano);
      return {
        numero,
        latitude: num(t?.latitude),
        longitude: num(t?.longitude),
        temDados: Boolean(env),
        elevacaoM: num(env?.elevacaoM),
        declividadeGraus: num(env?.declividadeMediaGraus),
        k: num(solo?.k),
        classeK: urbana ? 'sem_solo' : normalizeErodibilityClass(solo?.classeErodibilidade),
        soloOrdem: urbana ? 'AREA_URBANA' : (solo?.ibge?.ordem || null),
        soloLegenda: solo?.ibge?.legenda || null,
        rusleClasse: rusle?.classe || null,
        rusleIndice: num(rusle?.perdaSoloIndice),
        solapamentoClasse: drenagem?.solapamento?.classe || null,
        drenagemDistanciaM: num(drenagem?.distanciaM),
        drenagemNome: drenagem?.nome || null,
        uso: env?.mapbiomas?.classePredominante || null,
        riscoProbabilidade: num(risco?.probabilidade),
        riscoClasse: risco?.classe || null,
        riscoPercentil: num(risco?.percentilLinha),
        riscoMotivos: Array.isArray(risco?.motivos) ? risco.motivos : [],
        chuvaClasse: rainClass(chuva),
        chuva72h: num(chuva?.chuva?.max72h),
        chuvaPrevisao72h: num(chuva?.chuva?.previsao72h),
        chuvaDataEvento: chuva?.chuva?.dataEvento || null,
      };
    })
    .filter((r) => r.numero && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .sort((a, b) => compareTowerNumbers(a.numero, b.numero));
}

export const FOUR_CLASSES = ['baixa', 'moderada', 'alta', 'muito_alta'];

const FOUR_LABELS = { baixa: 'Baixa', moderada: 'Moderada', alta: 'Alta', muito_alta: 'Muito alta' };

export const INDICATORS = {
  risco: {
    label: 'Risco de erosão (modelo)',
    barLabel: 'Probabilidade de erosão (%)',
    classes: FOUR_CLASSES,
    classLabels: FOUR_LABELS,
    classOf: (r) => r.riscoClasse,
    valueOf: (r) => (r.riscoProbabilidade === null ? null : r.riscoProbabilidade * 100),
    format: (v) => `${Math.round(v)}%`,
    nota: 'Chance de uma torre vistoriada ter erosão, calibrada nas vistorias e erosões cadastradas (modelo estatístico da Fase 7). Até 10% baixa, 10–20% moderada, 20–30% alta, acima de 30% muito alta. Serve para ordenar vistorias.',
  },
  chuva: {
    label: 'Risco dinâmico (chuva)',
    barLabel: 'Maior chuva em 3 dias, últimos 7 dias (mm)',
    classes: ['vistoriar', 'atencao', 'previsto', 'sem_alerta'],
    classLabels: {
      vistoriar: 'Vistoriar após o evento', atencao: 'Atenção', previsto: 'Evento previsto (3 dias)', sem_alerta: 'Sem alerta',
    },
    classOf: (r) => r.chuvaClasse,
    valueOf: (r) => r.chuva72h,
    format: (v) => `${Math.round(v)} mm`,
    nota: 'Chuva dos últimos 7 dias e previsão de 3 dias (Open-Meteo, grade de 0,25°) cruzada com o risco da torre. Evento forte: 50 mm em 1 dia ou 80 mm em 3 dias; moderado: 30 mm ou 50 mm. Torre de risco muito alto pede vistoria com evento moderado; alto, com evento forte. Limiares provisórios, ainda sem validação.',
  },
  erodibilidade: {
    label: 'Erodibilidade do solo (K)',
    barLabel: 'Fator K [t·h/(MJ·mm)]',
    classes: ['muito_baixa', 'baixa', 'media', 'alta', 'muito_alta', 'sem_solo'],
    classLabels: { muito_baixa: 'Muito baixa', baixa: 'Baixa', media: 'Média', alta: 'Alta', muito_alta: 'Muito alta', sem_solo: 'Sem solo mapeado' },
    classOf: (r) => r.classeK,
    valueOf: (r) => r.k,
    format: (v) => v.toFixed(3),
    nota: 'Quanto o solo se desagrega e é levado pela chuva (Embrapa Solos 2024). Não considera relevo nem cobertura.',
  },
  rusle: {
    label: 'Suscetibilidade (RUSLE)',
    barLabel: 'Índice RUSLE (relativo)',
    classes: FOUR_CLASSES,
    classLabels: FOUR_LABELS,
    classOf: (r) => r.rusleClasse,
    valueOf: (r) => r.rusleIndice,
    format: (v) => v.toFixed(1),
    nota: 'Chuva x solo x relevo x cobertura. Índice relativo para priorizar vistorias, não é perda de solo medida.',
  },
  solapamento: {
    label: 'Solapamento de margem',
    barLabel: 'Distância ao curso d’água (m, invertida)',
    classes: FOUR_CLASSES,
    classLabels: FOUR_LABELS,
    classOf: (r) => r.solapamentoClasse,
    // barra maior = mais perto do curso d'agua
    valueOf: (r) => (r.drenagemDistanciaM === null ? null : Math.max(0, 500 - Math.min(r.drenagemDistanciaM, 500))),
    format: (v) => `${Math.round(500 - v)} m`,
    nota: 'Erosão de margem pela força do rio: distância ao curso d’água mais próximo e porte dele (ANA, BHO 6).',
  },
  declividade: {
    label: 'Declividade',
    barLabel: 'Declividade média (graus)',
    classes: ['ate_5', 'de_5_a_10', 'de_10_a_20', 'acima_20'],
    classLabels: { ate_5: 'Até 5°', de_5_a_10: '5° a 10°', de_10_a_20: '10° a 20°', acima_20: 'Acima de 20°' },
    classOf: (r) => {
      if (r.declividadeGraus === null) return null;
      if (r.declividadeGraus < 5) return 'ate_5';
      if (r.declividadeGraus < 10) return 'de_5_a_10';
      if (r.declividadeGraus < 20) return 'de_10_a_20';
      return 'acima_20';
    },
    valueOf: (r) => r.declividadeGraus,
    format: (v) => `${v.toFixed(1)}°`,
    nota: 'Declividade média num raio de 50 m da torre (Copernicus DEM, 30 m).',
  },
};

function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/**
 * Pares de torres consecutivas para desenhar a linha no mapa. Pula saltos maiores
 * que maxGapM (ex.: torre "0A" do outro lado da linha, ou trecho sem torres).
 */
export function lineSegments(rows, maxGapM = 3000) {
  const out = [];
  for (let i = 1; i < rows.length; i += 1) {
    if (distanceM(rows[i - 1], rows[i]) <= maxGapM) out.push([rows[i - 1], rows[i]]);
  }
  return out;
}

/** Torres com maior probabilidade de erosao (desempate pela ordem da linha). */
export function rankByRisk(rows, limit = 15) {
  return rows
    .filter((r) => r.riscoProbabilidade !== null)
    .sort((a, b) => (b.riscoProbabilidade - a.riscoProbabilidade) || compareTowerNumbers(a.numero, b.numero))
    .slice(0, limit);
}

/** Trechos contiguos com a mesma classe de solo. */
export function soilSegments(rows) {
  const segs = [];
  rows.forEach((r, index) => {
    const last = segs[segs.length - 1];
    if (last && last.ordem === r.soloOrdem) {
      last.ate = index;
    } else {
      segs.push({ ordem: r.soloOrdem, de: index, ate: index });
    }
  });
  return segs.map((s) => ({ ...s, torreInicial: rows[s.de].numero, torreFinal: rows[s.ate].numero }));
}

/** Erosoes cadastradas do empreendimento, indexadas pela torre. */
export function erosionsByTower(erosions = [], projectId) {
  const map = new Map();
  const id = String(projectId || '').toUpperCase();
  erosions.forEach((e) => {
    const pid = String(e?.projetoId || e?.projectId || '').toUpperCase();
    if (pid !== id || e?._deleted) return;
    const torre = String(e?.torreRef ?? '').trim();
    if (!torre) return;
    if (!map.has(torre)) map.set(torre, []);
    map.get(torre).push(e);
  });
  return map;
}

const median = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Resumo por classe de solo: torres, K mediano, % K alto, declividade, % RUSLE alta e erosoes. */
export function summarizeBySoil(rows, erosionMap = new Map()) {
  const groups = new Map();
  rows.forEach((r) => {
    const key = r.soloOrdem || 'SEM_CLASSE';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  });
  return [...groups.entries()]
    .map(([ordem, rs]) => {
      const ks = rs.map((r) => r.k).filter((v) => v !== null);
      const decl = rs.map((r) => r.declividadeGraus).filter((v) => v !== null);
      const comRusle = rs.filter((r) => r.rusleClasse);
      const erosoes = rs.reduce((acc, r) => acc + (erosionMap.get(r.numero)?.length || 0), 0);
      return {
        ordem,
        label: ordem === 'AREA_URBANA' ? 'Área urbana' : soilLabel(ordem === 'SEM_CLASSE' ? null : ordem),
        torres: rs.length,
        kMediano: median(ks),
        pctKAlto: rs.length ? rs.filter((r) => r.classeK === 'alta' || r.classeK === 'muito_alta').length / rs.length : null,
        declividadeMedia: decl.length ? decl.reduce((a, b) => a + b, 0) / decl.length : null,
        pctRusleAlta: comRusle.length ? comRusle.filter((r) => r.rusleClasse === 'alta' || r.rusleClasse === 'muito_alta').length / comRusle.length : null,
        erosoes,
      };
    })
    .sort((a, b) => b.torres - a.torres);
}

/** Cobertura dos dados, para avisar o que ainda falta calcular. */
export function coverage(rows) {
  return {
    torres: rows.length,
    comMeioFisico: rows.filter((r) => r.temDados).length,
    comK: rows.filter((r) => r.k !== null).length,
    comRusle: rows.filter((r) => r.rusleClasse).length,
    comDrenagem: rows.filter((r) => r.solapamentoClasse).length,
    comRisco: rows.filter((r) => r.riscoClasse).length,
    comChuva: rows.filter((r) => r.chuvaClasse).length,
  };
}

// Cores dos graficos e do mapa (SVG/Leaflet nao usam classes Tailwind; mesmo padrao
// de SEGMENT_STYLE em accessSegments.js).
export const CLASS_COLORS = {
  muito_baixa: '#78be78',
  baixa: '#2e9e57',
  media: '#f0c02a',
  moderada: '#f0be28',
  alta: '#eb6e1e',
  muito_alta: '#c81e28',
  sem_solo: '#9ca3af',
  ate_5: '#2e9e57',
  de_5_a_10: '#f0be28',
  de_10_a_20: '#eb6e1e',
  acima_20: '#c81e28',
  vistoriar: '#c81e28',
  atencao: '#eb6e1e',
  previsto: '#7c5cc4',
  sem_alerta: '#9cc3e6',
};
export const NO_DATA_COLOR = '#d1d5db';

export const SOIL_COLORS = {
  LATOSSOLO: '#c46234',
  ARGISSOLO: '#964b78',
  NEOSSOLO: '#969696',
  CAMBISSOLO: '#b08d57',
  PLANOSSOLO: '#5a8cbe',
  GLEISSOLO: '#3f7f9f',
  NITOSSOLO: '#8c3b2a',
  PLINTOSSOLO: '#a8742e',
  AREA_URBANA: '#6b7280',
};
export const SOIL_FALLBACK_COLOR = '#c7c2b8';

export function classColor(classe) {
  return (classe && CLASS_COLORS[classe]) || NO_DATA_COLOR;
}

export function soilColor(ordem) {
  return (ordem && SOIL_COLORS[ordem]) || SOIL_FALLBACK_COLOR;
}
