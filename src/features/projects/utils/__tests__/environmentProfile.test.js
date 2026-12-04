import { describe, expect, it } from 'vitest';
import {
  INDICATORS, buildProfileRows, coverage, rainClass, erosionsByTower, lineSegments, normalizeErodibilityClass, rankByRisk, soilLabel, soilSegments, summarizeBySoil,
} from '../environmentProfile';

const project = {
  id: 'BFLCHP',
  torresCoordenadas: [
    { numero: '10', latitude: '-22.60', longitude: '-44.90' },
    { numero: '2', latitude: '-22.63', longitude: '-45.02' },
    { numero: '0', latitude: '-22.634', longitude: '-45.034' },
    { numero: '11', latitude: '-22.59', longitude: '-44.88' },
    { numero: 'X', latitude: '', longitude: '' },
  ],
};
const env = [
  { towerNumber: '0', elevacaoM: 570, declividadeMediaGraus: 3, solo: { k: 0.009, classeErodibilidade: 'Baixa', ibge: { ordem: 'LATOSSOLO' } }, rusle: { classe: 'moderada', perdaSoloIndice: 8 }, drenagem: { distanciaM: 400, solapamento: { classe: 'baixa' } } },
  { towerNumber: '2', elevacaoM: 600, declividadeMediaGraus: 21, solo: { k: 0.012, classeErodibilidade: 'Baixa', ibge: { ordem: 'LATOSSOLO' } }, rusle: { classe: 'muito_alta', perdaSoloIndice: 80 } },
  { towerNumber: '10', elevacaoM: 480, declividadeMediaGraus: 12, solo: { k: 0.032, classeErodibilidade: 'Alta', ibge: { ordem: 'ARGISSOLO' } }, rusle: { classe: 'alta', perdaSoloIndice: 30 }, drenagem: { distanciaM: 20, solapamento: { classe: 'alta' } } },
  { towerNumber: '11', solo: { k: null, classeErodibilidade: 'Área urbana', areaUrbana: true }, rusle: { classe: 'baixa', urbano: true, perdaSoloIndice: 0 } },
];

