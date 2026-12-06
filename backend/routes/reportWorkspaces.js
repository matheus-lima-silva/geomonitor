const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { verifyToken, requireActiveUser, requireEditor } = require('../utils/authMiddleware');
const {
    isGlobalSuperuser,
    checkWorkspaceAccess,
    requireWorkspaceRead,
    requireWorkspaceWrite,
} = require('../utils/workspaceAccess');
const {
    createHateoasResponse,
    createResourceHateoasResponse,
    resolveApiBaseUrl,
    createPaginatedHateoasResponse,
    generatePaginationLinks,
} = require('../utils/hateoas');
const { asyncHandler } = require('../utils/asyncHandler');
const { validateBody } = require('../middleware/validate');
const { workspaceCreateSchema, workspaceUpdateSchema } = require('../schemas/reportWorkspaceSchemas');
const { cropFooterSchema, cropFooterBatchSchema, cropUndoSchema, purgeCropBackupsSchema } = require('../schemas/reportPhotoSchemas');
const { PhotoCropError, cropPhotoFooter, cropPhotoFooterBatch, purgeExpiredCropBackups, undoPhotoFooterCrop } = require('../utils/photoFooterCrop');
const { getCropBackupRetentionDays } = require('../utils/retentionConfig');
const {
    reportWorkspaceRepository,
    reportPhotoRepository,
    reportJobRepository,
    workspaceImportRepository,
    workspaceKmzRequestRepository,
    mediaAssetRepository,
    workspaceMemberRepository,
    userRepository,
    inspectionRepository,
    reportDefaultsRepository,
} = require('../repositories');
const { DEFAULT_TOWER_RADIUS_M, NEIGHBOR_TOWER_FACTOR } = require('../utils/geoDistance');
const { processKmzImport } = require('../utils/kmzProcessor');
const { removeStoredMedia } = require('../utils/mediaStorage');
const { triggerWorkerRun } = require('../utils/workerTrigger');
const { sortPhotosByMode } = require('../utils/reportJobContext');

function normalizeText(value) {
    return String(value || '').trim();
}

function normalizeSlot(slot = {}) {
    return {
        id: normalizeText(slot.id) || crypto.randomUUID(),
        label: normalizeText(slot.label),
        projectId: normalizeText(slot.projectId),
        status: normalizeText(slot.status) || 'draft',
        assetCount: Number.isFinite(Number(slot.assetCount)) ? Number(slot.assetCount) : 0,
    };
}

function normalizeWorkspacePayload(data = {}, fallback = {}) {
    // inspectionId: null explicito (ex.: desclassificar) preserva o null;
    // undefined cai no fallback. Strings vazias viram null.
    const rawInspectionId = data.inspectionId !== undefined ? data.inspectionId : fallback.inspectionId;
    const inspectionId = rawInspectionId === null ? null : (normalizeText(rawInspectionId) || null);
    return {
        ...fallback,
        id: normalizeText(data.id) || normalizeText(fallback.id) || `RW-${crypto.randomUUID()}`,
        nome: normalizeText(data.nome) || normalizeText(fallback.nome),
        descricao: normalizeText(data.descricao) || normalizeText(fallback.descricao),
        projectId: normalizeText(data.projectId || fallback.projectId).toUpperCase(),
        inspectionId,
        status: normalizeText(data.status) || normalizeText(fallback.status) || 'draft',
        slots: Array.isArray(data.slots) ? data.slots.map((slot) => normalizeSlot(slot)) : (fallback.slots || []),
        draftState: data.draftState && typeof data.draftState === 'object' ? data.draftState : (fallback.draftState || {}),
        photoSortMode: normalizeText(data.photoSortMode) || normalizeText(fallback.photoSortMode) || '',
        importedAt: normalizeText(data.importedAt) || normalizeText(fallback.importedAt),
        lastGeneratedAt: normalizeText(data.lastGeneratedAt) || normalizeText(fallback.lastGeneratedAt),
    };
}

// Integridade referencial do vinculo workspace <-> vistoria. A migration
// 0009_workspace_inspection_link.sql documenta que, como `inspections` usa
// document-store (JSONB, sem FK fisica), a checagem acontece aqui no handler
// antes de aceitar um inspection_id no payload. Retorna true quando o id e
// null/vazio (sem vinculo, sempre permitido) ou quando a vistoria existe.
async function inspectionExists(inspectionId) {
    if (!inspectionId) return true;
    const inspection = await inspectionRepository.getById(inspectionId);
    return Boolean(inspection);
}

// Assunto da foto (torre em si, via de acesso ou contexto). Fora da lista cai em 'torre'.
const PHOTO_SUBJECTS = new Set(['torre', 'acesso', 'contexto']);
function normalizePhotoSubject(value) {
    const key = normalizeText(value).toLowerCase();
    return PHOTO_SUBJECTS.has(key) ? key : 'torre';
}

function normalizePhoto(photo = {}, workspaceId = '', fallbackProjectId = '') {
    return {
        id: normalizeText(photo.id) || `RPH-${crypto.randomUUID()}`,
        workspaceId,
        projectId: normalizeText(photo.projectId) || fallbackProjectId,
        mediaAssetId: normalizeText(photo.mediaAssetId),
        towerId: normalizeText(photo.towerId),
        towerSource: normalizeText(photo.towerSource) || 'manual',
        includeInReport: Boolean(photo.includeInReport),
        caption: normalizeText(photo.caption),
        subject: normalizePhotoSubject(photo.subject),
        captureAt: normalizeText(photo.captureAt),
        gpsLat: Number.isFinite(Number(photo.gpsLat)) ? Number(photo.gpsLat) : null,
        gpsLon: Number.isFinite(Number(photo.gpsLon)) ? Number(photo.gpsLon) : null,
        insideRightOfWay: photo.insideRightOfWay === true,
        insideTowerRadius: photo.insideTowerRadius === true,
        distanceToAxisM: Number.isFinite(Number(photo.distanceToAxisM)) ? Number(photo.distanceToAxisM) : null,
        distanceToTowerM: Number.isFinite(Number(photo.distanceToTowerM)) ? Number(photo.distanceToTowerM) : null,
        curationStatus: normalizeText(photo.curationStatus) || 'draft',
        manualOverride: photo.manualOverride === true,
        sortOrder: Number.isFinite(Number(photo.sortOrder)) ? Number(photo.sortOrder) : 0,
        importSource: normalizeText(photo.importSource) || 'manual',
        updatedAt: new Date().toISOString(),
    };
}

