// Contrato HATEOAS: respostas de sucesso trazem _links e todo link anunciado
// aponta para uma rota que existe, com o metodo certo (tabela montada dos
// routers reais). Cobre os recursos que anunciam sub-recursos (empreendimento,
// licenca), as transicoes de estado das fotos de workspace e as respostas que
// antes saiam sem links (jobs, auth, midia, signatarios, regras) e as rotas de
// meio fisico, risco e chuva por torre.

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

const mockPhotos = new Map();

jest.mock('../../repositories', () => {
    const noopList = jest.fn(async () => []);
    const setPhoto = (id, patch) => {
        const next = { ...mockPhotos.get(id), ...patch };
        mockPhotos.set(id, next);
        return next;
    };
    return {
        projectRepository: {
            list: jest.fn(async () => [{ id: 'P1', nome: 'Linha 1' }]),
            getById: jest.fn(async (id) => (id === 'P1' ? { id: 'P1', nome: 'Linha 1' } : null)),
            save: jest.fn(async () => {}),
        },
        operatingLicenseRepository: {
            list: noopList,
            getById: jest.fn(async (id) => (id === 'L1' ? { id: 'L1', numero: 'LO 1' } : null)),
        },
        reportJobRepository: {
            list: noopList,
            getById: jest.fn(async (id) => ({ id, kind: 'ficha_cadastro', statusExecucao: 'queued' })),
            reportProgress: jest.fn(async (id) => ({ id })),
        },
        reportWorkspaceRepository: {
            list: noopList,
            getById: jest.fn(async (id) => (id === 'WS-1' ? { id: 'WS-1', projectId: 'P1' } : null)),
        },
        reportPhotoRepository: {
            listByWorkspace: noopList,
            getById: jest.fn(async (id) => mockPhotos.get(id) || null),
            softDelete: jest.fn(async (id) => setPhoto(id, { deletedAt: '2026-12-01T00:00:00.000Z' })),
            restore: jest.fn(async (id) => setPhoto(id, { deletedAt: null })),
            archive: jest.fn(async (id) => setPhoto(id, { deletedAt: null, archivedAt: '2026-12-02T00:00:00.000Z' })),
            unarchiveToTrash: jest.fn(async (id) => setPhoto(id, { archivedAt: null, deletedAt: '2026-12-03T00:00:00.000Z' })),
            archiveAllTrashed: jest.fn(async () => ({ count: 2 })),
            listCloserToOtherProject: jest.fn(async () => [{
                photoId: 'F1', towerId: '12', projectId: 'P1', ownDistanceM: 41,
                other: { projectId: 'P2', nome: 'Linha 2', towerNumber: '12', distanceM: 6 },
            }]),
        },
        mediaAssetRepository: {
            getById: jest.fn(async (id) => ({ id, filePath: `local/${id}.jpg`, fileName: 'foto.jpg' })),
        },
        userSignatoryRepository: {
            listByUser: jest.fn(async () => [{ id: 'S1', nome: 'Fulano', user_id: 'U1' }]),
        },
        rulesConfigRepository: { get: jest.fn(async () => null) },
        userRepository: { list: noopList, listPaginated: jest.fn(async () => ({ items: [], total: 0, page: 1, limit: 50 })) },
        erosionRepository: { list: noopList },
        inspectionRepository: { list: noopList },
        reportDeliveryTrackingRepository: { list: noopList },
        reportTemplateRepository: { list: noopList },
        reportCompoundRepository: { list: noopList },
        projectDossierRepository: { list: noopList },
        projectPhotoExportRepository: { list: noopList },
        reportDefaultsRepository: { getByProjectId: jest.fn(async () => null) },
        workspaceImportRepository: { save: jest.fn() },
        workspaceKmzRequestRepository: {},
        workspaceMemberRepository: {
            listWorkspaceIdsByUser: jest.fn(async () => []),
            listByWorkspace: jest.fn(async () => [{ userId: 'U2', role: 'editor' }]),
        },
        adminSqlSnippetsRepository: { list: jest.fn(async () => [{ id: 'SN1', name: 'Torres', sql: 'select 1' }]) },
        adminSqlAuditRepository: { list: jest.fn(async () => ({ items: [{ id: 'AU1', sql: 'select 1' }], total: 1 })) },
        towerAccessRepository: { listByProject: noopList },
        towerEnvironmentRepository: { listByProject: jest.fn(async () => [{ towerNumber: '12', elevacaoM: 650 }]) },
        towerRiskRepository: {
            listByProject: jest.fn(async () => [{ towerNumber: '12', probabilidade: 0.36, classe: 'muito_alta' }]),
            getActiveModel: jest.fn(async () => ({ version: 'v1', escolhido: 'rusle', trainedAt: '2026-12-04T00:00:00.000Z', metrics: {} })),
            overview: jest.fn(async () => ({
                projects: [{ projectId: 'P1', nome: 'Linha 1', comRisco: 1, altas: 1 }],
                top: [{ projectId: 'P1', nome: 'Linha 1', towerNumber: '12', probabilidade: 0.36, classe: 'muito_alta' }],
                points: [['P1', '12', -22.6, -45.1, 0.36, 'muito_alta']],
            })),
        },
        rainRepository: {
            getStatus: jest.fn(async () => ({ cells: 1, oldest: '2026-12-04T00:00:00.000Z', newest: null })),
            listCells: jest.fn(async () => []),
            listTowersWithCell: jest.fn(async () => ({
                towers: [{ projectId: 'P1', towerNumber: '12', probabilidade: 0.36, classe: 'muito_alta', cellId: '-91:-181' }],
                names: new Map([['P1', 'Linha 1']]),
            })),
        },
    };
});

