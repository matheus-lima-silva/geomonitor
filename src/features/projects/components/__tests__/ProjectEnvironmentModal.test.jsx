import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map">{children}</div>,
  TileLayer: ({ url }) => <span data-testid="tile" data-url={url} />,
  LayersControl: Object.assign(({ children }) => <div>{children}</div>, {
    BaseLayer: ({ children, name }) => <div data-testid="base-layer" data-name={name}>{children}</div>,
  }),
  CircleMarker: ({ children }) => <div data-testid="erosion-marker">{children}</div>,
  Polyline: ({ pathOptions }) => <span data-testid="segment" data-color={pathOptions?.color} />,
  Popup: ({ children }) => <div>{children}</div>,
  useMap: () => null,
}));

const service = vi.hoisted(() => ({ listTowerEnvironment: vi.fn(), listTowerRisk: vi.fn(), listRainAlerts: vi.fn() }));
vi.mock('../../services/towerEnvironmentService', () => service);

const download = vi.hoisted(() => ({ triggerBlobDownload: vi.fn() }));
vi.mock('../../../reports/utils/reportUtils', () => download);
vi.mock('../../utils/environmentFigure', async (importOriginal) => ({
  ...(await importOriginal()),
  svgToPngBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}));

import ProjectEnvironmentModal from '../ProjectEnvironmentModal';
import { CLASS_COLORS } from '../../utils/environmentProfile';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const project = {
  id: 'BFLCHP',
  nome: 'Baixada Fluminense - Cachoeira Paulista',
  torresCoordenadas: [
    { numero: '0', latitude: '-22.634', longitude: '-45.034' },
    { numero: '1', latitude: '-22.633', longitude: '-45.020' },
    { numero: '2', latitude: '-22.630', longitude: '-45.010' },
  ],
};
const ENV = [
  { towerNumber: '0', elevacaoM: 570, declividadeMediaGraus: 4, solo: { k: 0.009, classeErodibilidade: 'Baixa', ibge: { ordem: 'LATOSSOLO' } }, rusle: { classe: 'moderada', perdaSoloIndice: 9 }, drenagem: { distanciaM: 300, solapamento: { classe: 'baixa' } } },
  { towerNumber: '1', elevacaoM: 600, declividadeMediaGraus: 18, solo: { k: 0.032, classeErodibilidade: 'Alta', ibge: { ordem: 'ARGISSOLO' } }, rusle: { classe: 'muito_alta', perdaSoloIndice: 70 }, drenagem: { distanciaM: 30, solapamento: { classe: 'alta' } } },
  { towerNumber: '2', elevacaoM: 480, declividadeMediaGraus: 9, solo: { k: 0.032, classeErodibilidade: 'Alta', ibge: { ordem: 'ARGISSOLO' } }, drenagem: { distanciaM: 90, solapamento: { classe: 'moderada' } } },
];
const RISK = {
  items: [
    { towerNumber: '0', probabilidade: 0.08, classe: 'baixa', percentilLinha: 0, motivos: [] },
    { towerNumber: '1', probabilidade: 0.34, classe: 'muito_alta', percentilLinha: 100, motivos: ['erosão já cadastrada', 'relevo: LS 2,4× a mediana da linha (18°)'] },
    { towerNumber: '2', probabilidade: 0.15, classe: 'moderada', percentilLinha: 50, motivos: [] },
  ],
  model: { version: 'v1', escolhido: 'rusle', metrics: { torres: 283, comErosao: 52, empreendimentos: 21, rusle: { aucDentroDoEmpreendimento: 0.587 }, completo: { aucDentroDoEmpreendimento: 0.559 } } },
};
const EROSIONS = [{ id: 'ERS-1', projetoId: 'BFLCHP', torreRef: '1', tiposFeicao: ['ravina'] }];

