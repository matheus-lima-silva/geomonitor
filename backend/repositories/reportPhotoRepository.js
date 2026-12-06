const {
    postgresStore,
    normalizeText,
    normalizeKey,
    buildMetadata,
} = require('./common');
const {
    computeGeoDistance,
    DEFAULT_FAIXA_BUFFER_M,
    DEFAULT_TOWER_RADIUS_M,
    NEIGHBOR_TOWER_FACTOR,
} = require('../utils/geoDistance');
const reportDefaultsRepository = require('./reportDefaultsRepository');

// Number(null) e Number('') valem 0: sem esta guarda, foto sem GPS ia para o banco
// como 0,0 e distancia ausente virava 0 m ("na torre").
function toFiniteOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

// 0,0 e o "sem GPS" de drone, figura e celular sem fix: grava como ausente.
function normalizeGps(lat, lon) {
    const latitude = toFiniteOrNull(lat);
    const longitude = toFiniteOrNull(lon);
    if (latitude === null || longitude === null) return { latitude: null, longitude: null };
    if (latitude === 0 && longitude === 0) return { latitude: null, longitude: null };
    return { latitude, longitude };
}

function hydratePhotoRow(row) {
    return buildMetadata(row.payload, row);
}

function normalizeBooleanQuery(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'boolean') return value;
    const normalized = normalizeText(value).toLowerCase();
    if (!normalized) return null;
    if (['1', 'true', 'yes', 'sim'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'nao'].includes(normalized)) return false;
    return null;
}

