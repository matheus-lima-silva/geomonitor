import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  LayersControl: Object.assign(
    ({ children }) => <div data-testid="layers-control">{children}</div>,
    { BaseLayer: ({ name, children }) => <div data-layer={name}>{children}</div> },
  ),
  useMap: () => null,
  CircleMarker: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  Polygon: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Tooltip: ({ children }) => <div>{children}</div>,
  useMapEvents: () => null,
}));

// Picker de fotos do workspace e montado sob demanda (lazy) ao abrir; mockamos o
// service para o teste que abre o picker nao tocar a API real. Como o mount e
// lazy, os demais testes nao disparam estes mocks.
let pickerSubCb = null;
vi.mock('../../../../services/reportWorkspaceService', () => ({
  subscribeReportWorkspaces: vi.fn((cb) => { pickerSubCb = cb; return () => {}; }),
  listReportWorkspacePhotos: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../../components/MediaImage', () => ({
  default: ({ alt }) => <img alt={alt || 'foto'} />,
}));

import ErosionFormModal from '../ErosionFormModal';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function renderModal(root, overrides = {}) {
  const props = {
    open: true,
    isEditing: false,
    formData: {
      id: 'ERS-1',
      projetoId: 'P1',
      vistoriaId: '',
      vistoriaIds: [],
      torreRef: '',
      localContexto: {
        localTipo: '',
        exposicao: '',
        estruturaProxima: '',
        localDescricao: '',
      },
      tipo: '',
      estagio: '',
      locationCoordinates: {
        latitude: '',
        longitude: '',
        utmEasting: '',
        utmNorthing: '',
        utmZone: '',
        utmHemisphere: '',
        altitude: '',
        reference: '',
      },
      usosSolo: [],
      usoSoloOutro: '',
      fotosLinks: [],
      status: 'Ativo',
      obs: '',
    },
    setFormData: vi.fn(),
    projects: [{ id: 'P1' }],
    inspections: [],
    criticality: {
      impacto: 'Baixo',
      score: 1,
      frequencia: '24 meses',
      intervencao: 'Monitoramento visual',
    },
    validationErrors: {},
    onCancel: vi.fn(),
    onSave: vi.fn(),
    utmErrorToken: 0,
    ...overrides,
  };

  act(() => {
    root.render(<ErosionFormModal {...props} />);
  });

  return props;
}

