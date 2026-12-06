const { postgresStore, normalizeText } = require('./common');
const { pointInPolygonSql } = require('../utils/pointInPolygonSql');

// Consultas somente leitura usadas pelas ferramentas do MCP (docs/plans/mcp-geomonitor.md).
// Tudo parametrizado: as ferramentas nunca montam SQL a partir do que o cliente manda.

const POINT_SQL = 'ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography';

/** Resumo de um empreendimento: dados do cadastro e contagens do meio fisico. */
async function getProjectSummary(projectId) {
    const id = normalizeText(projectId).toUpperCase();
    const result = await postgresStore.query(
        `
            SELECT p.id, p.payload->>'nome' AS nome, p.payload->>'tensao' AS tensao,
                   p.payload->>'extensao' AS extensao, p.payload->>'torres' AS torres_declaradas,
                   jsonb_array_length(COALESCE(p.payload->'torresCoordenadas', '[]'::jsonb)) AS torres,
                   (SELECT count(*) FROM tower_environment te WHERE te.project_id = p.id) AS meio_fisico,
                   (SELECT count(*) FROM tower_environment te WHERE te.project_id = p.id AND jsonb_typeof(te.payload->'rusle') = 'object') AS com_rusle,
                   (SELECT count(*) FROM tower_environment te WHERE te.project_id = p.id AND te.payload ? 'mapbiomas') AS com_mapbiomas,
                   (SELECT count(*) FROM tower_environment te WHERE te.project_id = p.id AND te.payload ? 'drenagem') AS com_drenagem,
                   (SELECT jsonb_object_agg(classe, n) FROM (
                        SELECT te.payload->'rusle'->>'classe' AS classe, count(*) AS n FROM tower_environment te
                        WHERE te.project_id = p.id AND te.payload->'rusle'->>'classe' IS NOT NULL GROUP BY 1) c) AS classes_rusle,
                   (SELECT jsonb_object_agg(classe, n) FROM (
                        SELECT te.payload->'drenagem'->'solapamento'->>'classe' AS classe, count(*) AS n FROM tower_environment te
                        WHERE te.project_id = p.id AND te.payload->'drenagem'->'solapamento'->>'classe' IS NOT NULL GROUP BY 1) c) AS classes_solapamento,
                   (SELECT count(*) FROM inspections i WHERE i.payload->>'projetoId' = p.id) AS vistorias,
                   (SELECT count(*) FROM erosions e WHERE e.project_id = p.id) AS erosoes,
                   (SELECT count(*) FROM tower_accesses a WHERE a.project_id = p.id) AS acessos
            FROM projects p WHERE upper(p.id) = $1
        `,
        [id],
    );
    return result.rows[0] || null;
}

/** Torre: coordenada no cadastro, meio fisico e o que a referencia. */
async function getTower(projectId, towerNumber) {
    const id = normalizeText(projectId).toUpperCase();
    const numero = normalizeText(towerNumber);
    const result = await postgresStore.query(
        `
            SELECT p.id AS project_id, t->>'numero' AS numero, (t->>'latitude')::float8 AS latitude, (t->>'longitude')::float8 AS longitude,
                   te.payload AS meio_fisico, te.computed_at,
                   (SELECT count(*) FROM report_photos rp WHERE rp.project_id = p.id AND rp.tower_id = t->>'numero') AS fotos,
                   (SELECT jsonb_agg(jsonb_build_object('id', e.id, 'criticidade', e.criticality_code, 'status', e.status))
                      FROM erosions e WHERE e.project_id = p.id AND e.payload->>'torreRef' = t->>'numero') AS erosoes,
                   (SELECT count(*) FROM inspections i
                      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(i.payload->'detalhesDias', '[]'::jsonb)) d
                      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(d->'torresDetalhadas', '[]'::jsonb)) td
                      WHERE i.payload->>'projetoId' = p.id AND td->>'numero' = t->>'numero') AS vistorias,
                   (SELECT bool_or((td->>'temErosao')::boolean) FROM inspections i
                      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(i.payload->'detalhesDias', '[]'::jsonb)) d
                      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(d->'torresDetalhadas', '[]'::jsonb)) td
                      WHERE i.payload->>'projetoId' = p.id AND td->>'numero' = t->>'numero') AS erosao_em_vistoria
            FROM projects p
            CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.payload->'torresCoordenadas', '[]'::jsonb)) t
            LEFT JOIN tower_environment te ON te.project_id = p.id AND te.tower_number = t->>'numero'
            WHERE upper(p.id) = $1 AND t->>'numero' = $2
            LIMIT 1
        `,
        [id, numero],
    );
    return result.rows[0] || null;
}