function parseDateBoundary(value, boundary = 'start') {
    const normalized = normalizeText(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null;
    const suffix = boundary === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    const parsed = new Date(`${normalized}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getPhotoFilterDate(photo = {}) {
    const rawValue = photo.captureAt || photo.createdAt || photo.updatedAt;
    if (!rawValue) return null;
    const parsed = new Date(rawValue);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function listByWorkspace(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE workspace_id = $1 AND deleted_at IS NULL AND archived_at IS NULL
            ORDER BY sort_order ASC, updated_at DESC, id ASC
        `,
        [normalizedWorkspaceId],
    );

    return result.rows.map((row) => hydratePhotoRow({
        ...row,
        payload: {
            ...(row.payload || {}),
            workspaceId: row.workspace_id,
            projectId: row.project_id,
            mediaAssetId: row.media_asset_id,
            towerId: row.tower_id,
            towerSource: row.tower_source,
            includeInReport: row.include_in_report,
            caption: row.caption,
            captureAt: row.capture_at instanceof Date ? row.capture_at.toISOString() : row.capture_at,
            gpsLat: row.gps_lat,
            gpsLon: row.gps_lon,
            insideRightOfWay: row.inside_right_of_way,
            insideTowerRadius: row.inside_tower_radius,
            distanceToAxisM: row.distance_to_axis_m,
            distanceToTowerM: row.distance_to_tower_m,
            curationStatus: row.curation_status,
            manualOverride: row.manual_override,
            sortOrder: row.sort_order,
            importSource: row.import_source,
        },
    }));
}

async function getById(id) {
    const normalizedId = normalizeText(id);
    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE id = $1
            LIMIT 1
        `,
        [normalizedId],
    );

    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    return hydratePhotoRow({
        ...row,
        payload: {
            ...(row.payload || {}),
            workspaceId: row.workspace_id,
            projectId: row.project_id,
            mediaAssetId: row.media_asset_id,
            towerId: row.tower_id,
            towerSource: row.tower_source,
            includeInReport: row.include_in_report,
            caption: row.caption,
            captureAt: row.capture_at instanceof Date ? row.capture_at.toISOString() : row.capture_at,
            gpsLat: row.gps_lat,
            gpsLon: row.gps_lon,
            insideRightOfWay: row.inside_right_of_way,
            insideTowerRadius: row.inside_tower_radius,
            distanceToAxisM: row.distance_to_axis_m,
            distanceToTowerM: row.distance_to_tower_m,
            curationStatus: row.curation_status,
            manualOverride: row.manual_override,
            sortOrder: row.sort_order,
            importSource: row.import_source,
        },
    });
}

async function listByProject(projectId, filters = {}) {
    const normalizedProjectId = normalizeKey(projectId);
    const workspaceId = normalizeText(filters.workspaceId);
    const towerId = normalizeText(filters.towerId);
    const importSource = normalizeText(filters.importSource);
    const captionQuery = normalizeText(filters.captionQuery).toLowerCase();
    const dateFrom = parseDateBoundary(filters.dateFrom, 'start');
    const dateTo = parseDateBoundary(filters.dateTo, 'end');
    const ids = String(filters.ids || '').split(',').map((value) => normalizeText(value)).filter(Boolean);

    const clauses = ['project_id = $1', 'deleted_at IS NULL'];
    const params = [normalizedProjectId];
    let index = 2;

    if (workspaceId) {
        clauses.push(`workspace_id = $${index++}`);
        params.push(workspaceId);
    }
    if (towerId) {
        clauses.push(`tower_id = $${index++}`);
        params.push(towerId);
    }
    if (importSource) {
        clauses.push(`LOWER(import_source) = LOWER($${index++})`);
        params.push(importSource);
    }
    const includedOnly = normalizeBooleanQuery(filters.includedOnly);
    if (includedOnly !== null) {
        clauses.push(`include_in_report = $${index++}`);
        params.push(includedOnly);
    }
    const captionMissing = normalizeBooleanQuery(filters.captionMissing);
    if (captionMissing === true) {
        clauses.push(`COALESCE(TRIM(caption), '') = ''`);
    } else if (captionMissing === false) {
        clauses.push(`COALESCE(TRIM(caption), '') <> ''`);
    }
    if (captionQuery) {
        clauses.push(`LOWER(COALESCE(caption, '')) LIKE $${index++}`);
        params.push(`%${captionQuery}%`);
    }
    if (dateFrom) {
        clauses.push(`COALESCE(capture_at, created_at, updated_at) >= $${index++}`);
        params.push(dateFrom.toISOString());
    }
    if (dateTo) {
        clauses.push(`COALESCE(capture_at, created_at, updated_at) <= $${index++}`);
        params.push(dateTo.toISOString());
    }
    if (ids.length > 0) {
        clauses.push(`id = ANY($${index++})`);
        params.push(ids);
    }

    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE ${clauses.join(' AND ')}
            ORDER BY sort_order ASC, updated_at DESC, id ASC
        `,
        params,
    );

    return result.rows.map((row) => hydratePhotoRow({
        ...row,
        payload: {
            ...(row.payload || {}),
            workspaceId: row.workspace_id,
            projectId: row.project_id,
            mediaAssetId: row.media_asset_id,
            towerId: row.tower_id,
            towerSource: row.tower_source,
            includeInReport: row.include_in_report,
            caption: row.caption,
            captureAt: row.capture_at instanceof Date ? row.capture_at.toISOString() : row.capture_at,
            gpsLat: row.gps_lat,
            gpsLon: row.gps_lon,
            insideRightOfWay: row.inside_right_of_way,
            insideTowerRadius: row.inside_tower_radius,
            distanceToAxisM: row.distance_to_axis_m,
            distanceToTowerM: row.distance_to_tower_m,
            curationStatus: row.curation_status,
            manualOverride: row.manual_override,
            sortOrder: row.sort_order,
            importSource: row.import_source,
        },
    }));
}