describe('environmentProfile', () => {
  it('monta as linhas na ordem natural das torres e ignora torres sem coordenada', () => {
    const rows = buildProfileRows(project, env);
    expect(rows.map((r) => r.numero)).toEqual(['0', '2', '10', '11']);
    expect(rows[2]).toMatchObject({ k: 0.032, classeK: 'alta', soloOrdem: 'ARGISSOLO', rusleClasse: 'alta', solapamentoClasse: 'alta', drenagemDistanciaM: 20 });
    expect(rows[3]).toMatchObject({ classeK: 'sem_solo', soloOrdem: 'AREA_URBANA' });
  });

  it('normaliza as classes de erodibilidade da Embrapa', () => {
    expect(normalizeErodibilityClass('Muito baixa')).toBe('muito_baixa');
    expect(normalizeErodibilityClass('Média')).toBe('media');
    expect(normalizeErodibilityClass('Extremamente alta')).toBe('muito_alta');
    expect(normalizeErodibilityClass("Corpo d'água")).toBe('sem_solo');
    expect(normalizeErodibilityClass('')).toBeNull();
    expect(soilLabel('ARGISSOLO')).toBe('Argissolo');
    expect(soilLabel(null)).toBe('Sem classe');
  });

  it('indicadores: classe e valor de cada torre', () => {
    const [t0, t2, t10] = buildProfileRows(project, env);
    expect(INDICATORS.erodibilidade.classOf(t10)).toBe('alta');
    expect(INDICATORS.declividade.classOf(t2)).toBe('acima_20');
    expect(INDICATORS.declividade.classOf(t0)).toBe('ate_5');
    expect(INDICATORS.solapamento.valueOf(t10)).toBe(480);
    expect(INDICATORS.solapamento.format(480)).toBe('20 m');
    expect(INDICATORS.solapamento.valueOf(t2)).toBeNull();
  });

  it('trechos de solo contiguos e erosoes por torre do empreendimento', () => {
    const rows = buildProfileRows(project, env);
    expect(soilSegments(rows)).toEqual([
      { ordem: 'LATOSSOLO', de: 0, ate: 1, torreInicial: '0', torreFinal: '2' },
      { ordem: 'ARGISSOLO', de: 2, ate: 2, torreInicial: '10', torreFinal: '10' },
      { ordem: 'AREA_URBANA', de: 3, ate: 3, torreInicial: '11', torreFinal: '11' },
    ]);
    const map = erosionsByTower([
      { id: 'E1', projetoId: 'BFLCHP', torreRef: '2' },
      { id: 'E2', projetoId: 'bflchp', torreRef: '2' },
      { id: 'E3', projetoId: 'OUTRA', torreRef: '2' },
      { id: 'E4', projetoId: 'BFLCHP', torreRef: '10', _deleted: true },
    ], 'BFLCHP');
    expect(map.get('2').map((e) => e.id)).toEqual(['E1', 'E2']);
    expect(map.has('10')).toBe(false);
  });

  it('resumo por solo e cobertura', () => {
    const rows = buildProfileRows(project, env);
    const resumo = summarizeBySoil(rows, new Map([['2', [{}, {}]]]));
    const lat = resumo.find((r) => r.ordem === 'LATOSSOLO');
    expect(lat).toMatchObject({ label: 'Latossolo', torres: 2, pctKAlto: 0, declividadeMedia: 12, pctRusleAlta: 0.5, erosoes: 2 });
    expect(lat.kMediano).toBeCloseTo(0.0105);
    expect(resumo.find((r) => r.ordem === 'AREA_URBANA').label).toBe('Área urbana');
    expect(coverage(rows)).toEqual({ torres: 4, comMeioFisico: 4, comK: 3, comRusle: 4, comDrenagem: 2, comRisco: 0, comChuva: 0 });
  });

  it('risco por torre: indicador e ranking', () => {
    const risk = [
      { towerNumber: '0', probabilidade: 0.05, classe: 'baixa', percentilLinha: 0, motivos: [] },
      { towerNumber: '2', probabilidade: 0.31, classe: 'muito_alta', percentilLinha: 100, motivos: ['relevo: LS 3,0× a mediana da linha (21°)'] },
      { towerNumber: '10', probabilidade: 0.31, classe: 'muito_alta', percentilLinha: 100, motivos: [] },
    ];
    const rows = buildProfileRows(project, env, risk);
    expect(rows[1]).toMatchObject({ riscoProbabilidade: 0.31, riscoClasse: 'muito_alta', riscoPercentil: 100 });
    expect(rows[3]).toMatchObject({ riscoProbabilidade: null, riscoClasse: null, riscoMotivos: [] });
    expect(INDICATORS.risco.classOf(rows[1])).toBe('muito_alta');
    expect(INDICATORS.risco.valueOf(rows[0])).toBeCloseTo(5);
    expect(INDICATORS.risco.format(31)).toBe('31%');
    expect(INDICATORS.risco.valueOf(rows[3])).toBeNull();
    expect(rankByRisk(rows).map((r) => r.numero)).toEqual(['2', '10', '0']);
    expect(rankByRisk(rows, 1)).toHaveLength(1);
    expect(coverage(rows).comRisco).toBe(3);
  });

  it('linha no mapa pula saltos entre torres distantes', () => {
    const rows = [
      { numero: '0', latitude: -21.775, longitude: -48.252 },
      { numero: '0A', latitude: -21.795, longitude: -46.612 },
      { numero: '1', latitude: -21.776, longitude: -48.251 },
      { numero: '2', latitude: -21.778, longitude: -48.247 },
    ];
    expect(lineSegments(rows).map(([a, b]) => `${a.numero}-${b.numero}`)).toEqual(['1-2']);
    expect(lineSegments(rows, 1e7)).toHaveLength(3);
  });
  it('risco dinamico: classe pela chuva e linhas com a chuva da torre', () => {
    expect(rainClass(null)).toBeNull();
    expect(rainClass({ chuva: null, nivel: 'vistoriar' })).toBeNull();
    expect(rainClass({ chuva: { max72h: 90 }, nivel: 'vistoriar', previsto: 'atencao' })).toBe('vistoriar');
    expect(rainClass({ chuva: { max72h: 10 }, nivel: null, previsto: 'atencao' })).toBe('previsto');
    expect(rainClass({ chuva: { max72h: 0 }, nivel: null, previsto: null })).toBe('sem_alerta');
    const project = { torresCoordenadas: [{ numero: '1', latitude: '-22.6', longitude: '-45.0' }, { numero: '2', latitude: '-22.7', longitude: '-45.1' }] };
    const rows = buildProfileRows(project, [], [], [{ towerNumber: '1', nivel: 'atencao', chuva: { max72h: 52.5, previsao72h: 3, dataEvento: '2026-12-03' } }]);
    expect(rows[0]).toMatchObject({ chuvaClasse: 'atencao', chuva72h: 52.5, chuvaPrevisao72h: 3, chuvaDataEvento: '2026-12-03' });
    expect(rows[1]).toMatchObject({ chuvaClasse: null, chuva72h: null });
    expect(coverage(rows).comChuva).toBe(1);
    expect(INDICATORS.chuva.classOf(rows[0])).toBe('atencao');
    expect(INDICATORS.chuva.format(INDICATORS.chuva.valueOf(rows[0]))).toBe('53 mm');
  });
});