/**
 * Ponto qualquer: solo (IBGE), K (Embrapa), drenagem mais proxima (BHO) com o
 * comprimento de drenagem no raio, torre mais proxima e se o ponto esta na area
 * coberta pelas bases recortadas (ladrilhos de osm_road_loads).
 */
async function getPointContext(lat, lon, raioM = 500) {
    const result = await postgresStore.query(
        `
            SELECT
              (SELECT EXISTS (SELECT 1 FROM osm_road_loads l WHERE ST_Intersects(l.bbox, ${POINT_SQL}))) AS coberto,
              (SELECT jsonb_build_object('simbolo', ip.simbolo, 'legenda', ip.legenda, 'ordem', ip.ordem, 'subordem', ip.subordem,
                                         'grandeGrupo', ip.grande_grupo, 'textura', ip.textura, 'relevo', ip.relevo, 'versao', ip.versao)
                 FROM ibge_pedologia ip WHERE ${pointInPolygonSql('ip.geom', '$2', '$1')} LIMIT 1) AS ibge,
              (SELECT jsonb_build_object('k', ee.k_solos, 'classe', ee.classe_erod, 'legenda', ee.legenda)
                 FROM embrapa_erodibilidade ee WHERE ${pointInPolygonSql('ee.geom', '$2', '$1')} LIMIT 1) AS embrapa,
              (SELECT jsonb_build_object('distancia_m', ST_Distance(d.geom, ${POINT_SQL}), 'strahler', d.strahler,
                                         'area_montante_km2', d.area_montante_km2, 'nome', d.nome)
                 FROM ana_drenagem d ORDER BY d.geom <-> ${POINT_SQL} LIMIT 1) AS drenagem,
              (SELECT COALESCE(SUM(ST_Length(ST_Intersection(d.geom, ST_Buffer(${POINT_SQL}, $3)))), 0)
                 FROM ana_drenagem d WHERE ST_DWithin(d.geom, ${POINT_SQL}, $3)) AS comprimento_raio_m,
              (SELECT jsonb_build_object('empreendimento', te.project_id, 'torre', te.tower_number,
                                         'distancia_m', round(ST_Distance(ST_SetSRID(ST_MakePoint(te.longitude, te.latitude), 4326)::geography, ${POINT_SQL})))
                 FROM tower_environment te
                 ORDER BY ST_SetSRID(ST_MakePoint(te.longitude, te.latitude), 4326) <-> ST_SetSRID(ST_MakePoint($2, $1), 4326)
                 LIMIT 1) AS torre_proxima
        `,
        [lat, lon, raioM],
    );
    return result.rows[0];
}

/** Ranking de torres por RUSLE (indice) ou por risco de solapamento (classe e distancia). */
async function listCriticalTowers({ projectId = null, indicador = 'rusle', classe = null, limite = 50 }) {
    const id = projectId ? normalizeText(projectId).toUpperCase() : null;
    if (indicador === 'risco') {
        const risco = await postgresStore.query(
            `
                SELECT tr.project_id, tr.tower_number, te.latitude, te.longitude, tr.classe, tr.probabilidade,
                       tr.percentil_linha, tr.motivos, tr.model_version
                FROM tower_risk tr
                LEFT JOIN tower_environment te ON te.project_id = tr.project_id AND te.tower_number = tr.tower_number
                WHERE ($1::text IS NULL OR upper(tr.project_id) = $1)
                  AND ($2::text IS NULL OR tr.classe = $2)
                ORDER BY tr.probabilidade DESC
                LIMIT $3`,
            [id, classe, limite],
        );
        return risco.rows;
    }
    const porRusle = indicador !== 'solapamento';
    const result = await postgresStore.query(
        porRusle
            ? `
                SELECT te.project_id, te.tower_number, te.latitude, te.longitude,
                       te.payload->'rusle'->>'classe' AS classe, (te.payload->'rusle'->>'perdaSoloIndice')::float8 AS indice,
                       te.payload->'mapbiomas'->>'classePredominante' AS uso, (te.payload->>'declividadeMediaGraus')::float8 AS declividade
                FROM tower_environment te
                WHERE jsonb_typeof(te.payload->'rusle') = 'object'
                  AND ($1::text IS NULL OR upper(te.project_id) = $1)
                  AND ($2::text IS NULL OR te.payload->'rusle'->>'classe' = $2)
                ORDER BY (te.payload->'rusle'->>'perdaSoloIndice')::float8 DESC NULLS LAST
                LIMIT $3`
            : `
                SELECT te.project_id, te.tower_number, te.latitude, te.longitude,
                       te.payload->'drenagem'->'solapamento'->>'classe' AS classe,
                       te.payload->'drenagem'->'solapamento'->>'motivo' AS motivo,
                       (te.payload->'drenagem'->>'distanciaM')::float8 AS distancia_m,
                       (te.payload->'drenagem'->>'strahler')::int AS strahler,
                       te.payload->'drenagem'->>'nome' AS curso
                FROM tower_environment te
                WHERE te.payload->'drenagem'->'solapamento' IS NOT NULL
                  AND ($1::text IS NULL OR upper(te.project_id) = $1)
                  AND ($2::text IS NULL OR te.payload->'drenagem'->'solapamento'->>'classe' = $2)
                ORDER BY CASE te.payload->'drenagem'->'solapamento'->>'classe'
                           WHEN 'muito_alta' THEN 0 WHEN 'alta' THEN 1 WHEN 'moderada' THEN 2 ELSE 3 END,
                         (te.payload->'drenagem'->>'distanciaM')::float8 ASC
                LIMIT $3`,
        [id, classe, limite],
    );
    return result.rows;
}