function setRangeInput(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flush() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

describe('ProjectEnvironmentModal', () => {
  let container;
  let root;

  beforeEach(() => {
    service.listTowerEnvironment.mockReset();
    service.listTowerRisk.mockReset();
    service.listTowerRisk.mockResolvedValue({ items: [], model: null });
    service.listRainAlerts.mockReset();
    service.listRainAlerts.mockResolvedValue({ towers: [] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('mostra mapa, perfil, cobertura e resumo por solo com as erosoes', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={EROSIONS} onClose={() => {}} />));
    expect(container.querySelector('[data-testid="environment-loading"]')).not.toBeNull();
    await flush();
    // o empreendimento vai inteiro para os services seguirem os _links dele
    expect(service.listTowerEnvironment).toHaveBeenCalledWith(project);
    expect(service.listRainAlerts).toHaveBeenCalledWith(project);
    expect(container.querySelector('[data-testid="environment-profile-chart"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="segment"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid="erosion-marker"]')).toHaveLength(1);
    const camadas = [...container.querySelectorAll('[data-testid="base-layer"]')].map((l) => l.getAttribute('data-name'));
    expect(camadas).toEqual(['Satélite', 'Topográfico', 'Relevo', 'Mapa (OSM)']);
    expect([...container.querySelectorAll('[data-testid="tile"]')].some((t) => t.getAttribute('data-url').includes('World_Imagery'))).toBe(true);
    expect(container.textContent).toContain('ERS-1: ravina');
    const cov = container.querySelector('[data-testid="environment-coverage"]').textContent;
    expect(cov).toContain('3 torres');
    expect(cov).toContain('RUSLE em 2');
    expect(cov).toContain('1 torre(s) com erosão cadastrada');
    const resumo = container.querySelector('[data-testid="environment-soil-summary"]').textContent;
    expect(resumo).toContain('Argissolo');
    expect(resumo).toContain('0.032');
    expect(resumo).toContain('Latossolo');
  });

  it('trocar o indicador muda as cores do mapa e a legenda', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={[]} onClose={() => {}} />));
    await flush();
    const cores = () => [...container.querySelectorAll('[data-testid="segment"]')].map((s) => s.getAttribute('data-color'));
    expect(cores()).toEqual([CLASS_COLORS.baixa, CLASS_COLORS.alta]);
    const select = container.querySelector('#environment-indicator');
    act(() => {
      select.value = 'solapamento';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(cores()).toEqual([CLASS_COLORS.baixa, CLASS_COLORS.alta]);
    expect(container.querySelector('[data-testid="environment-legend"]').textContent).toContain('Solapamento de margem');
    act(() => {
      select.value = 'rusle';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(cores()).toEqual([CLASS_COLORS.moderada, CLASS_COLORS.muito_alta]);
    expect(container.querySelector('[data-testid="environment-rusle-warning"]').textContent).toContain('falta em 1 torre');
  });

  it('sem meio fisico calculado mostra o aviso, e erro permite tentar de novo', async () => {
    service.listTowerEnvironment.mockResolvedValueOnce([]);
    act(() => root.render(<ProjectEnvironmentModal project={project} onClose={() => {}} />));
    await flush();
    expect(container.textContent).toContain('Meio físico ainda não calculado');

    service.listTowerEnvironment.mockRejectedValueOnce(new Error('rede fora'));
    act(() => root.render(<ProjectEnvironmentModal project={{ ...project, id: 'OUTRO' }} onClose={() => {}} />));
    await flush();
    expect(container.textContent).toContain('rede fora');
    service.listTowerEnvironment.mockResolvedValueOnce(ENV);
    const retry = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Tentar de novo'));
    act(() => retry.click());
    await flush();
    expect(container.querySelector('[data-testid="environment-profile-chart"]')).not.toBeNull();
  });

  it('sem empreendimento nao renderiza nada', () => {
    act(() => root.render(<ProjectEnvironmentModal project={null} onClose={() => {}} />));
    expect(container.innerHTML).toBe('');
    expect(service.listTowerEnvironment).not.toHaveBeenCalled();
  });

  it('com risco calculado abre no indicador de risco e lista as torres prioritarias', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    service.listTowerRisk.mockResolvedValue(RISK);
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={EROSIONS} onClose={() => {}} />));
    await flush();
    expect(service.listTowerRisk).toHaveBeenCalledWith(project);
    expect(container.querySelector('#environment-indicator').value).toBe('risco');
    const cores = [...container.querySelectorAll('[data-testid="segment"]')].map((s) => s.getAttribute('data-color'));
    expect(cores).toEqual([CLASS_COLORS.baixa, CLASS_COLORS.muito_alta]);
    expect(container.querySelector('[data-testid="environment-coverage"]').textContent).toContain('Risco em 3');
    const ranking = container.querySelector('[data-testid="environment-risk-ranking"]');
    const linhas = [...ranking.querySelectorAll('tbody tr')].map((tr) => tr.textContent);
    expect(linhas[0]).toContain('T1');
    expect(linhas[0]).toContain('34%');
    expect(linhas[0]).toContain('Muito alta');
    expect(linhas[0]).toContain('top 1%');
    expect(linhas[0]).toContain('relevo: LS 2,4× a mediana da linha (18°)');
    expect(linhas[1]).toContain('T2');
    expect(container.querySelector('[data-testid="environment-risk-model"]').textContent).toContain('ainda não ganhou');
    const botao = [...ranking.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Ver a torre 1 no mapa');
    expect(botao).toBeTruthy();
    act(() => botao.click());
  });

  it('sem risco (ou falha ao buscar) esconde o indicador e o ranking', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    service.listTowerRisk.mockRejectedValue(new Error('sem tabela'));
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={[]} onClose={() => {}} />));
    await flush();
    const opcoes = [...container.querySelectorAll('#environment-indicator option')].map((o) => o.value);
    expect(opcoes).not.toContain('risco');
    expect(opcoes).not.toContain('chuva');
    expect(container.querySelector('#environment-indicator').value).toBe('erodibilidade');
    expect(container.querySelector('[data-testid="environment-risk-ranking"]')).toBeNull();
  });

  it('recorte por trecho limita mapa, perfil e resumo e volta para a linha inteira', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={EROSIONS} onClose={() => {}} />));
    await flush();
    expect(container.querySelectorAll('[data-testid="segment"]')).toHaveLength(2);
    const inicio = container.querySelector('input[aria-label="Trecho da linha: início"]');
    expect(inicio).not.toBeNull();
    act(() => setRangeInput(inicio, 1));
    expect(container.querySelectorAll('[data-testid="segment"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="environment-range-label"]').textContent).toBe('Trecho T1 a T2 (2 de 3 torres)');
    expect(container.querySelector('[data-testid="environment-soil-summary"]').textContent).not.toContain('Latossolo');
    expect(container.querySelector('[data-testid="environment-coverage"]').textContent).toContain('no trecho');
    const voltar = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Linha inteira');
    act(() => voltar.click());
    expect(container.querySelectorAll('[data-testid="segment"]')).toHaveLength(2);
    expect(container.querySelector('[data-testid="environment-range-label"]')).toBeNull();
  });

  it('exporta a figura em PNG e SVG com titulo, trecho, legenda e fontes', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={EROSIONS} onClose={() => {}} />));
    await flush();
    const botao = (texto) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === texto);
    await act(async () => { botao('Baixar PNG').click(); });
    expect(download.triggerBlobDownload).toHaveBeenCalledWith('meio-fisico_BFLCHP_erodibilidade.png', expect.any(Blob));

    act(() => setRangeInput(container.querySelector('input[aria-label="Trecho da linha: início"]'), 1));
    act(() => botao('SVG').click());
    const [nome, blob] = download.triggerBlobDownload.mock.calls.at(-1);
    expect(nome).toBe('meio-fisico_BFLCHP_T1-T2_erodibilidade.svg');
    const svg = await new Promise((resolve) => {
      const reader = new FileReader(); // Blob.text() nao existe no jsdom
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    expect(svg).toContain('Meio físico — Baixada Fluminense - Cachoeira Paulista');
    expect(svg).toContain('Trecho T1 a T2');
    expect(svg).toContain('Argissolo');
    expect(svg).toContain('erosão cadastrada');
    expect(svg).toContain('Embrapa Solos 2024');
  });
  it('com chuva recente mostra o risco dinamico com legenda, nota e data na figura', async () => {
    service.listTowerEnvironment.mockResolvedValue(ENV);
    service.listTowerRisk.mockResolvedValue(RISK);
    service.listRainAlerts.mockResolvedValue({
      hoje: '2026-12-04',
      atualizadoEm: '2026-12-04T09:30:00Z',
      towers: [
        { towerNumber: '0', nivel: null, previsto: null, chuva: { max72h: 12, previsao72h: 3 } },
        { towerNumber: '1', nivel: 'vistoriar', previsto: null, chuva: { max72h: 65, dataEvento: '2026-12-03' } },
        { towerNumber: '2', nivel: null, previsto: 'atencao', chuva: { max72h: 20, previsao72h: 55 } },
      ],
    });
    act(() => root.render(<ProjectEnvironmentModal project={project} erosions={[]} onClose={() => {}} />));
    await flush();
    expect(service.listRainAlerts).toHaveBeenCalledWith(project);
    const select = container.querySelector('#environment-indicator');
    expect([...select.querySelectorAll('option')].map((o) => o.value)).toContain('chuva');
    act(() => {
      select.value = 'chuva';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const cores = [...container.querySelectorAll('[data-testid="segment"]')].map((el) => el.getAttribute('data-color'));
    expect(cores).toEqual([CLASS_COLORS.sem_alerta, CLASS_COLORS.vistoriar]);
    const legenda = container.querySelector('[data-testid="environment-legend"]').textContent;
    expect(legenda).toContain('Vistoriar após o evento');
    expect(legenda).toContain('Evento previsto (3 dias)');
    expect(container.querySelector('[data-testid="environment-rain-note"]').textContent).toContain('Chuva observada até 04/12/2026');

    const botao = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SVG');
    act(() => botao.click());
    const [nome, blob] = download.triggerBlobDownload.mock.calls.at(-1);
    expect(nome).toBe('meio-fisico_BFLCHP_chuva.svg');
    const svg = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    expect(svg).toContain('Risco dinâmico (chuva)');
    expect(svg).toContain('Chuva observada até 04/12/2026');
  });
});