async function save(payload, options = {}) {
    const normalizedId = normalizeText(payload?.id);
    const current = options.merge ? await getById(normalizedId) : null;
    const nextPayload = {
        ...(current || {}),
        ...(payload || {}),
        id: normalizedId,
        workspaceId: normalizeText(payload?.workspaceId || current?.workspaceId),
        projectId: normalizeKey(payload?.projectId || current?.projectId),
    };

    // Fase 6.3: auto-popula distancias/flags geograficos via PostGIS. Pula quando a
    // curadoria foi feita manualmente (manual_override). Sem geometria/coords,
    // computeGeoDistance retorna null e os campos ficam como vieram.
    const gps = normalizeGps(nextPayload.gpsLat, nextPayload.gpsLon);
    if (!nextPayload.manualOverride
        && nextPayload.projectId
        && gps.latitude !== null) {
        try {
            const defaults = await reportDefaultsRepository.getByProjectId(nextPayload.projectId);
            const geo = await computeGeoDistance({
                projectId: nextPayload.projectId,
                lat: gps.latitude,
                lon: gps.longitude,
                faixaBufferM: defaults?.faixaBufferMetersSide,
                towerRadiusM: defaults?.baseTowerRadiusMeters,
            });
            if (geo) {
                nextPayload.distanceToAxisM = geo.distanceToAxisM;
                nextPayload.distanceToTowerM = geo.distanceToTowerM;
                nextPayload.insideRightOfWay = geo.insideRightOfWay;
                nextPayload.insideTowerRadius = geo.insideTowerRadius;
            }
        } catch (geoError) {
            console.error('[report-photos] falha ao calcular distancias geograficas:', geoError);
        }
    }

    await postgresStore.query(
        `
            INSERT INTO report_photos (
                id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                include_in_report, caption, capture_at, gps_lat, gps_lon,
                inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                distance_to_tower_m, curation_status, manual_override,
                sort_order, import_source, payload, created_at, updated_at, updated_by
            )
            VALUES (
                $1, $2, $3, $4, $5, $6,
                $7, $8, $9, $10, $11,
                $12, $13, $14, $15, $16, $17,
                $18, $19, $20::jsonb, NOW(), NOW(), $21
            )
            ON CONFLICT (id)
            DO UPDATE SET
                workspace_id = EXCLUDED.workspace_id,
                project_id = EXCLUDED.project_id,
                media_asset_id = EXCLUDED.media_asset_id,
                tower_id = EXCLUDED.tower_id,
                tower_source = EXCLUDED.tower_source,
                include_in_report = EXCLUDED.include_in_report,
                caption = EXCLUDED.caption,
                capture_at = EXCLUDED.capture_at,
                gps_lat = EXCLUDED.gps_lat,
                gps_lon = EXCLUDED.gps_lon,
                inside_right_of_way = EXCLUDED.inside_right_of_way,
                inside_tower_radius = EXCLUDED.inside_tower_radius,
                distance_to_axis_m = EXCLUDED.distance_to_axis_m,
                distance_to_tower_m = EXCLUDED.distance_to_tower_m,
                curation_status = EXCLUDED.curation_status,
                manual_override = EXCLUDED.manual_override,
                sort_order = EXCLUDED.sort_order,
                import_source = EXCLUDED.import_source,
                payload = EXCLUDED.payload,
                updated_at = NOW(),
                updated_by = EXCLUDED.updated_by
        `,
        [
            normalizedId,
            nextPayload.workspaceId,
            nextPayload.projectId,
            normalizeText(nextPayload.mediaAssetId) || null,
            normalizeText(nextPayload.towerId) || null,
            normalizeText(nextPayload.towerSource) || 'manual',
            Boolean(nextPayload.includeInReport),
            normalizeText(nextPayload.caption) || null,
            nextPayload.captureAt ? new Date(nextPayload.captureAt) : null,
            gps.latitude,
            gps.longitude,
            nextPayload.insideRightOfWay === true,
            nextPayload.insideTowerRadius === true,
            toFiniteOrNull(nextPayload.distanceToAxisM),
            toFiniteOrNull(nextPayload.distanceToTowerM),
            normalizeText(nextPayload.curationStatus) || 'draft',
            nextPayload.manualOverride === true,
            Number.isFinite(Number(nextPayload.sortOrder)) ? Number(nextPayload.sortOrder) : 0,
            normalizeText(nextPayload.importSource) || 'manual',
            JSON.stringify(nextPayload),
            nextPayload.updatedBy || null,
        ],
    );

    return getById(normalizedId);
}

// Distancias e flags de todas as fotos com GPS do projeto, contra a geometria
// materializada atual. So entram as linhas cujo valor gravado difere do calculado.
const RECOMPUTE_DIFF_CTE = `
    WITH calc AS (
        SELECT p.id,
               ST_Distance(p.geom, pg.axis)                       AS axis_m,
               ST_Distance(p.geom, pg.towers)                     AS tower_m,
               COALESCE(ST_DWithin(p.geom, pg.axis,   $2), false) AS in_row,
               COALESCE(ST_DWithin(p.geom, pg.towers, $3), false) AS in_radius
        FROM report_photos p
        JOIN project_geometries pg ON pg.project_id = p.project_id
        WHERE p.project_id = $1
          AND p.geom IS NOT NULL
          AND NOT (p.gps_lat = 0 AND p.gps_lon = 0)
          AND p.manual_override = false
    ), diff AS (
        SELECT c.*
        FROM calc c
        JOIN report_photos p ON p.id = c.id
        WHERE p.distance_to_axis_m  IS DISTINCT FROM c.axis_m
           OR p.distance_to_tower_m IS DISTINCT FROM c.tower_m
           OR p.inside_right_of_way IS DISTINCT FROM c.in_row
           OR p.inside_tower_radius IS DISTINCT FROM c.in_radius
    )
`;

