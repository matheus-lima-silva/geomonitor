const createCrudRouter = require('../utils/crudFactory');
const { projectRepository } = require('../repositories');
const { projectCreateSchema, projectUpdateSchema } = require('../schemas/projectSchemas');
const { resolveApiBaseUrl } = require('../utils/hateoas');

/**
 * Sub-recursos do empreendimento (montados em /api/projects por outros routers):
 * o frontend descobre as URLs por aqui em vez de monta-las.
 */
function projectSubresourceLinks(req, project) {
    const api = resolveApiBaseUrl(req);
    const base = `${api}/projects/${encodeURIComponent(project.id)}`;
    return {
        reportDefaults: { href: `${base}/report-defaults`, method: 'GET' },
        updateReportDefaults: { href: `${base}/report-defaults`, method: 'PUT' },
        photos: { href: `${base}/photos`, method: 'GET' },
        archivedPhotos: { href: `${base}/archived-photos`, method: 'GET' },
        exportPhotos: { href: `${base}/photos/export`, method: 'POST' },
        dossiers: { href: `${base}/dossiers`, method: 'GET' },
        createDossier: { href: `${base}/dossiers`, method: 'POST' },
        accesses: { href: `${base}/accesses`, method: 'GET' },
        previewAccesses: { href: `${base}/accesses/preview`, method: 'POST' },
        createAccesses: { href: `${base}/accesses`, method: 'POST' },
        towerEnvironment: { href: `${base}/tower-environment`, method: 'GET' },
        towerRisk: { href: `${base}/tower-risk`, method: 'GET' },
        // Chuva x risco e uma colecao global filtrada pelo empreendimento.
        rainAlerts: { href: `${api}/tower-risk/rain-alerts?projectId=${encodeURIComponent(project.id)}`, method: 'GET' },
    };
}

const router = createCrudRouter('projects', {
    repository: projectRepository,
    generateId: (data) => data.id ? String(data.id).trim().toUpperCase() : '',
    createSchema: projectCreateSchema,
    updateSchema: projectUpdateSchema,
    itemLinks: projectSubresourceLinks,
});

module.exports = router;
module.exports.projectSubresourceLinks = projectSubresourceLinks;
