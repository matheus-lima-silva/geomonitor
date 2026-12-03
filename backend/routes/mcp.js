// Rota do servidor MCP (Model Context Protocol) do GeoMonitor: POST /api/mcp.
// Transporte Streamable HTTP sem sessao, respostas JSON (sem SSE). Fala JSON-RPC
// do protocolo MCP, por isso NAO usa o envelope HATEOAS das demais rotas
// (excecao documentada em docs/api-backend.md). Acesso: Authorization Bearer
// MCP_API_TOKEN (token unico de administrador, alem da tailnet).

const express = require('express');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { asyncHandler } = require('../utils/asyncHandler');
const { requireMcpToken } = require('../utils/mcpAuth');
const { buildMcpServer } = require('../mcp/server');

function createMcpRouter({ buildServer = () => buildMcpServer() } = {}) {
    const router = express.Router();

    router.post('/', requireMcpToken, asyncHandler(async (req, res) => {
        const server = buildServer();
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => {
            transport.close();
            server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    }));

    // Sem sessao: nao ha stream GET nem encerramento de sessao.
    const methodNotAllowed = (req, res) => {
        res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Metodo nao permitido: use POST.' }, id: null });
    };
    router.get('/', methodNotAllowed);
    router.delete('/', methodNotAllowed);

    return router;
}

module.exports = createMcpRouter();
module.exports.createMcpRouter = createMcpRouter;