/** Pendencias de cadastro: empreendimentos incompletos e torres sem meio fisico. */
async function getRegistrationGaps() {
    const result = await postgresStore.query(
        `
            WITH t AS (
                SELECT p.id, x->>'numero' AS numero FROM projects p
                CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.payload->'torresCoordenadas', '[]'::jsonb)) x
            )
            SELECT
              (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'torres', n, 'declaradas', d) ORDER BY p.id), '[]'::jsonb) FROM (
                  SELECT p.id, jsonb_array_length(COALESCE(p.payload->'torresCoordenadas', '[]'::jsonb)) AS n, (p.payload->>'torres')::int AS d
                  FROM projects p WHERE (p.payload->>'torres') ~ '^[0-9]+$') p
                WHERE n < 0.5 * d) AS incompletos,
              (SELECT COALESCE(jsonb_object_agg(id, n), '{}'::jsonb) FROM (
                  SELECT t.id, count(*) AS n FROM t
                  WHERE NOT EXISTS (SELECT 1 FROM tower_environment te WHERE te.project_id = t.id AND te.tower_number = t.numero)
                  GROUP BY t.id) s) AS sem_meio_fisico,
              (SELECT COALESCE(jsonb_object_agg(project_id, n), '{}'::jsonb) FROM (
                  SELECT project_id, count(*) AS n FROM tower_environment
                  WHERE NOT (payload ? 'mapbiomas') GROUP BY project_id) s) AS sem_mapbiomas,
              (SELECT COALESCE(jsonb_object_agg(project_id, n), '{}'::jsonb) FROM (
                  SELECT project_id, count(*) AS n FROM tower_environment
                  WHERE jsonb_typeof(payload->'rusle') IS DISTINCT FROM 'object' GROUP BY project_id) s) AS sem_rusle
        `,
    );
    return result.rows[0];
}

/** Erosoes cadastradas com filtros simples. */
async function listErosions({ projectId = null, tipo = null, status = null, limite = 100 }) {
    const id = projectId ? normalizeText(projectId).toUpperCase() : null;
    const result = await postgresStore.query(
        `
            SELECT e.id, e.project_id, e.payload->>'torreRef' AS torre, e.status, e.criticality_code AS criticidade,
                   e.payload->'tiposFeicao' AS tipos_feicao, e.payload->'localContexto'->>'localTipo' AS local_tipo,
                   ST_Y(e.geom::geometry) AS latitude, ST_X(e.geom::geometry) AS longitude, e.updated_at
            FROM erosions e
            WHERE COALESCE((e.payload->>'_deleted')::boolean, false) = false
              AND ($1::text IS NULL OR upper(e.project_id) = $1)
              AND ($2::text IS NULL OR e.payload->'tiposFeicao' ? $2)
              AND ($3::text IS NULL OR e.status = $3)
            ORDER BY e.updated_at DESC
            LIMIT $4
        `,
        [id, tipo, status, limite],
    );
    return result.rows;
}

module.exports = {
    getProjectSummary,
    getTower,
    getPointContext,
    listCriticalTowers,
    getRegistrationGaps,
    listErosions,
};
