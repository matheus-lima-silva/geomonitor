const { postgresStore, normalizeText } = require('./common');

// Risco de erosao por torre (Fase 7, migracao 0038): modelos treinados
// (risk_models) e probabilidade por torre do modelo ativo (tower_risk).

// So os campos do meio fisico que o modelo usa (o payload inteiro tem ~3 kB por torre).
const ENV_SLIM = `jsonb_build_object(
    'rusle', te.payload->'rusle',
    'lsFluxo', jsonb_build_object('ls', te.payload->'lsFluxo'->'ls'),
    'declividadeMediaGraus', te.payload->'declividadeMediaGraus',
    'declividadeMaxGraus', te.payload->'declividadeMaxGraus',
    'drenagem', te.payload->'drenagem',
    'mapbiomas', jsonb_build_object('classePredominante', te.payload->'mapbiomas'->'classePredominante'),
    'solo', jsonb_build_object('ibge', jsonb_build_object('ordem', te.payload->'solo'->'ibge'->'ordem'))
)`;

// Rotulo: torre marcada com erosao numa vistoria ou com erosao cadastrada; sem
// erosao = vistoriada sem marcacao (mesma regra da validacao da RUSLE).
const LABELS_CTE = `
    WITH vistoriadas AS (
        SELECT i.payload->>'projetoId' AS project_id, td->>'numero' AS tower_number,
               bool_or(COALESCE((td->>'temErosao')::boolean, false)) AS tem_erosao
        FROM inspections i
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(i.payload->'detalhesDias', '[]'::jsonb)) d
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(d->'torresDetalhadas', '[]'::jsonb)) td
        WHERE COALESCE((i.payload->>'_deleted')::boolean, false) = false
        GROUP BY 1, 2
    ), cadastradas AS (
        SELECT DISTINCT project_id, payload->>'torreRef' AS tower_number FROM erosions
        WHERE COALESCE(payload->>'torreRef', '') <> ''
          AND COALESCE((payload->>'_deleted')::boolean, false) = false
    )
`;

async function listTrainingSet() {
    const result = await postgresStore.query(
        `${LABELS_CTE}, torres AS (
            SELECT project_id, tower_number FROM vistoriadas
            UNION SELECT project_id, tower_number FROM cadastradas
        )
        SELECT t.project_id, t.tower_number,
               (COALESCE(v.tem_erosao, false) OR c.tower_number IS NOT NULL) AS erosao,
               ${ENV_SLIM} AS env
        FROM torres t
        JOIN tower_environment te ON te.project_id = t.project_id AND te.tower_number = t.tower_number
        LEFT JOIN vistoriadas v ON v.project_id = t.project_id AND v.tower_number = t.tower_number
        LEFT JOIN cadastradas c ON c.project_id = t.project_id AND c.tower_number = t.tower_number`,
    );
    return result.rows.map((row) => ({
        projectId: row.project_id, towerNumber: row.tower_number, erosao: row.erosao ? 1 : 0, env: row.env || {},
    }));
}

/** Meio fisico de todas as torres (campos do modelo) para pontuar. */
async function listEnvironmentForScoring() {
    const result = await postgresStore.query(
        `SELECT te.project_id, te.tower_number, ${ENV_SLIM} AS env FROM tower_environment te`,
    );
    return result.rows.map((row) => ({ projectId: row.project_id, towerNumber: row.tower_number, env: row.env || {} }));
}

/** Chaves "PROJ|torre" com erosao cadastrada (entra nos motivos). */
async function listRegisteredErosionKeys() {
    const result = await postgresStore.query(`${LABELS_CTE} SELECT project_id, tower_number FROM cadastradas`);
    return new Set(result.rows.map((r) => `${r.project_id}|${r.tower_number}`));
}

function mapModel(row) {
    if (!row) return null;
    return {
        version: row.version,
        escolhido: row.escolhido,
        model: row.model,
        metrics: row.metrics || {},
        active: row.active,
        trainedAt: row.trained_at instanceof Date ? row.trained_at.toISOString() : row.trained_at,
    };
}

async function getActiveModel() {
    const result = await postgresStore.query(
        'SELECT version, escolhido, model, metrics, active, trained_at FROM risk_models WHERE active LIMIT 1',
    );
    return mapModel(result.rows[0]);
}

/**
 * Grava o modelo como ativo e troca todas as probabilidades numa transacao.
 * scores: [{ projectId, towerNumber, probabilidade, classe, percentilLinha, motivos }]
 */
