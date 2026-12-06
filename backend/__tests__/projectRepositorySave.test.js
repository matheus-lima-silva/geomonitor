// projectRepository.save deve, apos salvar, reconstruir project_geometries — e
// uma falha na geometria (projecao derivada) NAO pode quebrar o save do projeto.
const mockBaseSave = jest.fn(async (payload) => ({ ...payload, id: payload.id }));
const mockBase = {
    save: mockBaseSave,
    list: jest.fn(),
    getById: jest.fn(),
    remove: jest.fn(),
    listByProject: jest.fn(),
    countByProject: jest.fn(),
};
jest.mock('../repositories/createDocumentTableRepository', () => jest.fn(() => mockBase));

const mockUpsert = jest.fn(async () => ({ changed: false }));
jest.mock('../repositories/projectGeometryRepository', () => ({
    upsertFromProject: mockUpsert,
    getByProject: jest.fn(),
    remove: jest.fn(),
}));

const mockRecompute = jest.fn(async () => ({ updated: 0 }));
jest.mock('../repositories/reportPhotoRepository', () => ({ recomputeDistancesByProject: mockRecompute }));
const mockGetDefaults = jest.fn(async () => ({ faixaBufferMetersSide: 150, baseTowerRadiusMeters: 25 }));
jest.mock('../repositories/reportDefaultsRepository', () => ({ getByProjectId: mockGetDefaults }));

const projectRepository = require('../repositories/projectRepository');

describe('projectRepository.save', () => {
    let consoleErrorSpy;

    beforeEach(() => {
        mockBaseSave.mockClear();
        mockUpsert.mockClear();
        mockUpsert.mockResolvedValue({ changed: false });
        mockRecompute.mockClear();
        mockRecompute.mockResolvedValue({ updated: 0 });
        mockGetDefaults.mockClear();
        // Silencia o console.error esperado do caminho de falha da reconstrucao de geometria.
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    test('salva via base e reconstroi a geometria com o id salvo', async () => {
        const saved = await projectRepository.save({ id: 'P1', nome: 'x' }, { merge: true });

        expect(mockBaseSave).toHaveBeenCalledWith({ id: 'P1', nome: 'x' }, { merge: true });
        expect(mockUpsert).toHaveBeenCalledWith('P1');
        expect(saved.id).toBe('P1');
    });

    test('falha ao reconstruir geometria NAO quebra o save', async () => {
        mockUpsert.mockRejectedValueOnce(new Error('postgis down'));
        const saved = await projectRepository.save({ id: 'P2' }, {});

        expect(saved.id).toBe('P2');
        expect(mockUpsert).toHaveBeenCalledWith('P2');
        expect(consoleErrorSpy).toHaveBeenCalled(); // a falha da geometria foi logada
    });

    test('save sem mudanca de tracado nao recalcula as fotos', async () => {
        await projectRepository.save({ id: 'P1', nome: 'so o nome' }, { merge: true });
        expect(mockRecompute).not.toHaveBeenCalled();
    });

    test('tracado mudou: recalcula as distancias das fotos com faixa e raio do projeto', async () => {
        mockUpsert.mockResolvedValueOnce({ changed: true });
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        mockRecompute.mockResolvedValueOnce({ updated: 12 });
        const saved = await projectRepository.save({ id: 'P1' }, { merge: true });

        expect(saved.id).toBe('P1');
        expect(mockGetDefaults).toHaveBeenCalledWith('P1');
        expect(mockRecompute).toHaveBeenCalledWith('P1', { faixaBufferM: 150, towerRadiusM: 25 });
        expect(logSpy.mock.calls[0][0]).toContain('12 foto(s)');
        logSpy.mockRestore();
    });

    test('falha no recalculo das fotos NAO quebra o save', async () => {
        mockUpsert.mockResolvedValueOnce({ changed: true });
        mockRecompute.mockRejectedValueOnce(new Error('timeout'));
        const saved = await projectRepository.save({ id: 'P3' }, {});
        expect(saved.id).toBe('P3');
        expect(consoleErrorSpy).toHaveBeenCalled();
    });

    test('falha na geometria nao dispara recalculo', async () => {
        mockUpsert.mockRejectedValueOnce(new Error('postgis down'));
        await projectRepository.save({ id: 'P4' }, {});
        expect(mockRecompute).not.toHaveBeenCalled();
    });

    test('expoe os metodos do repositorio base', () => {
        expect(typeof projectRepository.list).toBe('function');
        expect(typeof projectRepository.getById).toBe('function');
        expect(typeof projectRepository.remove).toBe('function');
        expect(typeof projectRepository.listByProject).toBe('function');
    });
});
