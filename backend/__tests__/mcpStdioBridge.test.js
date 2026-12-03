const { createBridge, DEFAULT_URL } = require('../mcp/stdioBridge');

function fakeTransport({ sendImpl } = {}) {
    return {
        sent: [],
        start: jest.fn(async () => {}),
        close: jest.fn(async () => {}),
        send: jest.fn(async function send(message) {
            if (sendImpl) return sendImpl(message);
            this.sent.push(message);
            return undefined;
        }),
    };
}

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

describe('ponte stdio -> HTTP do MCP', () => {
    it('repassa mensagens nos dois sentidos', async () => {
        const local = fakeTransport();
        const remote = fakeTransport();
        await createBridge({ local, remote }).start();
        expect(remote.start).toHaveBeenCalled();
        expect(local.start).toHaveBeenCalled();

        const pedido = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
        local.onmessage(pedido);
        await flush();
        expect(remote.sent).toEqual([pedido]);

        const resposta = { jsonrpc: '2.0', id: 1, result: { tools: [] } };
        remote.onmessage(resposta);
        await flush();
        expect(local.sent).toEqual([resposta]);
    });

    it('se o GeoMonitor nao responde, devolve erro JSON-RPC para o pedido (e nada para notificacao)', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const local = fakeTransport();
        const remote = fakeTransport({ sendImpl: async () => { throw new Error('fetch failed'); } });
        await createBridge({ local, remote }).start();

        local.onmessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'gm_torre' } });
        local.onmessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
        await flush();
        await flush();
        expect(local.sent).toHaveLength(1);
        expect(local.sent[0]).toMatchObject({ jsonrpc: '2.0', id: 7, error: { code: -32000 } });
        expect(local.sent[0].error.message).toContain('fetch failed');
        spy.mockRestore();
    });

    it('URL padrao aponta para a API do GeoMonitor', () => {
        expect(DEFAULT_URL).toBe('https://geo.lima.rio.br/api/mcp');
    });
});
