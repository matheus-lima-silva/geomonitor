import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const leaflet = vi.hoisted(() => {
  const markers = [];
  const group = { addTo: vi.fn(() => group) };
  return {
    markers,
    group,
    map: { addLayer: vi.fn(), removeLayer: vi.fn(), fitBounds: vi.fn() },
  };
});

vi.mock('leaflet', () => {
  const api = {
    canvas: vi.fn(() => ({ kind: 'canvas' })),
    layerGroup: vi.fn(() => leaflet.group),
    circleMarker: vi.fn((latlng, options) => {
      const marker = {
        latlng,
        options,
        bindTooltip: vi.fn((text) => { marker.tooltip = text; return marker; }),
        addTo: vi.fn(() => marker),
      };
      leaflet.markers.push(marker);
      return marker;
    }),
  };
  return { default: api, ...api };
});

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map">{children}</div>,
  TileLayer: () => null,
  LayersControl: Object.assign(({ children }) => <div>{children}</div>, {
    BaseLayer: ({ children }) => <div>{children}</div>,
  }),
  useMap: () => leaflet.map,
}));

vi.mock('../../services/towerEnvironmentService', () => ({ listTowerRiskOverview: vi.fn(), listRainAlerts: vi.fn(async () => null) }));

import LineRiskOverview, { pointsForMap } from '../LineRiskOverview';
import { CLASS_COLORS } from '../../utils/environmentProfile';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const overview = {
  projects: [
    {
      projectId: 'ARAPCA', nome: 'Aparecida - Campos', comRisco: 4, altas: 2, pctAltas: 0.5,
      porClasse: { baixa: 1, moderada: 1, alta: 1, muito_alta: 1 }, probMedia: 0.22, probMax: 0.41, erosoes: 7,
    },
    {
      projectId: 'BFLCHP', nome: 'Baixada - Cachoeira', comRisco: 2, altas: 0, pctAltas: 0,
      porClasse: { baixa: 2, moderada: 0, alta: 0, muito_alta: 0 }, probMedia: 0.05, probMax: 0.08, erosoes: 0,
    },
  ],
  top: [
    { projectId: 'ARAPCA', towerNumber: '12', probabilidade: 0.41, classe: 'muito_alta', motivos: [{ texto: 'relevo: LS 3× a mediana' }, { texto: 'solo: K 2× a mediana' }, { texto: 'cobertura' }] },
    { projectId: 'BFLCHP', towerNumber: '3', probabilidade: 0.08, classe: 'baixa', motivos: [] },
  ],
  points: [
    ['ARAPCA', '12', -22.1, -44.1, 0.41, 'muito_alta'],
    ['ARAPCA', '13', -22.2, -44.2, 0.05, 'baixa'],
    ['BFLCHP', '3', -22.6, -45.0, 0.08, 'baixa'],
    ['BFLCHP', '4', null, null, 0.07, 'baixa'],
  ],
  model: { version: 'v1-2026-12', trainedAt: '2026-12-03T10:00:00Z' },
};

let container;
let root;

