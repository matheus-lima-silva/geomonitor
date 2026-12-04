// GET /api/tower-risk/rain-alerts (Fase 8): chuva por celula x risco da torre.

jest.mock('../../utils/authMiddleware', () => {
    const pass = (req, res, next) => {
        req.user = { uid: 'test', email: 'test@test.local' };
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

const mockState = { cells: [] };

jest.mock('../../repositories', () => {
    const noopList = jest.fn(async () => []);
    return {
    projectRepository: { list: noopList, getById: jest.fn(async () => null) },
    erosionRepository: { list: noopList },
    reportJobRepository: { list: noopList },
    userRepository: { list: noopList, listPaginated: jest.fn(async () => ({ items: [], total: 0, page: 1, limit: 50 })) },
    inspectionRepository: { list: noopList },
    operatingLicenseRepository: { list: noopList },
    reportWorkspaceRepository: { list: noopList },
    reportPhotoRepository: { listByWorkspace: noopList },
    reportDeliveryTrackingRepository: { list: noopList },
    reportTemplateRepository: { list: noopList },
    reportCompoundRepository: { list: noopList },
    projectDossierRepository: { list: noopList },
    projectPhotoExportRepository: { list: noopList },
    reportDefaultsRepository: { getByProjectId: jest.fn(async () => null) },
    rulesConfigRepository: { get: jest.fn(async () => null) },
    mediaAssetRepository: { getById: jest.fn() },
    workspaceImportRepository: { save: jest.fn() },
    workspaceKmzRequestRepository: {},
    workspaceMemberRepository: { listWorkspaceIdsByUser: jest.fn(async () => []) },
    towerRiskRepository: {},
    rainRepository: {
        getStatus: jest.fn(async () => ({
            cells: mockState.cells.length,
            oldest: mockState.cells.length ? new Date().toISOString() : null,
            newest: null,
        })),
        listTowerCells: jest.fn(async () => [{ cellId: '-91:-181', latitude: -22.625, longitude: -45.125, towers: 2 }]),
        replaceCells: jest.fn(async (cells) => { mockState.cells = cells; return cells.length; }),
        listCells: jest.fn(async () => mockState.cells),
        listTowersWithCell: jest.fn(async (size, { projectId } = {}) => ({
            towers: [
                { projectId: 'ARAPCA', towerNumber: '12', probabilidade: 0.36, classe: 'muito_alta', cellId: '-91:-181' },
                { projectId: 'ARAPCA', towerNumber: '13', probabilidade: 0.04, classe: 'baixa', cellId: '-91:-181' },
            ].filter((t) => !projectId || t.projectId === projectId),
            names: new Map([['ARAPCA', 'Aparecida - Campos']]),
        })),
    },
    };
});

jest.mock('../../repositories/authCredentialsRepository', () => ({ getByEmail: jest.fn(async () => null) }));
jest.mock('../../utils/mailer', () => ({ getMailTransport: () => null, sendResetEmail: jest.fn(async () => {}) }));
jest.mock('../../utils/workerTrigger', () => ({ triggerWorkerRun: jest.fn() }));

const request = require('supertest');
const app = require('../../server');
const { resetRainRefreshState } = require('../../utils/rainRefresh');
const { todayInSaoPaulo } = require('../../utils/rainEvents');

function isoDaysFromToday(offset) {
    const base = Date.parse(`${todayInSaoPaulo()}T12:00:00Z`);
    return new Date(base + offset * 86_400_000).toISOString().slice(0, 10);
}

const originalFetch = global.fetch;

beforeEach(() => {
    mockState.cells = [];
    resetRainRefreshState();
    const time = [-2, -1, 0, 1].map(isoDaysFromToday);
    global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => [{ daily: { time, precipitation_sum: [55, 10, 0, 4] } }],
    }));
});

afterAll(() => { global.fetch = originalFetch; });

describe('GET /api/tower-risk/rain-alerts', () => {
    it('na primeira leitura busca a chuva e devolve os alertas com links', async () => {
        const res = await request(app).get('/api/tower-risk/rain-alerts').set('Authorization', 'Bearer t');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('success');
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(String(global.fetch.mock.calls[0][0])).toContain('daily=precipitation_sum');
        const data = res.body.data;
        expect(data.celulas).toBe(1);
        expect(data.erro).toBeNull();
        expect(data.resumo).toMatchObject({ vistoriar: 1, atencao: 0 });
        expect(data.towers).toEqual([expect.objectContaining({
            towerNumber: '12', nivel: 'vistoriar', chuva: expect.objectContaining({ max24h: 55, evento: 'forte' }),
        })]);
        expect(data.projects[0]).toMatchObject({ projectId: 'ARAPCA', vistoriar: 1, maxChuva72h: 65 });
        expect(data.projects[0]._links.rainAlerts.href).toContain('/tower-risk/rain-alerts?projectId=ARAPCA');
        expect(data.regra.limiares.forte).toEqual({ mm24h: 50, mm72h: 80 });
        expect(res.body._links.self.href).toMatch(/\/tower-risk\/rain-alerts$/);
    });

    it('com projectId devolve todas as torres da linha', async () => {
        const res = await request(app).get('/api/tower-risk/rain-alerts?projectId=arapca').set('Authorization', 'Bearer t');
        expect(res.status).toBe(200);
        expect(res.body.data.towers.map((t) => t.towerNumber)).toEqual(['12', '13']);
        expect(res.body._links.self.href).toContain('projectId=ARAPCA');
    });

    it('Open-Meteo fora do ar nao derruba a rota', async () => {
        global.fetch = jest.fn(async () => ({ ok: false, status: 503 }));
        const res = await request(app).get('/api/tower-risk/rain-alerts').set('Authorization', 'Bearer t');
        expect(res.status).toBe(200);
        expect(res.body.data.erro).toMatch(/Open-Meteo/);
        expect(res.body.data.resumo.semChuva).toBe(2);
    });

    it('rejeita projectId invalido', async () => {
        const res = await request(app).get('/api/tower-risk/rain-alerts?projectId=a%20b').set('Authorization', 'Bearer t');
        expect(res.status).toBe(400);
    });
});