function createWorkspacePhotoResponse(req, workspaceId, photo) {
    const photoId = normalizeText(photo.id);
    const extraLinks = {
        workspace: { href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}`, method: 'GET' },
    };

    if (photo.projectId) {
        extraLinks.projectPhoto = {
            href: `${resolveApiBaseUrl(req)}/projects/${photo.projectId}/photos/${photoId}`,
            method: 'GET',
        };
    }

    // Transicoes de estado validas (ativa -> lixeira -> arquivo).
    const photoBase = `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/photos/${photoId}`;
    if (photo.archivedAt) {
        extraLinks.unarchiveToTrash = { href: `${photoBase}/unarchive-to-trash`, method: 'POST' };
    } else if (photo.deletedAt) {
        extraLinks.restore = { href: `${photoBase}/restore`, method: 'POST' };
        extraLinks.archive = { href: `${photoBase}/archive`, method: 'POST' };
        extraLinks.delete = { href: photoBase, method: 'DELETE' };
    } else {
        extraLinks.trash = { href: `${photoBase}/trash`, method: 'POST' };
    }

    // Corte do rodape da marca d'agua (lightbox). Undo so quando ha historico.
    if (photo.mediaAssetId) {
        extraLinks.cropFooter = {
            href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/photos/${photoId}/crop-footer`,
            method: 'POST',
        };
        if (Array.isArray(photo.cropHistory) && photo.cropHistory.length > 0) {
            extraLinks.cropFooterUndo = {
                href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/photos/${photoId}/crop-footer/undo`,
                method: 'POST',
            };
        }
    }

    return createResourceHateoasResponse(
        req,
        photo,
        `report-workspaces/${workspaceId}/photos/${photoId}`,
        {
            allowDelete: false,
            collectionPath: `report-workspaces/${workspaceId}/photos`,
            extraLinks,
        },
    );
}

// Links das colecoes de fotos do workspace (respostas de acoes em lote).
function workspacePhotoCollectionLinks(req, workspaceId) {
    const base = `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}`;
    return {
        workspace: { href: base, method: 'GET' },
        photos: { href: `${base}/photos`, method: 'GET' },
        trashedPhotos: { href: `${base}/photos/trash`, method: 'GET' },
        emptyTrash: { href: `${base}/photos/trash`, method: 'DELETE' },
        archiveAllTrash: { href: `${base}/photos/archive-all-trash`, method: 'POST' },
        archiveTrashOlderThan: { href: `${base}/photos/archive-trash-older-than`, method: 'POST' },
    };
}

// Links HATEOAS padronizados para um recurso de membro.
// O recurso "membro" e identificado pelo par (workspaceId, userId), entao
// o path canonico e /report-workspaces/:id/members/:userId.
function createMemberHateoasResponse(req, workspaceId, member, { allowDelete = true } = {}) {
    const userId = member?.userId || '';
    return createResourceHateoasResponse(
        req,
        member,
        `report-workspaces/${workspaceId}/members/${userId}`,
        {
            allowSelf: false,
            allowUpdate: false,
            allowDelete,
            collectionPath: `report-workspaces/${workspaceId}/members`,
            extraLinks: {
                workspace: {
                    href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}`,
                    method: 'GET',
                },
            },
        },
    );
}

// Monta a resposta HATEOAS de um workspace inserindo o campo currentUserRole
// e um link extra para a sub-resource /members. Precisa fazer merge manual
// porque createHateoasResponse sobrescreve _links.
function buildWorkspaceResponse(req, workspace, { currentUserRole } = {}) {
    const base = createHateoasResponse(req, workspace, 'report-workspaces', workspace.id);
    const wsBase = `${resolveApiBaseUrl(req)}/report-workspaces/${workspace.id}`;
    const links = {
        ...base._links,
        members: { href: `${wsBase}/members`, method: 'GET' },
        ...workspacePhotoCollectionLinks(req, workspace.id),
        import: { href: `${wsBase}/import`, method: 'POST' },
        organizePhotos: { href: `${wsBase}/photos/organize`, method: 'POST' },
        reorderPhotos: { href: `${wsBase}/photos/reorder`, method: 'POST' },
        manualOrderPhotos: { href: `${wsBase}/photos/manual-order`, method: 'POST' },
        cropFooterBatch: { href: `${wsBase}/photos/crop-footer-batch`, method: 'POST' },
        requestKmz: { href: `${wsBase}/kmz`, method: 'POST' },
        circuitCheck: { href: `${wsBase}/photos/circuit-check`, method: 'GET' },
    };
    delete links.workspace; // ja e o self
    // Lixeira do workspace: trash quando ativo, restore quando ja na lixeira.
    if (workspace.deletedAt) {
        links.restore = { href: `${wsBase}/restore`, method: 'POST' };
    } else {
        links.trash = { href: `${wsBase}/trash`, method: 'POST' };
    }
    if (workspace.inspectionId) {
        links.inspection = {
            href: `${resolveApiBaseUrl(req)}/inspections/${workspace.inspectionId}`,
            method: 'GET',
        };
    }
    return {
        ...base,
        currentUserRole,
        _links: links,
    };
}