// A chuva e atualizada de forma preguicosa pelo Open-Meteo: aqui so interessa o contrato.
jest.mock('../../utils/rainRefresh', () => ({
    ensureFreshRain: jest.fn(async () => ({ atualizando: false, erro: null })),
}));

jest.mock('../../repositories/userSignatoryRepository', () => ({
    listByUser: jest.fn(async () => [{ id: 'S1', nome: 'Fulano', user_id: 'U1' }]),
}));
jest.mock('../../repositories/systemAlertsRepository', () => ({
    listRecent: jest.fn(async () => ({ items: [{ id: 'A1', type: 'x', acknowledgedAt: null }], total: 1 })),
}));
jest.mock('../../repositories/profissaoRepository', () => ({
    list: jest.fn(async () => [{ id: 'ENG-CIVIL', nome: 'Engenharia civil' }]),
}));
jest.mock('../../repositories/authCredentialsRepository', () => ({ getByEmail: jest.fn(async () => null) }));
jest.mock('../../repositories/refreshTokenRepository', () => ({ revokeFamilyByJti: jest.fn(async () => {}) }));
jest.mock('../../utils/mailer', () => ({ getMailTransport: () => null, sendResetEmail: jest.fn(async () => {}) }));
jest.mock('../../utils/workerTrigger', () => ({ triggerWorkerRun: jest.fn() }));

const request = require('supertest');
const app = require('../../server');
const { buildRouteTable, collectLinks, findBrokenLinks } = require('../helpers/routeTable');

const table = buildRouteTable();

async function call(method, url, body) {
    const req = request(app)[method](url).set('Authorization', 'Bearer t');
    const res = body ? await req.send(body) : await req;
    return res;
}

function expectLinksResolve(res) {
    expect(res.status).toBeLessThan(300);
    expect(collectLinks(res.body).length).toBeGreaterThan(0);
    expect(findBrokenLinks(res.body, table)).toEqual([]);
}

describe('tabela de rotas', () => {
    it('monta as rotas reais com o caminho de montagem', () => {
        expect(table.length).toBeGreaterThan(150);
        expect(table.some((r) => r.method === 'GET' && r.path === '/api/projects/:id/tower-environment')).toBe(true);
        expect(table.some((r) => r.method === 'GET' && r.path === '/api/projects/:id/tower-risk')).toBe(true);
        expect(table.some((r) => r.method === 'GET' && r.path === '/api/tower-risk/rain-alerts')).toBe(true);
        expect(table.some((r) => r.method === 'GET' && r.path === '/api/licenses/:licenseId/conditions')).toBe(true);
        expect(findBrokenLinks({ _links: { x: { href: 'http://h/api/nao-existe', method: 'GET' } } }, table)).toHaveLength(1);
        expect(findBrokenLinks({ _links: { x: { href: 'http://h/api/projects/P1', method: 'PATCH' } } }, table)).toHaveLength(1);
        expect(findBrokenLinks({ _links: { x: { href: 'https://s3.exemplo/bucket/a.jpg', method: 'GET' } } }, table)).toEqual([]);
    });
});

