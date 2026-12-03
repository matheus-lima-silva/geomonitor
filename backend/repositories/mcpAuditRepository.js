const { postgresStore } = require('./common');

// Auditoria das chamadas de ferramenta do MCP (tabela mcp_audit, migracao 0037).

async function record({ tool, args, ok, error, durationMs }) {
    await postgresStore.query(
        `INSERT INTO mcp_audit (tool, args, ok, error, duration_ms) VALUES ($1, $2::jsonb, $3, $4, $5)`,
        [String(tool), JSON.stringify(args || {}), Boolean(ok), error ? String(error).slice(0, 1000) : null, Math.round(durationMs || 0)],
    );
}

module.exports = { record };