function buildWorkspaceKmzLinks(req, workspaceId, requestEntry) {
    const links = {
        workspace: { href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}`, method: 'GET' },
    };

    const lastJobId = normalizeText(requestEntry?.lastJobId);
    if (lastJobId) {
        links.job = {
            href: `${resolveApiBaseUrl(req)}/report-jobs/${lastJobId}`,
            method: 'GET',
        };
    }

    const outputKmzMediaId = normalizeText(requestEntry?.outputKmzMediaId);
    if (outputKmzMediaId) {
        links.download = {
            href: `${resolveApiBaseUrl(req)}/media/${outputKmzMediaId}/access-url`,
            method: 'GET',
        };
    }

    return links;
}

router.get('/', verifyToken, requireActiveUser, asyncHandler(async (req, res) => {
    // Busca tudo e filtra por acesso — paginacao aplicada in-memory apos filtro,
    // ja que a visibilidade e por usuario, nao por query SQL global.
    const workspaces = await reportWorkspaceRepository.list();
    const superuser = isGlobalSuperuser(req.userProfile);

    let visible = workspaces;
    if (!superuser) {
        const memberWorkspaceIds = new Set(
            await workspaceMemberRepository.listWorkspaceIdsByUser(req.user?.uid),
        );
        visible = workspaces.filter((workspace) => memberWorkspaceIds.has(workspace.id));
    }

    // Resolve currentUserRole de cada workspace visivel em uma unica query
    // batch — evita N consultas e permite ao frontend decidir se mostra
    // botoes de gerenciamento sem um roundtrip extra ao endpoint /members.
    let roleMap = new Map();
    if (!superuser && visible.length > 0) {
        roleMap = await workspaceMemberRepository.listRolesForUser(
            req.user?.uid,
            visible.map((w) => w.id),
        );
    }
    const resolveRole = (workspaceId) => (superuser ? 'owner' : (roleMap.get(workspaceId) || null));

    const wantsPagination = req.query.page != null || req.query.limit != null;
    if (wantsPagination) {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
        const total = visible.length;
        const start = (page - 1) * limit;
        const pageItems = visible.slice(start, start + limit).map((workspace) =>
            buildWorkspaceResponse(req, workspace, { currentUserRole: resolveRole(workspace.id) }),
        );

        // createPaginatedHateoasResponse re-envelopa com _links de paginacao,
        // mas ele tambem chama createHateoasResponse por item e sobrescreve
        // nossos _links. Por isso preferimos montar a paginacao manualmente
        // preservando os _links ja hidratados.
        const pagination = {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        };
        const paginationLinks = generatePaginationLinks(req, {
            page,
            limit,
            total,
            collectionPath: 'report-workspaces',
        });
        return res.status(200).json({
            status: 'success',
            data: pageItems,
            pagination,
            _links: paginationLinks,
        });
    }

    return res.status(200).json({
        status: 'success',
        data: visible.map((workspace) =>
            buildWorkspaceResponse(req, workspace, { currentUserRole: resolveRole(workspace.id) }),
        ),
    });
}));

router.get('/:id', verifyToken, requireActiveUser, requireWorkspaceRead, asyncHandler(async (req, res) => {
    const workspace = await reportWorkspaceRepository.getById(req.params.id);
    if (!workspace) {
        return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
    }

    // req.workspaceAccess e anexado pelo middleware requireWorkspaceRead com
    // { allowed, reason, role }. Expomos `currentUserRole` como atalho
    // informativo e acrescentamos o link _links.members apontando para a
    // sub-resource, seguindo o padrao HATEOAS do resto do projeto.
    return res.status(200).json({
        status: 'success',
        data: buildWorkspaceResponse(req, workspace, {
            currentUserRole: req.workspaceAccess?.role || null,
        }),
    });
}));

router.post('/', verifyToken, requireEditor, validateBody(workspaceCreateSchema), asyncHandler(async (req, res) => {
    const { data, meta = {} } = req.body;
    const payload = normalizeWorkspacePayload(data);

    // Bloqueia referencia pendente: inspectionId nao-null tem que apontar para
    // uma vistoria existente. null/ausente segue permitido (sem vinculo).
    if (!(await inspectionExists(payload.inspectionId))) {
        return res.status(400).json({ status: 'error', message: 'Vistoria nao encontrada' });
    }

    const saved = await reportWorkspaceRepository.save({
        ...payload,
        updatedAt: new Date().toISOString(),
        updatedBy: meta.updatedBy || req.user?.email || 'API',
    }, { merge: true });

    // Registra o criador como owner local do workspace, mesmo que ele ja
    // seja superuser global — assim a UI consegue exibir "meus workspaces"
    // corretamente quando ele perder o privilegio global no futuro.
    const creatorId = req.user?.uid;
    if (creatorId && creatorId !== 'internal-worker') {
        try {
            await workspaceMemberRepository.addMember(
                payload.id,
                creatorId,
                'owner',
                req.user?.email || 'API',
            );
        } catch (memberError) {
            console.error('[report-workspaces API] Falha ao registrar owner do workspace', payload.id, memberError);
        }
    }

    return res.status(201).json({
        status: 'success',
        data: buildWorkspaceResponse(req, { ...(saved || payload), id: payload.id }),
    });
}));

router.put('/:id', verifyToken, requireEditor, requireWorkspaceWrite, validateBody(workspaceUpdateSchema), asyncHandler(async (req, res) => {
    const { data, meta = {} } = req.body;
    const current = await reportWorkspaceRepository.getById(req.params.id) || {};
    const payload = normalizeWorkspacePayload({ ...data, id: req.params.id }, current);

    // Mesma validacao referencial do POST, mas so quando inspectionId vem
    // explicitamente nesta requisicao — evita re-validar (e potencialmente
    // bloquear) um vinculo preexistente em updates de outros campos. null
    // explicito = desclassificar, sempre permitido.
    if (data.inspectionId !== undefined && !(await inspectionExists(payload.inspectionId))) {
        return res.status(400).json({ status: 'error', message: 'Vistoria nao encontrada' });
    }

    const saved = await reportWorkspaceRepository.save({
        ...payload,
        updatedAt: new Date().toISOString(),
        updatedBy: meta.updatedBy || req.user?.email || 'API',
    }, { merge: true });

    // Fix REST: PUT retorna 200 (nao 201 — aquele e pra POST create).
    return res.status(200).json({
        status: 'success',
        data: buildWorkspaceResponse(req, { ...(saved || payload), id: req.params.id }),
    });
}));

router.post('/:id/trash', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const current = await reportWorkspaceRepository.getById(req.params.id);
        if (!current) return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        const saved = await reportWorkspaceRepository.save(
            { ...current, deletedAt: new Date().toISOString(), updatedBy: req.user?.email || 'API' },
            { merge: true },
        );
        return res.status(200).json({ status: 'success', data: buildWorkspaceResponse(req, { ...(saved || current), id: req.params.id }) });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao mover workspace para lixeira' });
    }
});

router.post('/:id/restore', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const current = await reportWorkspaceRepository.getById(req.params.id);
        if (!current) return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        const { deletedAt, ...rest } = current;
        const saved = await reportWorkspaceRepository.save(
            { ...rest, deletedAt: null, updatedBy: req.user?.email || 'API' },
            { merge: true },
        );
        return res.status(200).json({ status: 'success', data: buildWorkspaceResponse(req, { ...(saved || rest), id: req.params.id }) });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/restore:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao restaurar workspace da lixeira' });
    }
});

router.delete('/:id', verifyToken, requireEditor, requireWorkspaceWrite, asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);

    // A FK report_photos.workspace_id e ON DELETE CASCADE: o banco remove as linhas
    // das fotos junto com o workspace, mas nao os objetos no S3. Limpamos o storage
    // explicitamente ANTES (mesmo padrao do esvaziar lixeira), deixando o cascade
    // apenas como rede de seguranca.
    const removedPhotos = await reportPhotoRepository.removeAllByWorkspace(workspaceId);
    const mediaAssetIds = removedPhotos.map((photo) => photo.mediaAssetId).filter(Boolean);
    if (mediaAssetIds.length > 0) {
        const assets = await mediaAssetRepository.listByIds(mediaAssetIds);
        const removedAssetIds = [];
        for (const asset of assets) {
            try {
                await removeStoredMedia(asset);
                removedAssetIds.push(asset.id);
            } catch (cleanupError) {
                console.error('[report-workspaces API] Falha ao limpar storage ao deletar workspace', asset.id, cleanupError);
            }
        }
        try {
            await mediaAssetRepository.removeByIds(removedAssetIds);
        } catch (cleanupError) {
            console.error('[report-workspaces API] Falha ao remover media assets em lote ao deletar workspace', cleanupError);
        }
    }

    await reportWorkspaceRepository.remove(workspaceId);
    return res.status(204).send();
}));

router.post('/:id/import', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        if (!workspaceId) {
            return res.status(400).json({ status: 'error', message: 'Workspace invalido.' });
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const existingData = await reportWorkspaceRepository.getById(workspaceId) || {};

        const nextData = {
            ...normalizeWorkspacePayload({ ...existingData, ...data, id: workspaceId }, existingData),
            importedAt: new Date().toISOString(),
            importSource: normalizeText(data.importSource) || normalizeText(data.sourceType) || 'manual',
            updatedAt: new Date().toISOString(),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        };

        // Mesma integridade referencial do POST/PUT: so quando o import traz
        // inspectionId explicito no payload (o fluxo comum nao traz e mantem o
        // vinculo preexistente). null/ausente segue permitido.
        if (data.inspectionId !== undefined && !(await inspectionExists(nextData.inspectionId))) {
            return res.status(400).json({ status: 'error', message: 'Vistoria nao encontrada' });
        }

        const saved = await reportWorkspaceRepository.save(nextData, { merge: true });
        const workspaceImportId = `WIM-${crypto.randomUUID()}`;
        await workspaceImportRepository.save({
            id: workspaceImportId,
            workspaceId,
            sourceType: normalizeText(data.sourceType) || 'manual',
            status: 'completed',
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            summaryJson: data.summaryJson && typeof data.summaryJson === 'object' ? data.summaryJson : {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        }, { merge: true });

        return res.status(200).json({
            status: 'success',
            data: buildWorkspaceResponse(req, { ...(saved || nextData), id: workspaceId }),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/import:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao importar workspace de relatorio' });
    }
});

router.get('/:id/photos', verifyToken, requireActiveUser, requireWorkspaceRead, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photos = await reportPhotoRepository.listByWorkspace(workspaceId);

        return res.status(200).json({
            status: 'success',
            data: photos.map((photo) => createWorkspacePhotoResponse(req, workspaceId, photo)),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error GET /:id/photos:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao listar fotos do workspace' });
    }
});

router.get('/:id/photos/trash', verifyToken, requireActiveUser, requireWorkspaceRead, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photos = await reportPhotoRepository.listTrashedByWorkspace(workspaceId);

        return res.status(200).json({
            status: 'success',
            data: photos.map((photo) => createWorkspacePhotoResponse(req, workspaceId, photo)),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error GET /:id/photos/trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao listar fotos na lixeira' });
    }
});

// Leitura de uma foto do workspace (alvo do link `self`). Declarada depois de
// /photos/trash para que "trash" nao seja lido como photoId.
// Fotos mais perto de torre de OUTRO empreendimento (circuito paralelo em torres
// distintas, linha vizinha): aviso para conferir se a foto esta no empreendimento
// certo. So leitura; a regra fica em reportPhotoRepository.listCloserToOtherProject.
router.get('/:id/photos/circuit-check', verifyToken, requireActiveUser, requireWorkspaceRead, asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);
    const workspace = await reportWorkspaceRepository.getById(workspaceId);
    if (!workspace) {
        return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
    }
    const projectId = normalizeText(workspace.projectId).toUpperCase();
    const defaults = projectId ? await reportDefaultsRepository.getByProjectId(projectId) : null;
    const radiusM = Number.isFinite(Number(defaults?.baseTowerRadiusMeters)) && Number(defaults.baseTowerRadiusMeters) > 0
        ? Number(defaults.baseTowerRadiusMeters)
        : DEFAULT_TOWER_RADIUS_M;
    const photos = await reportPhotoRepository.listCloserToOtherProject(workspaceId, {
        radiusM,
        factor: NEIGHBOR_TOWER_FACTOR,
    });

    const base = resolveApiBaseUrl(req);
    const wsBase = `${base}/report-workspaces/${encodeURIComponent(workspaceId)}`;
    const projectHref = (id) => `${base}/projects/${encodeURIComponent(id)}`;
    const byProject = new Map();
    photos.forEach((photo) => {
        const key = photo.other.projectId;
        const entry = byProject.get(key) || { projectId: key, nome: photo.other.nome, fotos: 0, torres: new Set() };
        entry.fotos += 1;
        if (photo.other.towerNumber) entry.torres.add(photo.other.towerNumber);
        byProject.set(key, entry);
    });

    return res.status(200).json({
        status: 'success',
        data: {
            regra: { raioTorreM: radiusM, fator: NEIGHBOR_TOWER_FACTOR },
            total: photos.length,
            projects: [...byProject.values()]
                .sort((a, b) => b.fotos - a.fotos || a.projectId.localeCompare(b.projectId))
                .map((entry) => ({
                    projectId: entry.projectId,
                    nome: entry.nome,
                    fotos: entry.fotos,
                    torres: [...entry.torres],
                    _links: { project: { href: projectHref(entry.projectId), method: 'GET' } },
                })),
            photos: photos.map((photo) => ({
                ...photo,
                _links: {
                    photo: { href: `${wsBase}/photos/${encodeURIComponent(photo.photoId)}`, method: 'GET' },
                    otherProject: { href: projectHref(photo.other.projectId), method: 'GET' },
                },
            })),
        },
        _links: {
            self: { href: `${wsBase}/photos/circuit-check`, method: 'GET' },
            workspace: { href: wsBase, method: 'GET' },
            photos: { href: `${wsBase}/photos`, method: 'GET' },
        },
    });
}));

router.get('/:id/photos/:photoId', verifyToken, requireActiveUser, requireWorkspaceRead, asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);
    const photo = await reportPhotoRepository.getById(normalizeText(req.params.photoId));
    if (!photo || photo.workspaceId !== workspaceId) {
        return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
    }
    return res.status(200).json({
        status: 'success',
        data: createWorkspacePhotoResponse(req, workspaceId, photo),
    });
}));

router.post('/:id/photos/:photoId/trash', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);

        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || photo.workspaceId !== workspaceId) {
            return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
        }

        const trashed = await reportPhotoRepository.softDelete(photoId);

        return res.status(200).json({
            status: 'success',
            message: 'Foto movida para lixeira',
            data: createWorkspacePhotoResponse(req, workspaceId, trashed || photo),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/:photoId/trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao mover foto para lixeira' });
    }
});

router.post('/:id/photos/:photoId/restore', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);

        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || photo.workspaceId !== workspaceId) {
            return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
        }

        const restored = await reportPhotoRepository.restore(photoId);

        return res.status(200).json({
            status: 'success',
            message: 'Foto restaurada da lixeira',
            data: createWorkspacePhotoResponse(req, workspaceId, restored || photo),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/:photoId/restore:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao restaurar foto da lixeira' });
    }
});

// Arquiva foto individual (so se estiver na lixeira).
router.post('/:id/photos/:photoId/archive', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);

        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || photo.workspaceId !== workspaceId) {
            return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
        }

        const updated = await reportPhotoRepository.archive(photoId);
        if (!updated) {
            return res.status(400).json({
                status: 'error',
                code: 'NOT_IN_TRASH',
                message: 'So e possivel arquivar fotos que estao na lixeira.',
            });
        }

        return res.status(200).json({
            status: 'success',
            message: 'Foto arquivada',
            data: createWorkspacePhotoResponse(req, workspaceId, updated),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/:photoId/archive:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao arquivar foto' });
    }
});

// Bulk: arquiva todas as fotos da lixeira do workspace com deleted_at mais
// velho que N dias. Se o body nao trouxer `days`, usa o threshold admin
// (rules_config.retencao.lixeira_para_arquivo_dias, default 30).
router.post('/:id/photos/archive-trash-older-than', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const bodyDays = Number(req.body?.data?.days ?? req.body?.days);
        const { clampDays, getTrashRetentionDays } = require('../utils/retentionConfig');
        const clamped = clampDays(bodyDays);
        const days = clamped !== null ? clamped : await getTrashRetentionDays();

        const { count } = await reportPhotoRepository.archiveOlderThanDays(workspaceId, days);
        return res.status(200).json({
            status: 'success',
            message: `${count} foto(s) arquivada(s)`,
            data: { count, days, _links: workspacePhotoCollectionLinks(req, workspaceId) },
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/archive-trash-older-than:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao arquivar fotos antigas' });
    }
});

// Bulk: arquiva TODAS as fotos da lixeira do workspace agora, ignorando o
// threshold de retencao. Dispara pelo botao "Arquivar todas" na lixeira.
// Reversivel via POST /:id/photos/:photoId/unarchive-to-trash.
router.post('/:id/photos/archive-all-trash', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }
        const { count } = await reportPhotoRepository.archiveAllTrashed(workspaceId);
        return res.status(200).json({
            status: 'success',
            message: `${count} foto(s) arquivada(s)`,
            data: { count, _links: workspacePhotoCollectionLinks(req, workspaceId) },
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/archive-all-trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao arquivar lixeira' });
    }
});

// Devolve foto arquivada para a lixeira.
router.post('/:id/photos/:photoId/unarchive-to-trash', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);

        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || photo.workspaceId !== workspaceId) {
            return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
        }

        const updated = await reportPhotoRepository.unarchiveToTrash(photoId);
        if (!updated) {
            return res.status(400).json({
                status: 'error',
                code: 'NOT_ARCHIVED',
                message: 'So e possivel desarquivar fotos que estao no arquivo.',
            });
        }

        return res.status(200).json({
            status: 'success',
            message: 'Foto devolvida para a lixeira',
            data: createWorkspacePhotoResponse(req, workspaceId, updated),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/:photoId/unarchive-to-trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao desarquivar foto' });
    }
});

router.delete('/:id/photos/trash', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const removed = await reportPhotoRepository.removeAllTrashed(workspaceId);

        // Evita N+1: busca todos os assets de uma vez e deleta em lote. O unico
        // trabalho por item que sobra e o I/O de storage (removeStoredMedia), que
        // nao da pra batchear no S3. As linhas do banco saem em 1 query.
        const mediaAssetIds = removed
            .map((item) => item.mediaAssetId)
            .filter(Boolean);

        if (mediaAssetIds.length > 0) {
            const assets = await mediaAssetRepository.listByIds(mediaAssetIds);
            const removedAssetIds = [];
            for (const asset of assets) {
                try {
                    await removeStoredMedia(asset);
                    removedAssetIds.push(asset.id);
                } catch (cleanupError) {
                    console.error('[report-workspaces API] Falha ao limpar storage do media asset', asset.id, cleanupError);
                }
            }
            try {
                await mediaAssetRepository.removeByIds(removedAssetIds);
            } catch (cleanupError) {
                console.error('[report-workspaces API] Falha ao remover media assets em lote', cleanupError);
            }
        }

        // NOTA: este DELETE retorna 200 (nao 204) deliberadamente porque carrega
        // payload informativo (count de fotos purgadas). REST aceita 200 em bulk
        // deletes que reportam o resultado da operacao. NAO trocar para 204.
        return res.status(200).json({
            status: 'success',
            message: `${removed.length} foto(s) removida(s) permanentemente`,
            data: { count: removed.length, _links: workspacePhotoCollectionLinks(req, workspaceId) },
        });
    } catch (error) {
        console.error('[report-workspaces API] Error DELETE /:id/photos/trash:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao esvaziar lixeira de fotos' });
    }
});

router.delete('/:id/photos/:photoId', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || photo.workspaceId !== workspaceId) {
            return res.status(404).json({ status: 'error', message: 'Foto nao vinculada a este workspace ou nao encontrada' });
        }

        await reportPhotoRepository.remove(photoId);

        if (photo.mediaAssetId) {
            const asset = await mediaAssetRepository.getById(photo.mediaAssetId);
            if (asset) {
                await removeStoredMedia(asset);
                await mediaAssetRepository.remove(photo.mediaAssetId);
            }
        }

        return res.status(204).send();
    } catch (error) {
        console.error('[report-workspaces API] Error DELETE /:id/photos/:photoId:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao deletar foto do workspace' });
    }
});

router.put('/:id/photos/:photoId', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const photoId = normalizeText(req.params.photoId);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const workspace = await reportWorkspaceRepository.getById(workspaceId);

        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const currentData = await reportPhotoRepository.getById(photoId) || {};
        const nextData = {
            ...normalizePhoto({ ...currentData, ...data, id: photoId }, workspaceId, normalizeText(workspace.projectId).toUpperCase()),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        };

        const saved = await reportPhotoRepository.save(nextData, { merge: true });

        return res.status(200).json({
            status: 'success',
            data: createWorkspacePhotoResponse(req, workspaceId, saved || nextData),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error PUT /:id/photos/:photoId:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao salvar foto do workspace' });
    }
});

// ── Corte do rodape da marca d'agua (lightbox de curadoria) ───────────────────
// Carrega workspace, foto e media_asset ou responde o erro adequado.
async function loadPhotoCropContext(req, res) {
    const workspaceId = normalizeText(req.params.id);
    const photoId = normalizeText(req.params.photoId);
    const workspace = await reportWorkspaceRepository.getById(workspaceId);
    if (!workspace) {
        res.status(404).json({ status: 'error', code: 'WORKSPACE_NOT_FOUND', message: 'Workspace nao encontrado' });
        return null;
    }
    const photo = await reportPhotoRepository.getById(photoId);
    if (!photo || normalizeText(photo.workspaceId) !== workspaceId) {
        res.status(404).json({ status: 'error', code: 'PHOTO_NOT_FOUND', message: 'Foto nao encontrada neste workspace' });
        return null;
    }
    const mediaAssetId = normalizeText(photo.mediaAssetId);
    const asset = mediaAssetId ? await mediaAssetRepository.getById(mediaAssetId) : null;
    if (!asset) {
        res.status(400).json({ status: 'error', code: 'PHOTO_WITHOUT_MEDIA', message: 'Foto sem arquivo de midia disponivel para corte' });
        return null;
    }
    return { workspaceId, photoId, workspace, photo, asset };
}

function respondPhotoCropError(res, error) {
    if (error instanceof PhotoCropError) {
        res.status(error.status).json({ status: 'error', code: error.code, message: error.message });
        return true;
    }
    return false;
}

router.post('/:id/photos/:photoId/crop-footer', verifyToken, requireEditor, requireWorkspaceWrite, validateBody(cropFooterSchema), asyncHandler(async (req, res) => {
    const context = await loadPhotoCropContext(req, res);
    if (!context) return undefined;
    const { data = {}, meta = {} } = req.body || {};
    const actor = meta.updatedBy || req.user?.email || 'API';
    try {
        const result = await cropPhotoFooter({
            photo: context.photo,
            asset: context.asset,
            pixels: data.pixels,
            percent: data.percent,
            actor,
        });
        schedulePurgeWorkspaceCropBackups(context.workspaceId, actor);
        return res.status(200).json({
            status: 'success',
            data: createWorkspacePhotoResponse(req, context.workspaceId, result.photo),
        });
    } catch (error) {
        if (respondPhotoCropError(res, error)) return undefined;
        throw error;
    }
}));

router.post('/:id/photos/:photoId/crop-footer/undo', verifyToken, requireEditor, requireWorkspaceWrite, validateBody(cropUndoSchema), asyncHandler(async (req, res) => {
    const context = await loadPhotoCropContext(req, res);
    if (!context) return undefined;
    const meta = req.body?.meta || {};
    const actor = meta.updatedBy || req.user?.email || 'API';
    try {
        const result = await undoPhotoFooterCrop({ photo: context.photo, asset: context.asset, actor });
        schedulePurgeWorkspaceCropBackups(context.workspaceId, actor);
        return res.status(200).json({
            status: 'success',
            data: createWorkspacePhotoResponse(req, context.workspaceId, result.photo),
        });
    } catch (error) {
        if (respondPhotoCropError(res, error)) return undefined;
        throw error;
    }
}));

// Retencao automatica dos backups de corte do workspace (best-effort, fora da
// resposta). Roda apos cada corte/desfazer/lote; a rota manual abaixo faz o mesmo.
async function purgeWorkspaceCropBackups(workspaceId, { days, actor } = {}) {
    const retentionDays = Number.isInteger(Number(days)) ? Number(days) : await getCropBackupRetentionDays();
    const photos = await reportPhotoRepository.listWithCropHistoryByWorkspace(workspaceId);
    const targets = [];
    for (const photo of photos) {
        const mediaAssetId = normalizeText(photo.mediaAssetId);
        const asset = mediaAssetId ? await mediaAssetRepository.getById(mediaAssetId) : null;
        targets.push({ photo, asset: asset || { id: mediaAssetId } });
    }
    return purgeExpiredCropBackups({ targets, days: retentionDays, actor: actor || 'retention' });
}

function schedulePurgeWorkspaceCropBackups(workspaceId, actor) {
    setImmediate(() => {
        purgeWorkspaceCropBackups(workspaceId, { actor }).catch((error) => {
            console.warn('[report-workspaces API] retencao de backups de corte falhou:', error?.message || error);
        });
    });
}

router.post('/:id/photos/crop-footer-batch', verifyToken, requireEditor, requireWorkspaceWrite, validateBody(cropFooterBatchSchema), asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);
    const workspace = await reportWorkspaceRepository.getById(workspaceId);
    if (!workspace) {
        return res.status(404).json({ status: 'error', code: 'WORKSPACE_NOT_FOUND', message: 'Workspace nao encontrado' });
    }
    const { data = {}, meta = {} } = req.body || {};
    const actor = meta.updatedBy || req.user?.email || 'API';
    const targets = [];
    const skipped = [];
    for (const rawId of data.photoIds) {
        const photoId = normalizeText(rawId);
        const photo = await reportPhotoRepository.getById(photoId);
        if (!photo || normalizeText(photo.workspaceId) !== workspaceId) {
            skipped.push({ photoId, code: 'PHOTO_NOT_FOUND', message: 'Foto nao encontrada neste workspace.' });
            continue;
        }
        const mediaAssetId = normalizeText(photo.mediaAssetId);
        const asset = mediaAssetId ? await mediaAssetRepository.getById(mediaAssetId) : null;
        if (!asset) {
            skipped.push({ photoId, code: 'PHOTO_WITHOUT_MEDIA', message: 'Foto sem arquivo de midia disponivel para corte.' });
            continue;
        }
        targets.push({ photo, asset });
    }
    const result = await cropPhotoFooterBatch({
        targets,
        pixels: data.pixels,
        percent: data.percent,
        skipCropped: data.skipCropped !== false,
        actor,
    });
    schedulePurgeWorkspaceCropBackups(workspaceId, actor);
    return res.status(200).json({
        status: 'success',
        data: createResourceHateoasResponse(req, {
            cropped: result.cropped,
            skipped: [...skipped, ...result.skipped],
            photos: result.photos.map((photo) => createWorkspacePhotoResponse(req, workspaceId, photo)),
        }, `report-workspaces/${workspaceId}/photos/crop-footer-batch`, {
            allowSelf: false,
            allowUpdate: false,
            allowDelete: false,
            collectionPath: `report-workspaces/${workspaceId}/photos`,
            extraLinks: workspacePhotoCollectionLinks(req, workspaceId),
        }),
    });
}));

router.post('/:id/photos/purge-crop-backups', verifyToken, requireEditor, requireWorkspaceWrite, validateBody(purgeCropBackupsSchema), asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);
    const workspace = await reportWorkspaceRepository.getById(workspaceId);
    if (!workspace) {
        return res.status(404).json({ status: 'error', code: 'WORKSPACE_NOT_FOUND', message: 'Workspace nao encontrado' });
    }
    const { data = {}, meta = {} } = req.body || {};
    const actor = meta.updatedBy || req.user?.email || 'API';
    const result = await purgeWorkspaceCropBackups(workspaceId, { days: data?.days, actor });
    return res.status(200).json({
        status: 'success',
        message: `${result.purged} backup(s) de corte apagado(s)`,
        data: createResourceHateoasResponse(req, result, `report-workspaces/${workspaceId}/photos/purge-crop-backups`, {
            allowSelf: false,
            allowUpdate: false,
            allowDelete: false,
            collectionPath: `report-workspaces/${workspaceId}/photos`,
            extraLinks: workspacePhotoCollectionLinks(req, workspaceId),
        }),
    });
}));

router.post('/:id/photos/organize', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const workspace = await reportWorkspaceRepository.getById(workspaceId);

        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const summary = {
            totalReceived: Number.isFinite(Number(data.totalReceived)) ? Number(data.totalReceived) : 0,
            withGps: Number.isFinite(Number(data.withGps)) ? Number(data.withGps) : 0,
            withSuggestedTower: Number.isFinite(Number(data.withSuggestedTower)) ? Number(data.withSuggestedTower) : 0,
            pendingLinkage: Number.isFinite(Number(data.pendingLinkage)) ? Number(data.pendingLinkage) : 0,
            mode: normalizeText(data.mode) || 'manual',
        };

        await reportWorkspaceRepository.save({
            ...workspace,
            organizationSummary: summary,
            updatedAt: new Date().toISOString(),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        }, { merge: true });

        return res.status(202).json({
            status: 'success',
            data: createResourceHateoasResponse(
                req,
                { workspaceId, summary },
                `report-workspaces/${workspaceId}`,
                {
                    collectionPath: 'report-workspaces',
                    allowUpdate: false,
                    allowDelete: false,
                    extraLinks: {
                        photos: { href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/photos`, method: 'GET' },
                    },
                },
            ),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/organize:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao organizar fotos do workspace' });
    }
});