async function saveModelAndScores({ version, escolhido, model, metrics }, scores, { chunkSize = 2000 } = {}) {
    const client = await postgresStore.connect();
    try {
        await client.query('BEGIN');
        await client.query('UPDATE risk_models SET active = false WHERE active');
        await client.query(
            'INSERT INTO risk_models (version, escolhido, model, metrics, active) VALUES ($1, $2, $3::jsonb, $4::jsonb, true)',
            [version, escolhido, JSON.stringify(model), JSON.stringify(metrics || {})],
        );
        await client.query('DELETE FROM tower_risk');
        for (let i = 0; i < scores.length; i += chunkSize) {
            const chunk = scores.slice(i, i + chunkSize);
            await client.query(
                `INSERT INTO tower_risk (project_id, tower_number, model_version, probabilidade, classe, percentil_linha, motivos)
                 SELECT x.project_id, x.tower_number, $2, x.probabilidade, x.classe, x.percentil_linha, x.motivos
                 FROM jsonb_to_recordset($1::jsonb) AS x(project_id text, tower_number text, probabilidade float8,
                      classe text, percentil_linha int, motivos jsonb)`,
                [JSON.stringify(chunk.map((s) => ({
                    project_id: s.projectId,
                    tower_number: s.towerNumber,
                    probabilidade: s.probabilidade,
                    classe: s.classe,
                    percentil_linha: s.percentilLinha ?? null,
                    motivos: s.motivos || [],
                }))), version],
            );
        }
        await client.query('COMMIT');
        return scores.length;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function listByProject(projectId) {
    const result = await postgresStore.query(
        `SELECT tower_number, model_version, probabilidade, classe, percentil_linha, motivos, computed_at
         FROM tower_risk WHERE project_id = $1`,
        [normalizeText(projectId).toUpperCase()],
    );
    return result.rows.map((row) => ({
        towerNumber: row.tower_number,
        modelVersion: row.model_version,
        probabilidade: Number(row.probabilidade),
        classe: row.classe,
        percentilLinha: row.percentil_linha,
        motivos: row.motivos || [],
        computedAt: row.computed_at instanceof Date ? row.computed_at.toISOString() : row.computed_at,
    }));
}

/**
 * Visao de todas as linhas (Dashboard, Fase 6): resumo do risco por
 * empreendimento, as torres de maior probabilidade e os pontos para o mapa.
 * A probabilidade vem de um modelo unico calibrado em todas as linhas, entao e
 * comparavel entre elas.
 */
async function overview({ topLimit = 30 } = {}) {
    const [byProject, top, points] = await Promise.all([
        postgresStore.query(`
            SELECT r.project_id, max(p.payload->>'nome') AS nome,
                   count(*)::int AS com_risco,
                   count(*) FILTER (WHERE r.classe = 'baixa')::int AS baixa,
                   count(*) FILTER (WHERE r.classe = 'moderada')::int AS moderada,
                   count(*) FILTER (WHERE r.classe = 'alta')::int AS alta,
                   count(*) FILTER (WHERE r.classe = 'muito_alta')::int AS muito_alta,
                   avg(r.probabilidade) AS prob_media,
                   max(r.probabilidade) AS prob_max,
                   (SELECT count(*) FROM erosions e WHERE e.project_id = r.project_id)::int AS erosoes
            FROM tower_risk r
            LEFT JOIN projects p ON p.id = r.project_id
            GROUP BY r.project_id
        `),
        postgresStore.query(`
            SELECT r.project_id, p.payload->>'nome' AS nome, r.tower_number, r.probabilidade,
                   r.classe, r.percentil_linha, r.motivos
            FROM tower_risk r
            LEFT JOIN projects p ON p.id = r.project_id
            ORDER BY r.probabilidade DESC, r.project_id, r.tower_number
            LIMIT $1
        `, [Math.max(1, Math.min(200, Number(topLimit) || 30))]),
        postgresStore.query(`
            SELECT r.project_id, r.tower_number, te.latitude, te.longitude, r.probabilidade, r.classe
            FROM tower_risk r
            JOIN tower_environment te ON te.project_id = r.project_id AND te.tower_number = r.tower_number
        `),
    ]);

    const projects = byProject.rows.map((row) => {
        const altas = row.alta + row.muito_alta;
        return {
            projectId: row.project_id,
            nome: row.nome || row.project_id,
            comRisco: row.com_risco,
            porClasse: { baixa: row.baixa, moderada: row.moderada, alta: row.alta, muito_alta: row.muito_alta },
            altas,
            pctAltas: row.com_risco ? altas / row.com_risco : 0,
            probMedia: Number(row.prob_media),
            probMax: Number(row.prob_max),
            erosoes: row.erosoes,
        };
    }).sort((a, b) => b.pctAltas - a.pctAltas || b.probMedia - a.probMedia);

    return {
        projects,
        top: top.rows.map((row) => ({
            projectId: row.project_id,
            nome: row.nome || row.project_id,
            towerNumber: row.tower_number,
            probabilidade: Number(row.probabilidade),
            classe: row.classe,
            percentilLinha: row.percentil_linha,
            motivos: row.motivos || [],
        })),
        // compacto para o mapa: [projeto, torre, lat, lon, probabilidade, classe]
        points: points.rows.map((row) => [
            row.project_id, row.tower_number, Number(row.latitude), Number(row.longitude),
            Math.round(Number(row.probabilidade) * 1000) / 1000, row.classe,
        ]),
    };
}

module.exports = {
    overview,
    listTrainingSet,
    listEnvironmentForScoring,
    listRegisteredErosionKeys,
    getActiveModel,
    saveModelAndScores,
    listByProject,
};
