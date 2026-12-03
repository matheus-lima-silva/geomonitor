#!/usr/bin/env node
// Ponte stdio -> HTTP para usar o MCP do GeoMonitor no chat do app Claude de
// desktop (docs/mcp-geomonitor.md). O app conversa com este processo pela entrada
// e saida padrao; ele repassa cada mensagem JSON-RPC para POST /api/mcp com o
// token. Roda no PC do usuario, que esta na tailnet, por isso alcanca a API.
// Usa so o SDK oficial (@modelcontextprotocol/sdk), sem pacote de terceiros.
//
// Variaveis: GEOMONITOR_MCP_TOKEN (obrigatoria), GEOMONITOR_MCP_URL (padrao
// https://geo.lima.rio.br/api/mcp). Logs vao para stderr: stdout e do protocolo.

const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');

const DEFAULT_URL = 'https://geo.lima.rio.br/api/mcp';
const log = (...args) => console.error('[geomonitor-bridge]', ...args);

function createBridge({ url, token, local = new StdioServerTransport(), remote } = {}) {
    const upstream = remote || new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });

    local.onmessage = (message) => {
        upstream.send(message).catch((error) => {
            log('falha ao chamar o GeoMonitor:', error.message);
            // Requisicao (tem id) precisa de resposta, senao o app fica esperando.
            if (message && message.id !== undefined && message.method) {
                local.send({
                    jsonrpc: '2.0',
                    id: message.id,
                    error: { code: -32000, message: `GeoMonitor inacessivel (${error.message}). Confira a tailnet e o token.` },
                }).catch(() => {});
            }
        });
    };
    upstream.onmessage = (message) => {
        local.send(message).catch((error) => log('falha ao responder ao app:', error.message));
    };
    upstream.onerror = (error) => log('erro no transporte HTTP:', error.message);
    local.onclose = () => {
        upstream.close().catch(() => {}).finally(() => process.exit(0));
    };

    return {
        async start() {
            await upstream.start();
            await local.start();
        },
    };
}

async function main() {
    const token = String(process.env.GEOMONITOR_MCP_TOKEN || '').trim();
    if (!token) {
        log('defina GEOMONITOR_MCP_TOKEN (o mesmo MCP_API_TOKEN da API).');
        process.exit(1);
    }
    const url = process.env.GEOMONITOR_MCP_URL || DEFAULT_URL;
    await createBridge({ url, token }).start();
    log(`ponte ativa para ${url}`);
}

if (require.main === module) {
    main().catch((error) => {
        log('erro fatal:', error.message);
        process.exit(1);
    });
}

module.exports = { createBridge, DEFAULT_URL };