const PHOTO_SORT_MODES = ['tower_asc', 'tower_desc', 'capture_date_asc', 'capture_date_desc', 'sort_order_asc', 'caption_asc'];

router.post('/:id/photos/reorder', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const photoSortMode = normalizeText(data.photoSortMode);

        if (!PHOTO_SORT_MODES.includes(photoSortMode)) {
            return res.status(400).json({ status: 'error', message: `Modo de ordenacao invalido. Use: ${PHOTO_SORT_MODES.join(', ')}` });
        }

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const photos = await reportPhotoRepository.listByWorkspace(workspaceId);
        const sorted = sortPhotosByMode(photos, photoSortMode);
        const updates = sorted.map((photo, index) => ({ id: photo.id, sortOrder: index + 1 }));

        await reportPhotoRepository.batchUpdateSortOrder(updates);

        await reportWorkspaceRepository.save({
            ...workspace,
            photoSortMode,
            updatedAt: new Date().toISOString(),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        }, { merge: true });

        const updatedPhotos = await reportPhotoRepository.listByWorkspace(workspaceId);

        return res.status(200).json({
            status: 'success',
            data: {
                workspaceId,
                photoSortMode,
                photoCount: updatedPhotos.length,
                photos: updatedPhotos.map((photo) => createWorkspacePhotoResponse(req, workspaceId, photo)),
            },
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/reorder:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao reordenar fotos do workspace' });
    }
});

