// GET /api/report-workspaces/:id/photos/circuit-check (fase C dos circuitos):
// fotos mais perto de torre de outro empreendimento do que das torres do proprio.

jest.mock('../../utils/authMiddleware', () => {
    const pass = (req, res, next) => {
        req.user = { uid: 'U1', email: 'admin@test.local' };
        req.userProfile = { status: 'Ativo', perfil: 'Administrador' };
        next();
    };
    return {
        verifyToken: pass,
        requireActiveUser: pass,
        requireActiveUserOrWorker: pass,
        requireEditor: [pass],
        requireEditorOrWorker: pass,
        requireAdminOrWorker: pass,
        requireAdmin: [pass],
        getCachedProfile: jest.fn(() => null),
        setCachedProfile: jest.fn(),
        invalidateCachedProfile: jest.fn(),
    };
});

jest.mock('../../utils/workspaceAccess', () => ({
    isGlobalSuperuser: jest.fn(() => true),
    checkWorkspaceAccess: jest.fn(async () => ({ hasAccess: true, role: 'owner' })),
    requireWorkspaceRead: (req, res, next) => next(),
    requireWorkspaceWrite: (req, res, next) => next(),
}));

const mockState = { photos: [], defaults: null };
const mockListCloser = jest.fn(async () => mockState.photos);

jest.mock('../../repositories', () => {
    const noopList = jest.fn(async () => []);
    return {
        projectRepository: { list: noopList, getById: jest.fn(async () => null) },
        erosionRepository: { list: noopList },
        reportJobRepository: { list: noopList },
        userRepository: { list: noopList, listPaginated: jest.fn(async () => ({ items: [], total: 0, page: 1, limit: 50 })) },
        inspectionRepository: { list: noopList },
        operatingLicenseRepository: { list: noopList },
        reportWorkspaceRepository: {
            list: noopList,
            getById: jest.fn(async (id) => (id === 'WS-1' ? { id: 'WS-1', projectId: 'adritu' } : null)),
        },
        reportPhotoRepository: { listByWorkspace: noopList, listCloserToOtherProject: mockListCloser },
        reportDeliveryTrackingRepository: { list: noopList },
        reportTemplateRepository: { list: noopList },
        reportCompoundRepository: { list: noopList },
        projectDossierRepository: { list: noopList },
        projectPhotoExportRepository: { list: noopList },
        reportDefaultsRepository: { getByProjectId: jest.fn(async () => mockState.defaults) },
        rulesConfigRepository: { get: jest.fn(async () => null) },
        mediaAssetRepository: { getById: jest.fn() },
        workspaceImportRepository: { save: jest.fn() },
        workspaceKmzRequestRepository: {},
        workspaceMemberRepository: { listWorkspaceIdsByUser: jest.fn(async () => []) },
    };
});

jest.mock('../../repositories/authCredentialsRepository', () => ({ getByEmail: jest.fn(async () => null) }));
jest.mock('../../utils/mailer', () => ({ getMailTransport: () => null, sendResetEmail: jest.fn(async () => {}) }));
jest.mock('../../utils/workerTrigger', () => ({ triggerWorkerRun: jest.fn() }));

const request = require('supertest');
const app = require('../../server');

function photo(photoId, towerId, otherProject, otherTower, distanceM, ownDistanceM = 40) {
    return {
        photoId, towerId, projectId: 'ADRITU', ownDistanceM,
        other: { projectId: otherProject, nome: `Linha ${otherProject}`, towerNumber: otherTower, distanceM },
    };
}

beforeEach(() => {
    mockState.photos = [];
    mockState.defaults = null;
    mockListCloser.mockClear();
});

describe('GET /api/report-workspaces/:id/photos/circuit-check', () => {
    it('agrupa as fotos por empreendimento vizinho e devolve os links', async () => {
        mockState.defaults = { baseTowerRadiusMeters: 25 };
        mockState.photos = [
            photo('F1', '207', 'ADRITU2', '207', 6),
            photo('F2', '207', 'ADRITU2', '207', 8),
            photo('F3', '210', 'ADRITU2', '210', 4),
            photo('F4', '300', 'XPTO', '9', 12),
        ];
        const res = await request(app).get('/api/report-workspaces/WS-1/photos/circuit-check').set('Authorization', 'Bearer t');

        expect(res.status).toBe(200);
        expect(mockListCloser).toHaveBeenCalledWith('WS-1', { radiusM: 25, factor: 2 });
        const { data } = res.body;
        expect(data.regra).toEqual({ raioTorreM: 25, fator: 2 });
        expect(data.total).toBe(4);
        expect(data.projects).toEqual([
            expect.objectContaining({ projectId: 'ADRITU2', nome: 'Linha ADRITU2', fotos: 3, torres: ['207', '210'] }),
            expect.objectContaining({ projectId: 'XPTO', fotos: 1, torres: ['9'] }),
        ]);
        expect(data.projects[0]._links.project.href).toMatch(/\/projects\/ADRITU2$/);
        expect(data.photos[0]).toMatchObject({ photoId: 'F1', towerId: '207', ownDistanceM: 40, other: { towerNumber: '207', distanceM: 6 } });
        expect(data.photos[0]._links.photo.href).toMatch(/\/report-workspaces\/WS-1\/photos\/F1$/);
        expect(res.body._links.self.href).toMatch(/\/report-workspaces\/WS-1\/photos\/circuit-check$/);
        expect(res.body._links.photos.href).toMatch(/\/report-workspaces\/WS-1\/photos$/);
    });

    it('sem configuracao do projeto usa o raio de torre padrao; sem fotos devolve vazio', async () => {
        const res = await request(app).get('/api/report-workspaces/WS-1/photos/circuit-check').set('Authorization', 'Bearer t');
        expect(res.status).toBe(200);
        expect(mockListCloser).toHaveBeenCalledWith('WS-1', { radiusM: 30, factor: 2 });
        expect(res.body.data).toMatchObject({ total: 0, projects: [], photos: [] });
    });

    it('workspace inexistente responde 404 e nao e confundido com uma foto', async () => {
        const res = await request(app).get('/api/report-workspaces/NAO/photos/circuit-check').set('Authorization', 'Bearer t');
        expect(res.status).toBe(404);
        expect(mockListCloser).not.toHaveBeenCalled();
    });
});
