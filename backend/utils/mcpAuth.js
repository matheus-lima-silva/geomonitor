// Guard do MCP do GeoMonitor (/api/mcp): Authorization Bearer igual a MCP_API_TOKEN.
// Token unico de administrador (docs/plans/mcp-geomonitor.md). Sem a variavel
// configurada o MCP fica desligado (503), nunca aberto. Modulo proprio (e nao em
// authMiddleware) para nao entrar nos mocks de auth dos testes de integracao.

const crypto = require('crypto');

function timingSafeStringEqual(a, b) {
    const bufA = Buffer.from(String(a || ''), 'utf8');
    const bufB = Buffer.from(String(b || ''), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function requireMcpToken(req, res, next) {
    const configured = String(process.env.MCP_API_TOKEN || '').trim();
    if (!configured) {
        return res.status(503).json({ status: 'error', code: 'MCP_DISABLED', message: 'MCP desabilitado: MCP_API_TOKEN nao configurado.' });
    }
    const header = String(req?.headers?.authorization || '').trim();
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match || !timingSafeStringEqual(match[1].trim(), configured)) {
        return res.status(401).json({ status: 'error', code: 'UNAUTHORIZED', message: 'Token do MCP ausente ou invalido.' });
    }
    req.user = { uid: 'mcp', email: 'geomonitor-mcp@internal', service: 'mcp' };
    return next();
}

module.exports = { requireMcpToken };
