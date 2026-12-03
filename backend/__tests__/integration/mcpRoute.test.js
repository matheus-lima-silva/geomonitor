// Rota do MCP (/api/mcp): token, protocolo JSON-RPC (initialize, tools/list,
// tools/call) e auditoria, com dependencias falsas (sem banco nem rede).

const express = require('express');
const request = require('supertest');
const { createMcpRouter } = require('../../routes/mcp');
const { buildMcpServer } = require('../../mcp/server');

const TOKEN = 'token-de-teste-123';
const ACCEPT = 'application/json, text/event-stream';

function fakeDeps(audit) {
    return {
        mcpReadRepository: {
            getProjectSummary: jest.fn(async (id) => (id === 'LBAPCA2' ? {
                id: 'LBAPCA2', nome: 'Luiz Carlos Barreto - Pocos de Caldas 2', tensao: '345', extensao: '199.76',
                torres: 518, torres_declaradas: '518', meio_fisico: 518, com_rusle: 400, com_mapbiomas: 0, com_drenagem: 518,
                classes_rusle: { baixa: 200 }, classes_solapamento: { alta: 12 }, vistorias: 0, erosoes: 0, acessos: 0,
            } : null)),
        },
        towerEnvironmentRepository: { listForRusleValidation: jest.fn(async () => []) },
        mcpAuditRepository: audit,
        summarizeRusleValidation: () => ({ torres: 0, comErosao: 0, medidas: [], taxaPorClasse: [] }),
    };
}

function makeApp(audit) {
    const app = express();
    app.use(express.json());
    app.use('/api/mcp', createMcpRouter({ buildServer: () => buildMcpServer(fakeDeps(audit)) }));
    return app;
}

const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

describe('POST /api/mcp', () => {
    const previous = process.env.MCP_API_TOKEN;
    afterAll(() => { process.env.MCP_API_TOKEN = previous; });

    it('fica desligado (503) sem MCP_API_TOKEN configurado', async () => {
        delete process.env.MCP_API_TOKEN;
        const res = await request(makeApp()).post('/api/mcp').send(rpc('tools/list', {}));
        expect(res.status).toBe(503);
        expect(res.body).toMatchObject({ status: 'error', code: 'MCP_DISABLED' });
    });

    it('recusa sem token ou com token errado (401)', async () => {
        process.env.MCP_API_TOKEN = TOKEN;
        const app = makeApp();
        const sem = await request(app).post('/api/mcp').send(rpc('tools/list', {}));
        expect(sem.status).toBe(401);
        const errado = await request(app).post('/api/mcp').set('Authorization', 'Bearer outro-token').send(rpc('tools/list', {}));
        expect(errado.status).toBe(401);
        expect(errado.body).toMatchObject({ status: 'error', code: 'UNAUTHORIZED' });
    });

    it('responde initialize e lista as 7 ferramentas de leitura', async () => {
        process.env.MCP_API_TOKEN = TOKEN;
        const app = makeApp();
        const init = await request(app).post('/api/mcp').set('Authorization', `Bearer ${TOKEN}`).set('Accept', ACCEPT)
            .send(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } }));
        expect(init.status).toBe(200);
        expect(init.body.result.serverInfo).toMatchObject({ name: 'geomonitor' });

        const list = await request(app).post('/api/mcp').set('Authorization', `Bearer ${TOKEN}`).set('Accept', ACCEPT)
            .send(rpc('tools/list', {}, 2));
        expect(list.status).toBe(200);
        const nomes = list.body.result.tools.map((t) => t.name).sort();
        expect(nomes).toEqual(['gm_empreendimento', 'gm_erosoes', 'gm_pendencias_cadastro', 'gm_ponto', 'gm_torre', 'gm_torres_criticas', 'gm_validacao_rusle']);
        const ponto = list.body.result.tools.find((t) => t.name === 'gm_ponto');
        expect(ponto.inputSchema.required).toEqual(expect.arrayContaining(['latitude', 'longitude']));
    });

    it('executa uma ferramenta, devolve JSON e grava a auditoria', async () => {
        process.env.MCP_API_TOKEN = TOKEN;
        const audit = { record: jest.fn(async () => {}) };
        const app = makeApp(audit);
        const res = await request(app).post('/api/mcp').set('Authorization', `Bearer ${TOKEN}`).set('Accept', ACCEPT)
            .send(rpc('tools/call', { name: 'gm_empreendimento', arguments: { id: 'LBAPCA2' } }, 3));
        expect(res.status).toBe(200);
        expect(res.body.result.isError).toBeFalsy();
        const data = JSON.parse(res.body.result.content[0].text);
        expect(data).toMatchObject({ id: 'LBAPCA2', torres: 518, meioFisico: { comRusle: 400, classesSolapamento: { alta: 12 } } });
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ tool: 'gm_empreendimento', ok: true, args: { id: 'LBAPCA2' } }));
    });

    it('erro da ferramenta volta como isError e tambem e auditado', async () => {
        process.env.MCP_API_TOKEN = TOKEN;
        const audit = { record: jest.fn(async () => {}) };
        const res = await request(makeApp(audit)).post('/api/mcp').set('Authorization', `Bearer ${TOKEN}`).set('Accept', ACCEPT)
            .send(rpc('tools/call', { name: 'gm_empreendimento', arguments: { id: 'NAOEXISTE' } }, 4));
        expect(res.status).toBe(200);
        expect(res.body.result.isError).toBe(true);
        expect(res.body.result.content[0].text).toContain('NAOEXISTE nao encontrado');
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    });

    it('GET e DELETE nao sao suportados (sem sessao)', async () => {
        process.env.MCP_API_TOKEN = TOKEN;
        const app = makeApp();
        const get = await request(app).get('/api/mcp').set('Authorization', `Bearer ${TOKEN}`);
        expect(get.status).toBe(405);
        const del = await request(app).delete('/api/mcp').set('Authorization', `Bearer ${TOKEN}`);
        expect(del.status).toBe(405);
    });
});