/**
 * Recalcula em lote as distancias (eixo e torre) e os flags de faixa/raio das
 * fotos de um empreendimento. Chamado quando o tracado muda (projectRepository.save)
 * e pelo script scripts/recomputePhotoDistances.js. Respeita `manual_override` e
 * pula foto sem GPS. NAO toca `updated_at`: e uma projecao derivada, e a listagem
 * do workspace desempata a ordem por `updated_at`.
 *
 * Devolve `{ updated }` (ou quantas mudariam, com `dryRun`).
 */
async function recomputeDistancesByProject(projectId, { faixaBufferM, towerRadiusM, dryRun = false } = {}) {
    const normalizedId = normalizeKey(projectId);
    if (!normalizedId) return { updated: 0 };
    const params = [
        normalizedId,
        toFiniteOrNull(faixaBufferM) ?? DEFAULT_FAIXA_BUFFER_M,
        toFiniteOrNull(towerRadiusM) ?? DEFAULT_TOWER_RADIUS_M,
    ];
    if (dryRun) {
        const result = await postgresStore.query(`${RECOMPUTE_DIFF_CTE} SELECT COUNT(*)::int AS total FROM diff`, params);
        return { updated: Number(result.rows[0]?.total) || 0 };
    }
    const result = await postgresStore.query(
        `
            ${RECOMPUTE_DIFF_CTE}
            UPDATE report_photos rp SET
                distance_to_axis_m  = d.axis_m,
                distance_to_tower_m = d.tower_m,
                inside_right_of_way = d.in_row,
                inside_tower_radius = d.in_radius,
                payload = COALESCE(rp.payload, '{}'::jsonb) || jsonb_build_object(
                    'distanceToAxisM', d.axis_m,
                    'distanceToTowerM', d.tower_m,
                    'insideRightOfWay', d.in_row,
                    'insideTowerRadius', d.in_radius
                )
            FROM diff d
            WHERE rp.id = d.id
        `,
        params,
    );
    return { updated: Number(result.rowCount) || 0 };
}

/**
 * Fotos ativas do workspace que estao dentro do raio de torre de OUTRO
 * empreendimento e pelo menos `factor` vezes mais perto dela do que das torres do
 * proprio (circuito paralelo em torres distintas, linha vizinha). Calculado na
 * leitura contra `project_geometries`, entao acompanha qualquer mudanca de tracado.
 */
