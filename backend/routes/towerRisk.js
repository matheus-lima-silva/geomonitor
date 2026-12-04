// Risco de erosao de todas as linhas (Fase 6/7, docs/plans/erosao-acessos-geodados.md):
// resumo por empreendimento, torres de maior probabilidade e pontos para o mapa
// do Dashboard. Montado em /api/tower-risk. O risco por linha fica em
// GET /api/projects/:id/tower-risk.
const express = require('express');
const { verifyToken, requireActiveUser } = require('../utils/authMiddleware');
const { resolveApiBaseUrl } = require('../utils/hateoas');
const { asyncHandler } = require('../utils/asyncHandler');
const { towerRiskRepository } = require('../repositories');

const router = express.Router();

function projectLinks(base, projectId) {
    const project = `${base}/projects/${encodeURIComponent(projectId)}`;
    return {
        project: { href: project, method: 'GET' },
        towerRisk: { href: `${project}/tower-risk`, method: 'GET' },
        towerEnvironment: { href: `${project}/tower-environment`, method: 'GET' },
    };
}

router.get('/overview', verifyToken, requireActiveUser, asyncHandler(async (req, res) => {
    const base = resolveApiBaseUrl(req);
    const [overview, model] = await Promise.all([
        towerRiskRepository.overview({ topLimit: req.query.top }),
        towerRiskRepository.getActiveModel(),
    ]);
    return res.status(200).json({
        status: 'success',
        data: {
            projects: overview.projects.map((p) => ({ ...p, _links: projectLinks(base, p.projectId) })),
            top: overview.top.map((t) => ({ ...t, _links: projectLinks(base, t.projectId) })),
            points: overview.points,
        },
        model: model ? {
            version: model.version,
            escolhido: model.escolhido,
            trainedAt: model.trainedAt,
            metrics: model.metrics,
        } : null,
        _links: {
            self: { href: `${base}/tower-risk/overview`, method: 'GET' },
        },
    });
}));

module.exports = router;