describe('ErosionFormModal', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    container = null;
    root = null;
    vi.clearAllMocks();
  });

  it('renderiza secoes tecnicas e bloco de criticidade sem campos legados', () => {
    renderModal(root);

    expect(container.textContent).toContain('Grau erosivo e caracterização técnica');
    expect(container.textContent).toContain('Resumo de criticidade calculada');
    expect(container.textContent).toContain('Usos do solo');
    expect(container.textContent).not.toContain('Uso do solo (legado)');
  });

  it('inicia localizacao recolhida quando bloco esta vazio', () => {
    renderModal(root);

    expect(container.textContent).toContain('Nao preenchido');
    expect(container.querySelector('input[placeholder="-22.951958"]')).toBeNull();
  });

  it('inicia localizacao expandida quando ha valores', () => {
    renderModal(root, {
      formData: {
        id: 'ERS-1',
        projetoId: 'P1',
        locationCoordinates: {
          latitude: '-21.1',
          longitude: '-42.1',
        },
      },
    });

    expect(container.textContent).toContain('Decimal');
    expect(container.querySelector('input[placeholder="-22.951958"]')).toBeTruthy();
  });

  it('expande localizacao quando token de erro UTM muda', () => {
    renderModal(root, { utmErrorToken: 0 });
    expect(container.querySelector('input[placeholder="-22.951958"]')).toBeNull();

    renderModal(root, { utmErrorToken: 1 });
    expect(container.querySelector('input[placeholder="-22.951958"]')).toBeTruthy();
  });

  it('mostra campo usoSoloOutro quando usosSolo contem outro', () => {
    renderModal(root, {
      formData: {
        id: 'ERS-1',
        projetoId: 'P1',
        locationCoordinates: {},
        usosSolo: ['outro'],
      },
    });

    expect(container.textContent).toContain('Uso do solo - outro *');
  });

  it('ativa modo historico quando status e Estabilizado', () => {
    renderModal(root, {
      formData: {
        id: 'ERS-1',
        projetoId: 'P1',
        status: 'Estabilizado',
        locationCoordinates: {},
      },
    });

    expect(container.textContent).toContain('Registro histórico de acompanhamento');
    expect(container.textContent).toContain('Intervenção já realizada / contexto histórico *');
  });

  it('exibe erros inline recebidos do salvamento', () => {
    renderModal(root, {
      validationErrors: {
        projetoId: 'Selecione o empreendimento.',
      },
    });

    expect(container.textContent).toContain('Selecione o empreendimento.');
  });

  it('nao quebra quando formData e nulo', () => {
    renderModal(root, { formData: null });

    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    expect(container.textContent).toContain('Cadastro');
  });

  it('nao quebra quando projects contem itens nulos', () => {
    renderModal(root, {
      projects: [null, { id: 'P1', nome: 'Projeto 1' }],
    });

    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    expect(container.querySelector('option[value="P1"]')).toBeTruthy();
  });

  it('nao quebra quando inspections contem itens undefined', () => {
    renderModal(root, {
      formData: {
        id: 'ERS-1',
        projetoId: 'P1',
        locationCoordinates: {},
      },
      inspections: [undefined, { id: 'VS-1', projetoId: 'P1' }],
    });

    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    expect(container.querySelector('option[value="VS-1"]')).toBeTruthy();
  });

  it('usa torresCoordenadas do projeto para montar a selecao de torres', () => {
    renderModal(root, {
      projects: [{
        id: 'P1',
        torres: '',
        torresCoordenadas: [
          { numero: '0' },
          { numero: '10' },
          { numero: '2' },
          { numero: '163A' },
        ],
      }],
    });

    const options = [...container.querySelectorAll('#erosion-torre option')].map((option) => option.value);

    expect(options).toEqual(['', '0', '2', '10', '163A']);
  });

  it('"Usar coordenada da foto" aplica o GPS da foto de origem e mostra o marcador', () => {
    const props = renderModal(root, {
      utmErrorToken: 1,
      formData: {
        id: 'ERS-1', projetoId: 'P1', torreRef: '', localContexto: {}, estagio: '', usosSolo: [], fotosLinks: [], status: 'Ativo', obs: '',
        locationCoordinates: { latitude: '', longitude: '' },
        originPhoto: { photoId: 'RPH-7', workspaceId: 'RW-1', mediaAssetId: 'MA-7', gpsLat: -22.952, gpsLon: -43.211, towerId: '', pointSource: 'photo' },
      },
    });
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Usar coordenada da foto'));
    expect(button.disabled).toBe(false);
    act(() => { button.click(); });
    const updater = props.setFormData.mock.calls.at(-1)[0];
    const next = updater(props.formData);
    expect(next.locationCoordinates.latitude).toBe('-22.952000');
    expect(next.locationCoordinates.longitude).toBe('-43.211000');

    // Com o mapa aberto, a legenda e o popup do GPS da foto aparecem.
    const mapButton = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Abrir mapa interativo'));
    act(() => { mapButton.click(); });
    expect(container.textContent).toContain('GPS da foto');
    expect(container.textContent).toContain('Foto RPH-7 (GPS)');
    // Camadas base: satelite (padrao), relevo e OSM.
    const layers = [...container.querySelectorAll('[data-layer]')].map((el) => el.getAttribute('data-layer'));
    expect(layers).toEqual(['Satélite', 'Topográfico', 'Relevo', 'Mapa (OSM)']);
  });

  it('sugere a torre mais proxima do ponto quando difere da escolhida', () => {
    const props = renderModal(root, {
      utmErrorToken: 1,
      projects: [{ id: 'P1', torresCoordenadas: [
        { numero: '104', latitude: '-21.828203', longitude: '-47.881116' },
        { numero: '105', latitude: '-21.82778', longitude: '-47.876326' },
      ] }],
      formData: {
        id: 'ERS-1', projetoId: 'P1', torreRef: '104', localContexto: {}, usosSolo: [], fotosLinks: [], status: 'Ativo', obs: '',
        locationCoordinates: { latitude: '-21.8278', longitude: '-47.8765' },
      },
    });
    const hint = container.querySelector('[data-testid="erosion-nearest-tower"]');
    expect(hint.textContent).toContain('Torre mais próxima do ponto: Torre 105');
    act(() => { [...hint.querySelectorAll('button')].find((b) => b.textContent.includes('Usar esta torre')).click(); });
    const updater = props.setFormData.mock.calls.at(-1)[0];
    expect(updater(props.formData).torreRef).toBe('105');
  });

  it('"Usar coordenada da foto" fica desabilitado sem foto de origem com GPS', () => {
    renderModal(root, { utmErrorToken: 1 });
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Usar coordenada da foto'));
    expect(button.disabled).toBe(true);
  });

  it('navega entre as etapas do wizard (indicador + Avancar)', () => {
    const wrapperOf = (text) => {
      const heading = [...container.querySelectorAll('section h4')].find((h) => (h.textContent || '').includes(text));
      return heading ? heading.closest('section').parentElement : null;
    };
    renderModal(root);

    expect(wrapperOf('Cadastro').hasAttribute('hidden')).toBe(false);
    expect(wrapperOf('Grau erosivo').hasAttribute('hidden')).toBe(true);

    const avancar = [...container.querySelectorAll('button')].find((b) => (b.textContent || '').includes('Avancar'));
    act(() => { avancar.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(wrapperOf('Cadastro').hasAttribute('hidden')).toBe(true);
    expect(wrapperOf('Grau erosivo').hasAttribute('hidden')).toBe(false);

    const localizacaoStep = [...container.querySelectorAll('ol button')].find((b) => (b.textContent || '').includes('Localizacao'));
    act(() => { localizacaoStep.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(wrapperOf('Localização geográfica').hasAttribute('hidden')).toBe(false);
  });

  it('step Medidas e anexos usa picker do workspace e nao o campo de links', () => {
    renderModal(root);

    expect(container.querySelector('#erosion-photos')).toBeNull();
    expect(container.textContent).not.toContain('Fotos (links');
    const fotoBtn = [...container.querySelectorAll('button')]
      .find((b) => (b.textContent || '').includes('Selecionar fotos do workspace'));
    expect(fotoBtn).toBeTruthy();
    expect(fotoBtn.disabled).toBe(false);
  });

  it('botao de fotos desabilita sem empreendimento selecionado', () => {
    renderModal(root, {
      formData: { id: 'ERS-1', projetoId: '', locationCoordinates: {} },
    });

    const fotoBtn = [...container.querySelectorAll('button')]
      .find((b) => (b.textContent || '').includes('Selecionar fotos do workspace'));
    expect(fotoBtn.disabled).toBe(true);
    expect(container.textContent).toContain('Selecione um empreendimento primeiro');
  });

  it('abre o picker do workspace ao clicar no botao (mount lazy)', async () => {
    renderModal(root);

    const fotoBtn = [...container.querySelectorAll('button')]
      .find((b) => (b.textContent || '').includes('Selecionar fotos do workspace'));
    await act(async () => {
      fotoBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      if (pickerSubCb) pickerSubCb([]);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Sem workspaces no projeto, o picker mostra o EmptyState de criacao.
    expect(container.textContent).toContain('Criar banco de fotos');
  });

  it('renderiza thumbnails das fotos principais ja selecionadas', () => {
    renderModal(root, {
      formData: {
        id: 'ERS-1',
        projetoId: 'P1',
        locationCoordinates: {},
        fotosPrincipais: [
          { photoId: 'RWP-1', workspaceId: 'RW-1', mediaAssetId: 'MA-1', sortOrder: 0 },
          { photoId: 'RWP-2', workspaceId: 'RW-1', mediaAssetId: 'MA-2', sortOrder: 1 },
        ],
      },
    });

    const removeButtons = [...container.querySelectorAll('button[aria-label="Remover foto"]')];
    expect(removeButtons).toHaveLength(2);
    expect(container.textContent).toContain('Selecionadas:');
  });

  it('bloqueia double-submit: Salvar dispara onSave uma vez e desabilita enquanto em voo', async () => {
    let resolveSave;
    const onSave = vi.fn(() => new Promise((resolve) => { resolveSave = resolve; }));
    renderModal(root, { onSave });

    const salvar = [...container.querySelectorAll('button')].find((b) => (b.textContent || '').includes('Salvar'));
    expect(salvar).toBeTruthy();

    // Primeiro clique: onSave fica pendente, botao deve travar.
    await act(async () => {
      salvar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(salvar.disabled).toBe(true);
    expect(salvar.textContent).toContain('Salvando');

    // Segundo clique enquanto a primeira chamada ainda esta em voo: ignorado.
    await act(async () => {
      salvar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);

    // Ao concluir, o botao volta a ficar habilitado.
    await act(async () => {
      resolveSave();
      await Promise.resolve();
    });
    const salvarFinal = [...container.querySelectorAll('button')].find((b) => (b.textContent || '').includes('Salvar'));
    expect(salvarFinal.disabled).toBe(false);
  });
});