describe('contrato HATEOAS', () => {
    beforeEach(() => {
        mockPhotos.clear();
        mockPhotos.set('F1', { id: 'F1', workspaceId: 'WS-1', projectId: 'P1', mediaAssetId: 'M1', deletedAt: null, archivedAt: null });
    });

    it('empreendimento anuncia os sub-recursos (item e lista)', async () => {
        const item = await call('get', '/api/projects/P1');
        expectLinksResolve(item);
        const links = item.body.data._links;
        ['reportDefaults', 'photos', 'archivedPhotos', 'dossiers', 'accesses', 'towerEnvironment', 'towerRisk', 'rainAlerts', 'exportPhotos', 'previewAccesses']
            .forEach((rel) => expect(links).toHaveProperty(rel));
        expect(links.rainAlerts.href).toMatch(/\/tower-risk\/rain-alerts\?projectId=P1$/);
        const list = await call('get', '/api/projects');
        expectLinksResolve(list);
        expect(list.body.data[0]._links.towerEnvironment.href).toContain('/projects/P1/tower-environment');
    });

    it('meio fisico, risco e chuva por torre respondem com links validos', async () => {
        const environment = await call('get', '/api/projects/P1/tower-environment');
        expectLinksResolve(environment);
        expect(environment.body._links).toMatchObject({
            self: { method: 'GET' }, project: { method: 'GET' }, risk: { method: 'GET' },
        });
        expect(environment.body._links.risk.href).toMatch(/\/projects\/P1\/tower-risk$/);

        const risk = await call('get', '/api/projects/P1/tower-risk');
        expectLinksResolve(risk);
        expect(risk.body._links.environment.href).toMatch(/\/projects\/P1\/tower-environment$/);
        expect(risk.body._links.rainAlerts.href).toMatch(/\/tower-risk\/rain-alerts\?projectId=P1$/);

        const overview = await call('get', '/api/tower-risk/overview');
        expectLinksResolve(overview);
        expect(overview.body._links.rainAlerts.href).toMatch(/\/tower-risk\/rain-alerts$/);
        [overview.body.data.projects[0], overview.body.data.top[0]].forEach((item) => {
            ['project', 'towerRisk', 'towerEnvironment', 'rainAlerts'].forEach((rel) => expect(item._links).toHaveProperty(rel));
        });

        const rain = await call('get', '/api/tower-risk/rain-alerts');
        expectLinksResolve(rain);
        expect(rain.body._links.overview.href).toMatch(/\/tower-risk\/overview$/);

        const rainLine = await call('get', '/api/tower-risk/rain-alerts?projectId=p1');
        expectLinksResolve(rainLine);
        expect(rainLine.body._links.self.href).toMatch(/\/tower-risk\/rain-alerts\?projectId=P1$/);
        expect(rainLine.body.data.projects[0]._links.towerRisk.href).toMatch(/\/projects\/P1\/tower-risk$/);
    });

    it('licenca anuncia condicionantes e anexos', async () => {
        const res = await call('get', '/api/licenses/L1');
        expectLinksResolve(res);
        expect(res.body.data._links).toMatchObject({
            conditions: { method: 'GET' }, createCondition: { method: 'POST' }, attachments: { method: 'GET' },
        });
    });

    it('save do CRUD nao grava _links no banco', async () => {
        const { projectRepository } = require('../../repositories');
        const res = await call('put', '/api/projects/P1', { data: { nome: 'Linha 1', _links: { self: { href: 'velho' } } } });
        expectLinksResolve(res);
        const saved = projectRepository.save.mock.calls.at(-1)[0];
        expect(saved).not.toHaveProperty('_links');
    });

    it('foto de workspace: cada transicao devolve a foto com os links do novo estado', async () => {
        const trash = await call('post', '/api/report-workspaces/WS-1/photos/F1/trash');
        expectLinksResolve(trash);
        expect(trash.body.data._links).toHaveProperty('restore');
        expect(trash.body.data._links).toHaveProperty('archive');
        expect(trash.body.data._links).not.toHaveProperty('trash');

        const archived = await call('post', '/api/report-workspaces/WS-1/photos/F1/archive');
        expectLinksResolve(archived);
        expect(Object.keys(archived.body.data._links)).toContain('unarchiveToTrash');
        expect(archived.body.data._links).not.toHaveProperty('restore');

        const back = await call('post', '/api/report-workspaces/WS-1/photos/F1/unarchive-to-trash');
        expectLinksResolve(back);
        const restored = await call('post', '/api/report-workspaces/WS-1/photos/F1/restore');
        expectLinksResolve(restored);
        expect(restored.body.data._links).toHaveProperty('trash');

        const bulk = await call('post', '/api/report-workspaces/WS-1/photos/archive-all-trash');
        expectLinksResolve(bulk);
        expect(bulk.body.data._links).toHaveProperty('emptyTrash');
    });

    it('jobs, auth, midia, signatarios e regras respondem com links validos', async () => {
        expectLinksResolve(await call('get', '/api/report-jobs/J1'));
        expectLinksResolve(await call('put', '/api/report-jobs/J1/progress', { data: { processed: 1, total: 2 } }));
        expectLinksResolve(await call('post', '/api/auth/logout'));
        const media = await call('get', '/api/media/M1/access-url');
        expectLinksResolve(media);
        expect(media.body.data._links.content.href).toContain('/media/M1/content');
        expectLinksResolve(await call('get', '/api/users/me/signatarios'));
        const rules = await call('get', '/api/rules');
        expectLinksResolve(rules);
        expect(rules.body.data).toBeNull();
        expect(rules.body._links.update.method).toBe('PUT');
    });

    it('workspace anuncia fotos, lixeira, ordenacao, KMZ e a transicao de lixeira', async () => {
        const res = await call('get', '/api/report-workspaces/WS-1');
        expectLinksResolve(res);
        const links = res.body.data._links;
        ['photos', 'trashedPhotos', 'trash', 'emptyTrash', 'import', 'reorderPhotos', 'manualOrderPhotos', 'cropFooterBatch', 'requestKmz', 'members', 'circuitCheck']
            .forEach((rel) => expect(links).toHaveProperty(rel));

        const check = await call('get', '/api/report-workspaces/WS-1/photos/circuit-check');
        expectLinksResolve(check);
        expect(check.body.data.photos[0]._links.photo.href).toContain('/report-workspaces/WS-1/photos/F1');
        expect(check.body.data.projects[0]._links.project.href).toMatch(/\/projects\/P2$/);
        expect(links.trash.href).toMatch(/\/report-workspaces\/WS-1\/trash$/);
        expect(links).not.toHaveProperty('restore');
    });

    it('foto de workspace tem GET proprio (alvo do self) e membros nao anunciam self', async () => {
        const photo = await call('get', '/api/report-workspaces/WS-1/photos/F1');
        expectLinksResolve(photo);
        expect(photo.body.data._links.self.href).toContain('/report-workspaces/WS-1/photos/F1');
        expect((await call('get', '/api/report-workspaces/WS-1/photos/NAO')).status).toBe(404);

        const members = await call('get', '/api/report-workspaces/WS-1/members');
        expectLinksResolve(members);
        expect(members.body.data[0]._links).not.toHaveProperty('self');
        expect(members.body.data[0]._links.collection.href).toContain('/report-workspaces/WS-1/members');
    });

    it('recursos sem GET por id anunciam so as rotas que existem', async () => {
        const alerts = await call('get', '/api/admin/alerts');
        expectLinksResolve(alerts);
        expect(alerts.body.data[0]._links.ack.method).toBe('POST');
        expect(alerts.body.data[0]._links).not.toHaveProperty('self');

        const snippets = await call('get', '/api/admin/sql/snippets');
        expectLinksResolve(snippets);
        expect(snippets.body.data[0]._links).toMatchObject({ update: { method: 'PUT' }, delete: { method: 'DELETE' } });

        expectLinksResolve(await call('get', '/api/admin/sql/audit'));

        const profissoes = await call('get', '/api/profissoes');
        expectLinksResolve(profissoes);
        expect(profissoes.body.data[0]._links.delete.href).toContain('/profissoes/ENG-CIVIL');

        const report = await call('get', '/api/reports/J1');
        expectLinksResolve(report);
        expect(report.body.data._links.job.href).toContain('/report-jobs/J1');
        expect(report.body.data._links).not.toHaveProperty('update');
    });
});