router.post('/:id/photos/manual-order', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};

        const rawIds = Array.isArray(data.photoIds) ? data.photoIds : null;
        if (!rawIds) {
            return res.status(400).json({ status: 'error', message: 'photoIds deve ser um array.' });
        }
        const photoIds = rawIds.map((id) => normalizeText(id)).filter(Boolean);
        if (photoIds.length === 0) {
            return res.status(400).json({ status: 'error', message: 'photoIds vazio.' });
        }

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const existing = await reportPhotoRepository.listByWorkspace(workspaceId);
        const existingIds = new Set(existing.map((p) => normalizeText(p.id)));
        const seen = new Set();
        for (const id of photoIds) {
            if (!existingIds.has(id)) {
                return res.status(400).json({ status: 'error', message: `Foto ${id} nao pertence ao workspace.` });
            }
            if (seen.has(id)) {
                return res.status(400).json({ status: 'error', message: `Foto ${id} duplicada em photoIds.` });
            }
            seen.add(id);
        }

        // Fotos ausentes em photoIds (ex.: filtro de torre no cliente) mantem posicao relativa no final.
        const missing = existing
            .map((p) => normalizeText(p.id))
            .filter((id) => !seen.has(id));
        const fullOrder = [...photoIds, ...missing];
        const updates = fullOrder.map((id, index) => ({ id, sortOrder: index + 1 }));

        await reportPhotoRepository.batchUpdateSortOrder(updates);

        await reportWorkspaceRepository.save({
            ...workspace,
            photoSortMode: 'sort_order_asc',
            updatedAt: new Date().toISOString(),
            updatedBy: meta.updatedBy || req.user?.email || 'API',
        }, { merge: true });

        const updatedPhotos = await reportPhotoRepository.listByWorkspace(workspaceId);

        return res.status(200).json({
            status: 'success',
            data: {
                workspaceId,
                photoSortMode: 'sort_order_asc',
                photoCount: updatedPhotos.length,
                photos: updatedPhotos.map((photo) => createWorkspacePhotoResponse(req, workspaceId, photo)),
            },
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/photos/manual-order:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao aplicar ordem manual das fotos' });
    }
});