async function listCloserToOtherProject(workspaceId, { radiusM, factor } = {}) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    if (!normalizedWorkspaceId) return [];
    const result = await postgresStore.query(
        `
            WITH photos AS MATERIALIZED (
                SELECT id, tower_id, project_id, geom, gps_lat, gps_lon, sort_order
                FROM report_photos
                WHERE workspace_id = $1
                  AND deleted_at IS NULL
                  AND archived_at IS NULL
                  AND geom IS NOT NULL
            ), extent AS (
                SELECT ST_Collect(geom::geometry)::geography AS g FROM photos
            ), candidates AS MATERIALIZED (
                -- Empreendimentos com alguma torre perto de alguma foto, resolvidos
                -- uma vez: evita abrir a geometria de todas as linhas para cada foto.
                SELECT pg.project_id, pg.towers
                FROM project_geometries pg
                CROSS JOIN extent
                WHERE pg.towers IS NOT NULL
                  AND extent.g IS NOT NULL
                  AND ST_DWithin(pg.towers, extent.g, $2)
            )
            SELECT rp.id, rp.tower_id, rp.project_id,
                   ST_Distance(rp.geom, own.towers) AS own_distance_m,
                   n.project_id                     AS other_project_id,
                   n.dist                           AS other_distance_m,
                   op.payload->>'nome'              AS other_project_name,
                   t.numero                         AS other_tower_number
            FROM photos rp
            LEFT JOIN project_geometries own ON own.project_id = rp.project_id
            CROSS JOIN LATERAL (
                SELECT c.project_id, ST_Distance(rp.geom, c.towers) AS dist
                FROM candidates c
                WHERE c.project_id <> rp.project_id
                  AND ST_DWithin(rp.geom, c.towers, $2)
                ORDER BY dist ASC, c.project_id ASC
                LIMIT 1
            ) n
            JOIN projects op ON op.id = n.project_id
            LEFT JOIN LATERAL (
                SELECT e->>'numero' AS numero
                FROM jsonb_array_elements(op.payload->'torresCoordenadas') AS e
                WHERE (e->>'longitude') ~ '^-?[0-9]+(\.[0-9]+)?$'
                  AND (e->>'latitude')  ~ '^-?[0-9]+(\.[0-9]+)?$'
                  -- Janela de ~1 km em graus antes da distancia geodesica: a torre
                  -- procurada esta a metros da foto, e a linha tem centenas de torres.
                  AND ABS((e->>'latitude')::float8  - rp.gps_lat) < 0.01
                  AND ABS((e->>'longitude')::float8 - rp.gps_lon) < 0.01
                ORDER BY ST_Distance(
                    rp.geom,
                    ST_SetSRID(ST_MakePoint((e->>'longitude')::float8, (e->>'latitude')::float8), 4326)::geography
                ) ASC
                LIMIT 1
            ) t ON true
            WHERE own.towers IS NULL OR n.dist * $3 <= ST_Distance(rp.geom, own.towers)
            ORDER BY rp.sort_order ASC, rp.id ASC
        `,
        [
            normalizedWorkspaceId,
            toFiniteOrNull(radiusM) ?? DEFAULT_TOWER_RADIUS_M,
            toFiniteOrNull(factor) ?? NEIGHBOR_TOWER_FACTOR,
        ],
    );
    return result.rows.map((row) => ({
        photoId: row.id,
        towerId: row.tower_id || '',
        projectId: row.project_id,
        ownDistanceM: row.own_distance_m === null ? null : Number(row.own_distance_m),
        other: {
            projectId: row.other_project_id,
            nome: row.other_project_name || '',
            towerNumber: row.other_tower_number || '',
            distanceM: Number(row.other_distance_m),
        },
    }));
}

async function countByProject(projectId) {
    const normalizedProjectId = normalizeKey(projectId);
    const result = await postgresStore.query(
        'SELECT COUNT(*)::int AS count FROM report_photos WHERE project_id = $1 AND deleted_at IS NULL',
        [normalizedProjectId],
    );
    return result.rows[0]?.count || 0;
}

async function batchUpdateSortOrder(updates = []) {
    const valid = updates.filter((u) => normalizeText(u.id) && Number.isFinite(Number(u.sortOrder)));
    if (valid.length === 0) return 0;

    const values = valid.map((u, i) => `($${i * 2 + 1}::text, $${i * 2 + 2}::integer)`).join(', ');
    const params = valid.flatMap((u) => [normalizeText(u.id), Number(u.sortOrder)]);

    const result = await postgresStore.query(
        `
            UPDATE report_photos AS rp
            SET sort_order = v.new_order, updated_at = NOW()
            FROM (VALUES ${values}) AS v(id, new_order)
            WHERE rp.id = v.id
        `,
        params,
    );
    return result.rowCount || 0;
}

function hydratePhotoRowFromPg(row) {
    return hydratePhotoRow({
        ...row,
        payload: {
            ...(row.payload || {}),
            workspaceId: row.workspace_id,
            projectId: row.project_id,
            mediaAssetId: row.media_asset_id,
            towerId: row.tower_id,
            towerSource: row.tower_source,
            includeInReport: row.include_in_report,
            caption: row.caption,
            captureAt: row.capture_at instanceof Date ? row.capture_at.toISOString() : row.capture_at,
            gpsLat: row.gps_lat,
            gpsLon: row.gps_lon,
            insideRightOfWay: row.inside_right_of_way,
            insideTowerRadius: row.inside_tower_radius,
            distanceToAxisM: row.distance_to_axis_m,
            distanceToTowerM: row.distance_to_tower_m,
            curationStatus: row.curation_status,
            manualOverride: row.manual_override,
            sortOrder: row.sort_order,
            importSource: row.import_source,
            deletedAt: row.deleted_at instanceof Date ? row.deleted_at.toISOString() : (row.deleted_at || null),
            archivedAt: row.archived_at instanceof Date ? row.archived_at.toISOString() : (row.archived_at || null),
        },
    });
}

