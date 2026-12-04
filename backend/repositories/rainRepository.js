const { postgresStore, normalizeText } = require('./common');

// Chuva recente por celula de grade (Fase 8, migracao 0039). As celulas sao as
// que contem torres com risco calculado (tower_risk + coordenadas em
// tower_environment); o id e "i:j" com i = floor(lat / tamanho), j = floor(lon / tamanho),
// o mesmo de utils/rainEvents.cellOf.

const CELL_EXPR = `floor(te.latitude / $1)::int || ':' || floor(te.longitude / $1)::int`;

/** Celulas que contem torres com risco: [{ cellId, latitude, longitude, towers }] (centro da celula). */
async function listTowerCells(cellSize) {
    const result = await postgresStore.query(
        `SELECT ${CELL_EXPR} AS cell_id,
                (floor(te.latitude / $1) + 0.5) * $1 AS latitude,
                (floor(te.longitude / $1) + 0.5) * $1 AS longitude,
                count(*)::int AS towers
         FROM tower_risk r
         JOIN tower_environment te ON te.project_id = r.project_id AND te.tower_number = r.tower_number
         WHERE te.latitude IS NOT NULL AND te.longitude IS NOT NULL
         GROUP BY 1, 2, 3
         ORDER BY 1`,
        [cellSize],
    );
    return result.rows.map((row) => ({
        cellId: row.cell_id,
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        towers: row.towers,
    }));
}

/** Quando foi a ultima atualizacao (a mais antiga das celulas manda) e quantas celulas ha. */
async function getStatus() {
    const result = await postgresStore.query(
        'SELECT count(*)::int AS cells, min(fetched_at) AS oldest, max(fetched_at) AS newest FROM rain_cells',
    );
    const row = result.rows[0] || {};
    const iso = (v) => (v instanceof Date ? v.toISOString() : v || null);
    return { cells: row.cells || 0, oldest: iso(row.oldest), newest: iso(row.newest) };
}

/** Troca o retrato inteiro numa transacao (celulas que sairam da grade sao apagadas). */
async function replaceCells(cells) {
    const client = await postgresStore.connect();
    try {
        await client.query('BEGIN');
        await client.query('DELETE FROM rain_cells');
        if (cells.length) {
            await client.query(
                `INSERT INTO rain_cells (cell_id, latitude, longitude, days, fetched_at)
                 SELECT x.cell_id, x.latitude, x.longitude, x.days, NOW()
                 FROM jsonb_to_recordset($1::jsonb) AS x(cell_id text, latitude float8, longitude float8, days jsonb)`,
                [JSON.stringify(cells.map((c) => ({
                    cell_id: c.cellId, latitude: c.latitude, longitude: c.longitude, days: c.days || [],
                })))],
            );
        }
        await client.query('COMMIT');
        return cells.length;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function listCells() {
    const result = await postgresStore.query('SELECT cell_id, days, fetched_at FROM rain_cells');
    return result.rows.map((row) => ({
        cellId: row.cell_id,
        days: row.days || [],
        fetchedAt: row.fetched_at instanceof Date ? row.fetched_at.toISOString() : row.fetched_at,
    }));
}

/**
 * Torres com risco e a celula de cada uma (opcionalmente de um empreendimento):
 * [{ projectId, towerNumber, probabilidade, classe, cellId }], mais os nomes.
 */
async function listTowersWithCell(cellSize, { projectId } = {}) {
    const params = [cellSize];
    let filter = '';
    if (projectId) {
        params.push(normalizeText(projectId).toUpperCase());
        filter = 'AND r.project_id = $2';
    }
    const [towers, names] = await Promise.all([
        postgresStore.query(
            `SELECT r.project_id, r.tower_number, r.probabilidade, r.classe, ${CELL_EXPR} AS cell_id
             FROM tower_risk r
             JOIN tower_environment te ON te.project_id = r.project_id AND te.tower_number = r.tower_number
             WHERE te.latitude IS NOT NULL AND te.longitude IS NOT NULL ${filter}`,
            params,
        ),
        postgresStore.query(
            `SELECT p.id, p.payload->>'nome' AS nome FROM projects p
             WHERE p.id IN (SELECT DISTINCT project_id FROM tower_risk)`,
        ),
    ]);
    return {
        towers: towers.rows.map((row) => ({
            projectId: row.project_id,
            towerNumber: row.tower_number,
            probabilidade: Number(row.probabilidade),
            classe: row.classe,
            cellId: row.cell_id,
        })),
        names: new Map(names.rows.map((row) => [row.id, row.nome || row.id])),
    };
}

module.exports = {
    getStatus,
    listCells,
    listTowerCells,
    listTowersWithCell,
    replaceCells,
};
