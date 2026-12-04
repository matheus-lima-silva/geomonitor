// Risco de erosao de todas as linhas (Fase 6/7, docs/plans/erosao-acessos-geodados.md):
// resumo por empreendimento, torres de maior probabilidade e pontos para o mapa
// do Dashboard. Montado em /api/tower-risk. O risco por linha fica em
// GET /api/projects/:id/tower-risk.
const express = require('express');
const { verifyToken, requireActiveUser } = require('../utils/authMiddleware');
const { resolveApiBaseUrl } = require('../utils/hateoas');
const { asyncHandler } = require('../utils/asyncHandler');
const { validateQuery } = require('../middleware/validate');
const { rainAlertsQuerySchema } = require('../schemas/towerRiskSchemas');
const { towerRiskRepository, rainRepository } = require('../repositories');
const { CELL_SIZE, LIMIARES, MATRIZ, buildRainAlerts, todayInSaoPaulo } = require('../utils/rainEvents');
const { ensureFreshRain } = require('../utils/rainRefresh');

const router = express.Router();

function projectLinks(base, projectId) {
    const project = `${base}/projects/${encodeURIComponent(projectId)}`;
    return {
        project: { href: project, method: 'GET' },
        towerRisk: { href: `${project}/tower-risk`, method: 'GET' },
        towerEnvironment: { href: `${project}/tower-environment`, method: 'GET' },
        rainAlerts: { href: `${base}/tower-risk/rain-alerts?projectId=${encodeURIComponent(projectId)}`, method: 'GET' },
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
            rainAlerts: { href: `${base}/tower-risk/rain-alerts`, method: 'GET' },
        },
    });
}));

// Risco dinamico (Fase 8): chuva recente do Open-Meteo por celula x classe de
// risco da torre -> "vistoriar apos evento". A chuva e atualizada de forma
// preguicosa (utils/rainRefresh.js); falha do Open-Meteo nao derruba a rota.
router.get('/rain-alerts', verifyToken, requireActiveUser, validateQuery(rainAlertsQuerySchema), asyncHandler(async (req, res) => {
    const base = resolveApiBaseUrl(req);
    const projectId = req.query.projectId ? req.query.projectId.toUpperCase() : null;
    const refresh = await ensureFreshRain({ repository: rainRepository });
    const [status, cells, { towers, names }] = await Promise.all([
        rainRepository.getStatus(),
        rainRepository.listCells(),
        rainRepository.listTowersWithCell(CELL_SIZE, { projectId }),
    ]);
    const today = todayInSaoPaulo();
    const alerts = buildRainAlerts({ towers, cells, names, today, allTowers: Boolean(projectId) });
    const selfHref = `${base}/tower-risk/rain-alerts${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`;
    return res.status(200).json({
        status: 'success',
        data: {
            hoje: today,
            atualizadoEm: status.oldest,
            celulas: status.cells,
            atualizando: refresh.atualizando,
            erro: refresh.erro,
            regra: { tamanhoCelulaGraus: CELL_SIZE, limiares: LIMIARES, matriz: MATRIZ },
            resumo: alerts.resumo,
            projects: alerts.projects.map((p) => ({ ...p, _links: projectLinks(base, p.projectId) })),
            towers: alerts.towers,
            totalTowers: alerts.totalTowers,
        },
        _links: {
            self: { href: selfHref, method: 'GET' },
            overview: { href: `${base}/tower-risk/overview`, method: 'GET' },
        },
    });
}));

module.exports = router;