async function listTrashedByWorkspace(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, deleted_at, archived_at, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE workspace_id = $1 AND deleted_at IS NOT NULL AND archived_at IS NULL
            ORDER BY deleted_at DESC, id ASC
        `,
        [normalizedWorkspaceId],
    );

    return result.rows.map(hydratePhotoRowFromPg);
}

async function listArchivedByProject(projectId) {
    const normalizedProjectId = normalizeText(projectId);
    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, deleted_at, archived_at, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE project_id = $1 AND archived_at IS NOT NULL
            ORDER BY archived_at DESC, id ASC
        `,
        [normalizedProjectId],
    );
    return result.rows.map(hydratePhotoRowFromPg);
}

// Move a foto para a lixeira. Guarda `archived_at IS NULL`: nunca envia para a
// lixeira uma foto ARQUIVADA, o que deixaria deleted_at e archived_at ambos
// non-null (estado incoerente que nenhuma transicao valida produz). Como cada
// UPDATE single-statement e atomico por linha, a guarda serializa com
// archive/unarchiveToTrash concorrentes sem precisar de transacao explicita.
async function softDelete(photoId) {
    const normalizedId = normalizeText(photoId);
    await postgresStore.query(
        'UPDATE report_photos SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND archived_at IS NULL',
        [normalizedId],
    );
    return getById(normalizedId);
}

// Restaura da lixeira. Guarda `deleted_at IS NOT NULL`: so age sobre o que esta
// de fato na lixeira, nao toca fotos ativas nem arquivadas (state-aware).
async function restore(photoId) {
    const normalizedId = normalizeText(photoId);
    await postgresStore.query(
        'UPDATE report_photos SET deleted_at = NULL, updated_at = NOW() WHERE id = $1 AND deleted_at IS NOT NULL',
        [normalizedId],
    );
    return getById(normalizedId);
}

// Arquiva uma foto da lixeira. Apenas fotos ja em lixeira podem ser
// arquivadas. Retorna null se a foto nao estiver em estado lixeira.
async function archive(photoId) {
    const normalizedId = normalizeText(photoId);
    const result = await postgresStore.query(
        `
            UPDATE report_photos
            SET archived_at = NOW(), deleted_at = NULL, updated_at = NOW()
            WHERE id = $1 AND deleted_at IS NOT NULL AND archived_at IS NULL
            RETURNING id
        `,
        [normalizedId],
    );
    if (result.rowCount === 0) return null;
    return getById(normalizedId);
}

// Devolve foto arquivada para a lixeira. Bloqueia se a foto nao estiver
// arquivada.
async function unarchiveToTrash(photoId) {
    const normalizedId = normalizeText(photoId);
    const result = await postgresStore.query(
        `
            UPDATE report_photos
            SET archived_at = NULL, deleted_at = NOW(), updated_at = NOW()
            WHERE id = $1 AND archived_at IS NOT NULL
            RETURNING id
        `,
        [normalizedId],
    );
    if (result.rowCount === 0) return null;
    return getById(normalizedId);
}

// Arquiva em lote fotos da lixeira mais antigas que N dias. Retorna a
// quantidade efetivamente movida.
async function archiveOlderThanDays(workspaceId, days) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const daysNum = Number.isInteger(Number(days)) ? Number(days) : 30;
    const result = await postgresStore.query(
        `
            UPDATE report_photos
            SET archived_at = NOW(), deleted_at = NULL, updated_at = NOW()
            WHERE workspace_id = $1
              AND deleted_at IS NOT NULL
              AND archived_at IS NULL
              AND deleted_at < NOW() - ($2 || ' days')::interval
            RETURNING id
        `,
        [normalizedWorkspaceId, String(daysNum)],
    );
    return { count: result.rowCount || 0 };
}

