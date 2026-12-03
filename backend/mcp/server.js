// Servidor MCP do GeoMonitor (docs/plans/mcp-geomonitor.md). Um servidor por
// requisicao (transporte Streamable HTTP sem sessao): nada fica preso entre deploys.

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { buildTools } = require('./tools');

const SERVER_INFO = { name: 'geomonitor', version: '1.0.0' };

function defaultDeps() {
    const { mcpReadRepository, towerEnvironmentRepository, mcpAuditRepository } = require('../repositories');
    const { computePointEnvironment } = require('../utils/towerEnvironment');
    const { createRasterReader } = require('../utils/rasterSources');
    const { getRFactorSampler } = require('../utils/rainfallErosivity');
    const { summarizeDrainage } = require('../utils/drainage');
    const { soilFormTypeFromIbge, provisionalK, lsFactor } = require('../utils/soilErosion');
    const { summarizeRusleValidation } = require('../utils/rusleValidation');
    return {
        mcpReadRepository,
        towerEnvironmentRepository,
        mcpAuditRepository,
        computePointEnvironment,
        createRasterReader,
        getRFactorSampler,
        summarizeDrainage,
        soilFormTypeFromIbge,
        provisionalK,
        lsFactor,
        summarizeRusleValidation,
    };
}

/**
 * Executa o handler, grava a auditoria (falha na auditoria nao derruba a chamada)
 * e devolve o resultado no formato MCP (texto JSON; erro vira isError).
 */
async function runTool(tool, args, audit) {
    const started = Date.now();
    let ok = true;
    let errorMessage = null;
    let result;
    try {
        result = await tool.handler(args || {});
    } catch (error) {
        ok = false;
        errorMessage = error.message || String(error);
    }
    if (audit) {
        try {
            await audit.record({ tool: tool.name, args, ok, error: errorMessage, durationMs: Date.now() - started });
        } catch (error) {
            console.error('[mcp] falha ao gravar auditoria:', error.message);
        }
    }
    if (!ok) return { content: [{ type: 'text', text: errorMessage }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
}

function buildMcpServer(deps = defaultDeps()) {
    const server = new McpServer(SERVER_INFO);
    buildTools(deps).forEach((tool) => {
        server.registerTool(
            tool.name,
            { description: tool.description, inputSchema: tool.inputSchema },
            (args) => runTool(tool, args, deps.mcpAuditRepository),
        );
    });
    return server;
}

module.exports = { buildMcpServer, defaultDeps, runTool, SERVER_INFO };
