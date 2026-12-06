import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/serviceFactory', () => ({
  API_BASE_URL: 'https://geo.lima.rio.br/api',
  getAuthToken: vi.fn(async () => 'token-123'),
  createCrudService: () => ({
    subscribe: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  }),
}));

import {
  checkWorkspacePhotoCircuits,
  cropWorkspacePhotoFooter,
  cropWorkspacePhotoFooterBatch,
  listArchivedProjectPhotos,
  listTrashedWorkspacePhotos,
  restoreWorkspacePhoto,
  saveReportWorkspacePhoto,
  trashReportWorkspace,
  undoWorkspacePhotoFooterCrop,
} from '../reportWorkspaceService';

describe('reportWorkspaceService — corte do rodape', () => {
  beforeEach(() => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', data: { id: 'RPH-1', cropHistory: [{ pixels: 45 }] } }) }));
  });

  afterEach(() => {
    delete global.fetch;
    vi.clearAllMocks();
  });

  it('cropWorkspacePhotoFooter faz POST em /crop-footer com a faixa e o meta', async () => {
    const result = await cropWorkspacePhotoFooter('RW 1', 'RPH-1', { pixels: 45 }, { updatedBy: 'curador@x' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW%201/photos/RPH-1/crop-footer');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer token-123');
    expect(JSON.parse(init.body)).toEqual({ data: { pixels: 45 }, meta: { updatedBy: 'curador@x' } });
    expect(result.data.cropHistory).toHaveLength(1);
  });

  it('cropWorkspacePhotoFooterBatch faz POST em /crop-footer-batch com photoIds, faixa e skipCropped', async () => {
    await cropWorkspacePhotoFooterBatch('RW-1', { photoIds: ['RPH-1', ' RPH-2 ', ''], pixels: 45, skipCropped: true }, { updatedBy: 'curador@x' });
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/crop-footer-batch');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ data: { photoIds: ['RPH-1', 'RPH-2'], pixels: 45, skipCropped: true }, meta: { updatedBy: 'curador@x' } });
  });

  it('undoWorkspacePhotoFooterCrop faz POST em /crop-footer/undo', async () => {
    await undoWorkspacePhotoFooterCrop('RW-1', 'RPH-1');
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/RPH-1/crop-footer/undo');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ meta: {} });
  });

  it('propaga a mensagem e o status do backend em erro', async () => {
    global.fetch = vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ message: 'Esta foto nao tem corte para desfazer.' }) }));
    await expect(undoWorkspacePhotoFooterCrop('RW-1', 'RPH-1')).rejects.toMatchObject({ status: 409, message: 'Esta foto nao tem corte para desfazer.' });
  });
});

describe('reportWorkspaceService — HATEOAS', () => {
  beforeEach(() => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', data: [] }) }));
  });

  afterEach(() => {
    delete global.fetch;
    vi.clearAllMocks();
  });

  const photo = {
    id: 'RPH-1',
    _links: {
      restore: { href: 'http://interno:8080/api/report-workspaces/RW-1/photos/RPH-1/restore', method: 'POST' },
      update: { href: 'http://interno:8080/api/report-workspaces/RW-1/photos/RPH-1', method: 'PUT' },
    },
  };

  it('usa o link anunciado pelo recurso, reescrito para a base da API', async () => {
    await restoreWorkspacePhoto({ id: 'RW-1' }, photo);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/RPH-1/restore');
    expect(init.method).toBe('POST');
  });

  it('save usa o link update e manda o id da foto no corpo', async () => {
    await saveReportWorkspacePhoto({ id: 'RW-1' }, photo, { caption: 'x' });
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/RPH-1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body).data).toEqual({ caption: 'x', id: 'RPH-1' });
  });

  it('sem o link (so o id, ou recurso sem a transicao) cai na URL montada', async () => {
    await restoreWorkspacePhoto('RW-1', 'RPH-9');
    expect(global.fetch.mock.calls[0][0]).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/RPH-9/restore');
    await trashReportWorkspace({ id: 'RW-1', _links: {} });
    expect(global.fetch.mock.calls[1][0]).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/trash');
  });

  it('listas do workspace e do empreendimento seguem os links de colecao', async () => {
    await listTrashedWorkspacePhotos({
      id: 'RW-1',
      _links: { trashedPhotos: { href: 'https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/trash', method: 'GET' } },
    });
    expect(global.fetch.mock.calls[0][0]).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/trash');
    expect(global.fetch.mock.calls[0][1].method).toBe('GET');
    const items = await listArchivedProjectPhotos('P 1');
    expect(global.fetch.mock.calls[1][0]).toBe('https://geo.lima.rio.br/api/projects/P%201/archived-photos');
    expect(items).toEqual([]);
  });
});

describe('reportWorkspaceService — aviso de circuito vizinho', () => {
  afterEach(() => {
    delete global.fetch;
    vi.clearAllMocks();
  });

  it('segue o link circuitCheck do workspace e devolve a verificacao', async () => {
    const data = { regra: { raioTorreM: 30, fator: 2 }, total: 1, projects: [{ projectId: 'ADRITU2', fotos: 1 }], photos: [{ photoId: 'F1' }] };
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', data }) }));
    const check = await checkWorkspacePhotoCircuits({
      id: 'RW-1',
      _links: { circuitCheck: { href: 'http://interno:8080/api/report-workspaces/RW-1/photos/circuit-check', method: 'GET' } },
    });
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://geo.lima.rio.br/api/report-workspaces/RW-1/photos/circuit-check');
    expect(init.method).toBe('GET');
    expect(check).toEqual(data);
  });

  it('so com o id cai na URL montada; resposta vazia vira verificacao vazia', async () => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success' }) }));
    const check = await checkWorkspacePhotoCircuits('RW 1');
    expect(global.fetch.mock.calls[0][0]).toBe('https://geo.lima.rio.br/api/report-workspaces/RW%201/photos/circuit-check');
    expect(check).toEqual({ regra: null, total: 0, projects: [], photos: [] });
  });
});
