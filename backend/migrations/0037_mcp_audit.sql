-- MCP do GeoMonitor (docs/plans/mcp-geomonitor.md): auditoria de toda chamada de
-- ferramenta feita pelo servidor MCP em /api/mcp (ferramenta, argumentos, duracao,
-- resultado). Sem FK: registro de operacao.

CREATE TABLE IF NOT EXISTS mcp_audit (
    id          BIGSERIAL PRIMARY KEY,
    tool        TEXT NOT NULL,
    args        JSONB NOT NULL DEFAULT '{}'::jsonb,
    ok          BOOLEAN NOT NULL,
    error       TEXT,
    duration_ms INTEGER NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_created_at ON mcp_audit (created_at DESC);