// Arquiva TODAS as fotos da lixeira do workspace agora, sem filtro de idade.
// Usado pelo botao "Arquivar todas" no TrashExpandedModal — acao reversivel
// via unarchive-to-trash. Fotos ativas (nao deletadas) e ja arquivadas sao
// ignoradas pelo WHERE.
async function archiveAllTrashed(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            UPDATE report_photos
            SET archived_at = NOW(), deleted_at = NULL, updated_at = NOW()
            WHERE workspace_id = $1
              AND deleted_at IS NOT NULL
              AND archived_at IS NULL
            RETURNING id
        `,
        [normalizedWorkspaceId],
    );
    return { count: result.rowCount || 0 };
}

async function removeAllTrashed(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            DELETE FROM report_photos
            WHERE workspace_id = $1 AND deleted_at IS NOT NULL AND archived_at IS NULL
            RETURNING id, media_asset_id, payload
        `,
        [normalizedWorkspaceId],
    );
    return result.rows.map((row) => ({
        id: row.id,
        mediaAssetId: row.media_asset_id || (row.payload && row.payload.mediaAssetId) || null,
    }));
}

async function remove(id) {
    const normalizedId = normalizeText(id);
    await postgresStore.query('DELETE FROM report_photos WHERE id = $1', [normalizedId]);
}

// Remove TODAS as fotos de um workspace (ativas/lixeira/arquivadas) e devolve os
// media_asset_id para que a rota limpe o storage S3 antes de apagar o workspace.
// Necessario porque a FK report_photos.workspace_id e ON DELETE CASCADE: sem este
// cleanup explicito, deletar o workspace removeria as linhas mas deixaria orfaos
// no bucket.
async function removeAllByWorkspace(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            DELETE FROM report_photos
            WHERE workspace_id = $1
            RETURNING id, media_asset_id, payload
        `,
        [normalizedWorkspaceId],
    );
    return result.rows.map((row) => ({
        id: row.id,
        mediaAssetId: row.media_asset_id || (row.payload && row.payload.mediaAssetId) || null,
    }));
}

// Fotos do workspace (ativas ou na lixeira, nao arquivadas) com historico de
// corte de rodape no payload. Usado pela retencao dos backups `.orig-<ts>`.
async function listWithCropHistoryByWorkspace(workspaceId) {
    const normalizedWorkspaceId = normalizeText(workspaceId);
    const result = await postgresStore.query(
        `
            SELECT id, workspace_id, project_id, media_asset_id, tower_id, tower_source,
                   include_in_report, caption, capture_at, gps_lat, gps_lon,
                   inside_right_of_way, inside_tower_radius, distance_to_axis_m,
                   distance_to_tower_m, curation_status, manual_override,
                   sort_order, import_source, payload, created_at, updated_at, updated_by
            FROM report_photos
            WHERE workspace_id = $1
              AND archived_at IS NULL
              AND jsonb_typeof(payload->'cropHistory') = 'array'
              AND jsonb_array_length(payload->'cropHistory') > 0
            ORDER BY updated_at DESC, id ASC
        `,
        [normalizedWorkspaceId],
    );
    return result.rows.map((row) => hydratePhotoRow({
        ...row,
        payload: {
            ...(row.payload || {}),
            workspaceId: row.workspace_id,
            projectId: row.project_id,
            mediaAssetId: row.media_asset_id,
            towerId: row.tower_id,
            towerSource: row.tower_source,
            includeInReport: row.include_in_report,
            caption: row.caption,
            captureAt: row.capture_at instanceof Date ? row.capture_at.toISOString() : row.capture_at,
            gpsLat: row.gps_lat,
            gpsLon: row.gps_lon,
            curationStatus: row.curation_status,
            manualOverride: row.manual_override,
            sortOrder: row.sort_order,
            importSource: row.import_source,
        },
    }));
}

module.exports = {
    listByWorkspace,
    listWithCropHistoryByWorkspace,
    listTrashedByWorkspace,
    listArchivedByProject,
    getById,
    listByProject,
    save,
    softDelete,
    restore,
    archive,
    unarchiveToTrash,
    archiveOlderThanDays,
    archiveAllTrashed,
    removeAllTrashed,
    remove,
    removeAllByWorkspace,
    countByProject,
    batchUpdateSortOrder,
    recomputeDistancesByProject,
    listCloserToOtherProject,
};