router.post('/:id/kmz/process', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const mediaAssetId = normalizeText(data.mediaAssetId);

        if (!mediaAssetId) {
            return res.status(400).json({ status: 'error', message: 'mediaAssetId obrigatorio.' });
        }

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const mediaAsset = await mediaAssetRepository.getById(mediaAssetId);
        if (!mediaAsset) {
            return res.status(404).json({ status: 'error', message: 'Media asset nao encontrado' });
        }

        const updatedBy = meta.updatedBy || req.user?.email || 'API';

        const result = await processKmzImport({
            workspaceId,
            projectId: normalizeText(workspace.projectId).toUpperCase(),
            mediaAsset,
            updatedBy,
            mediaAssetRepository,
            reportPhotoRepository,
            reportWorkspaceRepository,
        });

        const workspaceImportId = `WIM-${crypto.randomUUID()}`;
        await workspaceImportRepository.save({
            id: workspaceImportId,
            workspaceId,
            sourceType: 'organized_kmz',
            status: 'completed',
            warnings: result.warnings,
            summaryJson: {
                photosCreated: result.photosCreated,
                photosUpdated: result.photosUpdated,
                photosSkipped: result.photosSkipped,
                towersInferred: result.towersInferred,
                towersAssigned: result.towersAssigned,
                pendingLinkage: result.pendingLinkage,
                placemarkCount: result.placemarkCount,
                photoIds: result.photoIds,
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedBy,
        }, { merge: true });

        return res.status(200).json({
            status: 'success',
            data: createResourceHateoasResponse(
                req,
                {
                    workspaceId,
                    summary: {
                        photosCreated: result.photosCreated,
                        photosUpdated: result.photosUpdated,
                        photosSkipped: result.photosSkipped,
                        towersInferred: result.towersInferred,
                        towersAssigned: result.towersAssigned,
                        pendingLinkage: result.pendingLinkage,
                        placemarkCount: result.placemarkCount,
                        warnings: result.warnings,
                    },
                },
                `report-workspaces/${workspaceId}`,
                {
                    collectionPath: 'report-workspaces',
                    allowUpdate: false,
                    allowDelete: false,
                    extraLinks: {
                        photos: { href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/photos`, method: 'GET' },
                    },
                },
            ),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/kmz/process:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao processar KMZ do workspace' });
    }
});

router.post('/:id/kmz', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const token = `kmz-${crypto.randomUUID()}`;
        const jobId = `JOB-${crypto.randomUUID()}`;
        const now = new Date();
        const updatedBy = meta.updatedBy || req.user?.email || 'API';
        const payload = {
            id: `WKMZ-${crypto.randomUUID()}`,
            token,
            workspaceId,
            projectId: normalizeText(workspace.projectId).toUpperCase(),
            statusExecucao: 'queued',
            lastJobId: jobId,
            outputKmzMediaId: '',
            lastError: '',
            createdAt: now.toISOString(),
            expiresAt: new Date(now.getTime() + (15 * 60 * 1000)).toISOString(),
            updatedAt: now.toISOString(),
            updatedBy,
        };

        await reportJobRepository.save({
            id: jobId,
            kind: 'workspace_kmz',
            workspaceId,
            projectId: normalizeText(workspace.projectId).toUpperCase(),
            workspaceKmzToken: token,
            statusExecucao: 'queued',
            updatedAt: now.toISOString(),
            updatedBy,
        }, { merge: true });
        const savedRequest = await workspaceKmzRequestRepository.save(token, payload, { merge: true });

        triggerWorkerRun();

        return res.status(202).json({
            status: 'success',
            data: createResourceHateoasResponse(
                req,
                savedRequest || payload,
                `report-workspaces/${workspaceId}/kmz/${token}`,
                {
                    allowUpdate: false,
                    allowDelete: false,
                    collectionPath: `report-workspaces/${workspaceId}`,
                    extraLinks: buildWorkspaceKmzLinks(req, workspaceId, savedRequest || payload),
                },
            ),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/kmz:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao solicitar KMZ do workspace' });
    }
});

router.get('/:id/kmz/:token', verifyToken, requireActiveUser, requireWorkspaceRead, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const token = normalizeText(req.params.token);
        const requestEntry = await workspaceKmzRequestRepository.getByWorkspaceAndToken(workspaceId, token);
        if (!requestEntry) {
            return res.status(404).json({ status: 'error', message: 'Solicitacao de KMZ nao encontrada' });
        }

        return res.status(200).json({
            status: 'success',
            data: createResourceHateoasResponse(
                req,
                requestEntry,
                `report-workspaces/${workspaceId}/kmz/${token}`,
                {
                    allowUpdate: false,
                    allowDelete: false,
                    collectionPath: `report-workspaces/${workspaceId}`,
                    extraLinks: buildWorkspaceKmzLinks(req, workspaceId, requestEntry),
                },
            ),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error GET /:id/kmz/:token:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao consultar KMZ do workspace' });
    }
});

// ===== Membros do workspace ==============================================
// Ver, adicionar e remover usuarios com acesso ao workspace. Regras:
//   - Leitura (GET): qualquer usuario com acesso de leitura ao workspace.
//   - Escrita (POST/DELETE): owner/editor do workspace ou superuser global.
//     requireWorkspaceWrite ja cobre esses dois casos.
//   - Nao e possivel remover o ultimo owner do workspace.

const VALID_MEMBER_ROLES = new Set(['owner', 'editor', 'viewer']);

router.get('/:id/members', verifyToken, requireActiveUser, requireWorkspaceRead, asyncHandler(async (req, res) => {
    const workspaceId = normalizeText(req.params.id);
    const members = await workspaceMemberRepository.listByWorkspace(workspaceId);

    // O middleware ja garantiu que o requester tem acesso de leitura. Se
    // ele tem acesso de escrita (owner/editor local ou superuser global),
    // o allowDelete nos links individuais fica true — o cliente pode
    // chamar o DELETE; caso contrario, omitimos o link de delete.
    const canWrite = (req.workspaceAccess?.role === 'owner' || req.workspaceAccess?.role === 'editor');

    return res.status(200).json({
        status: 'success',
        data: members.map((member) =>
            createMemberHateoasResponse(req, workspaceId, member, { allowDelete: canWrite }),
        ),
        _links: {
            self: {
                href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/members`,
                method: 'GET',
            },
            workspace: {
                href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}`,
                method: 'GET',
            },
            ...(canWrite ? {
                add: {
                    href: `${resolveApiBaseUrl(req)}/report-workspaces/${workspaceId}/members`,
                    method: 'POST',
                },
            } : {}),
        },
    });
}));

router.post('/:id/members', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const data = body.data && typeof body.data === 'object' ? body.data : body;
        const userId = normalizeText(data.userId);
        const role = normalizeText(data.role).toLowerCase();

        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'userId obrigatorio.' });
        }
        if (!VALID_MEMBER_ROLES.has(role)) {
            return res.status(400).json({
                status: 'error',
                message: `role invalida. Use: ${[...VALID_MEMBER_ROLES].join(', ')}.`,
            });
        }

        const targetUser = await userRepository.getById(userId);
        if (!targetUser) {
            return res.status(404).json({ status: 'error', message: 'Usuario nao encontrado.' });
        }

        const workspace = await reportWorkspaceRepository.getById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ status: 'error', message: 'Workspace nao encontrado' });
        }

        const member = await workspaceMemberRepository.addMember(
            workspaceId,
            userId,
            role,
            req.user?.email || 'API',
        );

        return res.status(201).json({
            status: 'success',
            data: createMemberHateoasResponse(req, workspaceId, member),
        });
    } catch (error) {
        console.error('[report-workspaces API] Error POST /:id/members:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao adicionar membro do workspace' });
    }
});

router.delete('/:id/members/:userId', verifyToken, requireEditor, requireWorkspaceWrite, async (req, res) => {
    try {
        const workspaceId = normalizeText(req.params.id);
        const userId = normalizeText(req.params.userId);

        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'userId obrigatorio.' });
        }

        const outcome = await workspaceMemberRepository.removeMemberGuardingLastOwner(workspaceId, userId);
        if (outcome.notFound) {
            return res.status(404).json({ status: 'error', message: 'Membro nao encontrado neste workspace.' });
        }
        if (outcome.lastOwner) {
            return res.status(400).json({
                status: 'error',
                message: 'Nao e possivel remover o ultimo owner do workspace. Promova outro usuario antes.',
            });
        }

        return res.status(204).send();
    } catch (error) {
        console.error('[report-workspaces API] Error DELETE /:id/members/:userId:', error);
        return res.status(500).json({ status: 'error', message: 'Erro ao remover membro do workspace' });
    }
});

module.exports = router;
