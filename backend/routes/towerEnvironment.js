// Meio fisico por torre (Fases 3/4, docs/plans/erosao-acessos-geodados.md).
// Montado em /api/projects. Calculo em lote: scripts/computeTowerEnvironment.js;
// risco (Fase 7): scripts/trainTowerRisk.js.
const express = require('express');
const { verifyToken, requireActiveUser } = require('../utils/authMiddleware');
const { resolveApiBaseUrl } = require('../utils/hateoas');
const { asyncHandler } = require('../utils/asyncHandler');
const { towerEnvironmentRepository, towerRiskRepository } = require('../repositories');

const router = express.Router();

router.get('/:id/tower-environment', verifyToken, requireActiveUser, asyncHandler(async (req, res) => {
    const projectId = String(req.params.id || '').trim().toUpperCase();
    const items = await towerEnvironmentRepository.listByProject(projectId);
    const base = `${resolveApiBaseUrl(req)}/projects/${encodeURIComponent(projectId)}`;
    return res.status(200).json({
        status: 'success',
        data: items,
        _links: {
            self: { href: `${base}/tower-environment`, method: 'GET' },
            risk: { href: `${base}/tower-risk`, method: 'GET' },
            project: { href: base, method: 'GET' },
        },
    });
}));

// Risco de erosao por torre (Fase 7): probabilidade do modelo ativo, classe,
// percentil na linha e motivos, mais o resumo do modelo (escolhido e validacao).
router.get('/:id/tower-risk', verifyToken, requireActiveUser, asyncHandler(async (req, res) => {
    const projectId = String(req.params.id || '').trim().toUpperCase();
    const [items, model] = await Promise.all([
        towerRiskRepository.listByProject(projectId),
        towerRiskRepository.getActiveModel(),
    ]);
    const api = resolveApiBaseUrl(req);
    const base = `${api}/projects/${encodeURIComponent(projectId)}`;
    return res.status(200).json({
        status: 'success',
        data: items,
        model: model ? {
            version: model.version,
            escolhido: model.escolhido,
            trainedAt: model.trainedAt,
            metrics: model.metrics,
        } : null,
        _links: {
            self: { href: `${base}/tower-risk`, method: 'GET' },
            environment: { href: `${base}/tower-environment`, method: 'GET' },
            rainAlerts: { href: `${api}/tower-risk/rain-alerts?projectId=${encodeURIComponent(projectId)}`, method: 'GET' },
            project: { href: base, method: 'GET' },
        },
    });
}));

module.exports = router;
