const createDocumentTableRepository = require('./createDocumentTableRepository');
const projectGeometryRepository = require('./projectGeometryRepository');
const reportPhotoRepository = require('./reportPhotoRepository');
const reportDefaultsRepository = require('./reportDefaultsRepository');
const { normalizeText } = require('./common');

const base = createDocumentTableRepository({
    tableName: 'projects',
    projectIdFields: ['id', 'projectId', 'projetoId'],
});

// Tracado mudou (torres ou eixo): as distancias gravadas nas fotos do empreendimento
// ficaram velhas. Recalcula em lote; falha aqui tambem nao quebra o save.
async function recomputePhotoDistances(projectId) {
    try {
        const defaults = await reportDefaultsRepository.getByProjectId(projectId);
        const { updated } = await reportPhotoRepository.recomputeDistancesByProject(projectId, {
            faixaBufferM: defaults?.faixaBufferMetersSide,
            towerRadiusM: defaults?.baseTowerRadiusMeters,
        });
        if (updated > 0) {
            console.log(`[projects] tracado de ${projectId} mudou: distancias de ${updated} foto(s) recalculadas`);
        }
    } catch (error) {
        console.error('[projects] falha ao recalcular distancias das fotos:', error);
    }
}

// Apos salvar o projeto, reconstroi a geometria materializada (eixo + torres) a
// partir do payload (project_geometries). Falha na geometria NAO quebra o save —
// e uma projecao derivada, secundaria ao dado canonico.
async function save(payload, options = {}) {
    const saved = await base.save(payload, options);
    const projectId = normalizeText(saved?.id) || normalizeText(payload?.id);
    let geometryChanged = false;
    try {
        if (projectId) {
            const result = await projectGeometryRepository.upsertFromProject(projectId);
            geometryChanged = result?.changed === true;
        }
    } catch (error) {
        console.error('[projects] falha ao reconstruir project_geometries:', error);
    }
    if (geometryChanged) await recomputePhotoDistances(projectId);
    return saved;
}

module.exports = {
    ...base,
    save,
};