async function render(loader, rainLoader) {
  await act(async () => {
    root.render(<LineRiskOverview loader={loader} {...(rainLoader ? { rainLoader } : {})} />);
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  leaflet.markers.length = 0;
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('pointsForMap', () => {
  it('descarta pontos sem coordenada, filtra pela linha e desenha o risco alto por ultimo', () => {
    const all = pointsForMap(overview.points);
    expect(all.map((p) => p[1])).toEqual(['13', '3', '12']);
    expect(pointsForMap(overview.points, 'BFLCHP').map((p) => p[1])).toEqual(['3']);
  });
});

describe('LineRiskOverview', () => {
  it('mostra o ranking das linhas, as torres de maior risco e o mapa em canvas', async () => {
    await render(vi.fn(async () => overview));

    const rows = container.querySelectorAll('[data-testid^="line-risk-row-"]');
    expect(Array.from(rows).map((r) => r.dataset.testid)).toEqual(['line-risk-row-ARAPCA', 'line-risk-row-BFLCHP']);
    expect(rows[0].textContent).toContain('2 (50%)');
    expect(rows[0].textContent).toContain('41%');

    const top = container.querySelector('[data-testid="line-risk-top"]');
    expect(top.textContent).toContain('T12');
    expect(top.textContent).toContain('Muito alta');
    expect(top.textContent).toContain('relevo: LS 3× a mediana; solo: K 2× a mediana');
    expect(top.textContent).not.toContain('cobertura');

    expect(container.textContent).toContain('Modelo v1-2026-12');
    expect(leaflet.markers).toHaveLength(3);
    const last = leaflet.markers[2];
    expect(last.options.fillColor).toBe(CLASS_COLORS.muito_alta);
    expect(last.options.renderer).toEqual({ kind: 'canvas' });
    expect(last.tooltip).toBe('ARAPCA · T12 · 41% (Muito alta)');
    expect(leaflet.group.addTo).toHaveBeenCalledWith(leaflet.map);
    expect(leaflet.map.fitBounds).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="line-risk-map-count"]').textContent).toBe('3 torres');
  });

  it('selecionar uma linha filtra o mapa e as torres de maior risco', async () => {
    await render(vi.fn(async () => overview));
    const button = container.querySelector('[data-testid="line-risk-row-BFLCHP"] button');

    await act(async () => { button.click(); });

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(leaflet.map.removeLayer).toHaveBeenCalled();
    expect(leaflet.map.fitBounds).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="line-risk-map-count"]').textContent).toBe('1 torres em BFLCHP');
    const top = container.querySelector('[data-testid="line-risk-top"]');
    expect(top.textContent).toContain('T3');
    expect(top.textContent).not.toContain('T12');

    const reset = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Todas as linhas'));
    await act(async () => { reset.click(); });
    expect(container.querySelector('[data-testid="line-risk-map-count"]').textContent).toBe('3 torres');
  });

  it('sem risco calculado mostra estado vazio', async () => {
    await render(vi.fn(async () => ({ projects: [], top: [], points: [], model: null })));
    expect(container.textContent).toContain('Risco ainda não calculado');
    expect(leaflet.markers).toHaveLength(0);
  });

  it('erro na rota esconde o card sem derrubar a tela', async () => {
    await render(vi.fn(async () => { throw new Error('boom'); }));
    expect(container.querySelector('[data-testid="line-risk-overview"]')).toBeNull();
  });
  it('mostra o painel de vistoria apos evento de chuva e filtra pela linha', async () => {
    const rain = {
      atualizadoEm: '2026-12-04T09:30:00Z',
      resumo: { vistoriar: 1, atencao: 0, previstos: 1, semChuva: 0 },
      projects: [
        { projectId: 'ARAPCA', nome: 'Aparecida', vistoriar: 1, atencao: 0, previstos: 0, maxChuva72h: 92.4, dataEvento: '2026-12-02' },
        { projectId: 'BFLCHP', nome: 'Baixada', vistoriar: 0, atencao: 0, previstos: 1, maxChuva72h: 12 },
      ],
      towers: [
        { projectId: 'ARAPCA', towerNumber: '12', classe: 'muito_alta', nivel: 'vistoriar', previsto: null, chuva: { max72h: 92.4, previsao72h: 4 } },
        { projectId: 'BFLCHP', towerNumber: '3', classe: 'alta', nivel: null, previsto: 'atencao', chuva: { max72h: 12, previsao72h: 60 } },
      ],
    };
    await render(vi.fn(async () => overview), vi.fn(async () => rain));
    const panel = container.querySelector('[data-testid="rain-alerts"]');
    expect(panel).not.toBeNull();
    expect(panel.querySelector('[data-testid="rain-alerts-summary"]').textContent).toBe('1 para vistoriar1 com evento previsto');
    const lines = panel.querySelector('[data-testid="rain-alerts-lines"]').textContent;
    expect(lines).toContain('92 mm até 02/12');
    const towers = () => container.querySelector('[data-testid="rain-alerts-towers"]').textContent;
    expect(towers()).toContain('ARAPCA T12');
    expect(towers()).toContain('Vistoriar');
    expect(towers()).toContain('Previsto');

    const button = panel.querySelector('[data-testid="rain-alerts-lines"] button');
    await act(async () => { button.click(); });
    expect(towers()).not.toContain('BFLCHP T3');
    expect(container.querySelector('[data-testid="line-risk-map-count"]').textContent).toBe('2 torres em ARAPCA');
  });

  it('sem evento mostra a frase curta; falha da chuva nao afeta o resto', async () => {
    await render(vi.fn(async () => overview), vi.fn(async () => ({ resumo: { vistoriar: 0, atencao: 0, previstos: 0 }, projects: [], towers: [] })));
    expect(container.querySelector('[data-testid="rain-alerts-none"]').textContent).toContain('Sem evento de chuva relevante');
    act(() => root.unmount());
    root = createRoot(container);
    await render(vi.fn(async () => overview), vi.fn(async () => { throw new Error('x'); }));
    expect(container.querySelector('[data-testid="rain-alerts"]')).toBeNull();
    expect(container.querySelector('[data-testid="rain-alerts-none"]')).toBeNull();
    expect(container.querySelector('[data-testid="line-risk-table"]')).not.toBeNull();
  });

  it('Open-Meteo indisponivel sem retrato avisa sem quebrar', async () => {
    await render(vi.fn(async () => overview), vi.fn(async () => ({ erro: 'x', atualizadoEm: null, resumo: {}, projects: [], towers: [] })));
    expect(container.querySelector('[data-testid="rain-alerts-unavailable"]')).not.toBeNull();
  });
});
