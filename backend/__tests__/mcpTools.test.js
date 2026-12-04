const { buildTools, summarizeEnvironment, withTimeout } = require('../mcp/tools');
const { runTool } = require('../mcp/server');
const { summarizeDrainage } = require('../utils/drainage');
const { soilFormTypeFromIbge, provisionalK, lsFactor } = require('../utils/soilErosion');

function deps(overrides = {}) {
    return {
        mcpReadRepository: {
            getProjectSummary: jest.fn(),
            getTower: jest.fn(async () => null),
            getPointContext: jest.fn(),
            listCriticalTowers: jest.fn(async () => []),
            getRegistrationGaps: jest.fn(),
            listErosions: jest.fn(async () => []),
        },
        towerEnvironmentRepository: { listForRusleValidation: jest.fn(async () => []) },
        computePointEnvironment: jest.fn(async () => ({
            payload: { elevacaoM: 1000, declividadeMediaGraus: 8, declividadeMaxGraus: 12, cobertura: { 30: 1 }, usosSoloSugeridos: ['pastagem'] },
            errors: [],
        })),
        createRasterReader: jest.fn(() => ({})),
        getRFactorSampler: jest.fn(async () => () => 7500.4),
        summarizeDrainage,
        soilFormTypeFromIbge,
        provisionalK,
        lsFactor,
        summarizeRusleValidation: jest.fn(() => ({ torres: 2 })),
        ...overrides,
    };
}

const tool = (d, name) => buildTools(d).find((t) => t.name === name);

describe('ferramentas do MCP', () => {
    it('gm_torre: erro claro quando a torre nao existe e resumo enxuto quando existe', async () => {
        const d = deps();
        await expect(tool(d, 'gm_torre').handler({ empreendimento: 'LBAPCA2', torre: '999' })).rejects.toThrow('Torre 999 nao existe em LBAPCA2');
        d.mcpReadRepository.getTower.mockResolvedValueOnce({
            project_id: 'LBAPCA2', numero: '404', latitude: -21.46, longitude: -46.79, fotos: '3', vistorias: '1', erosao_em_vistoria: true,
            erosoes: [{ id: 'ERS-1', criticidade: 'C3' }],
            meio_fisico: { declividadeMediaGraus: 6.1, rusle: { classe: 'alta', perdaSoloIndice: 22, fatores: { R: 7000 } }, drenagem: { distanciaM: 40 }, mapbiomas: { classePredominante: 'Pastagem' } },
        });
        const out = await tool(d, 'gm_torre').handler({ empreendimento: 'lbapca2', torre: '404' });
        expect(out.meioFisico).toMatchObject({ declividadeMediaGraus: 6.1, usoMapbiomas: 'Pastagem', rusle: { classe: 'alta', indice: 22 } });
        expect(out.referencias).toEqual({ fotos: 3, erosoes: [{ id: 'ERS-1', criticidade: 'C3' }], vistorias: 1, erosaoMarcadaEmVistoria: true });
    });

    it('gm_ponto: K da Embrapa, drenagem com solapamento, R, LS e torre proxima com RUSLE', async () => {
        const d = deps();
        d.mcpReadRepository.getPointContext.mockResolvedValue({
            coberto: true,
            ibge: { ordem: 'LATOSSOLOS', subordem: 'VERMELHOS', legenda: 'LVd' },
            embrapa: { k: 0.0123, classe: 'Baixa' },
            drenagem: { distancia_m: 35, strahler: 2, area_montante_km2: 4.2, nome: 'Corrego X' },
            comprimento_raio_m: 785.4,
            torre_proxima: { empreendimento: 'LBAPCA1', torre: '401', distancia_m: 12 },
        });
        d.mcpReadRepository.getTower.mockResolvedValue({ meio_fisico: { rusle: { classe: 'moderada', perdaSoloIndice: 9 } } });
        const out = await tool(d, 'gm_ponto').handler({ latitude: -21.4667, longitude: -46.7945 });
        expect(out.solo).toMatchObject({ k: 0.0123, kFonte: 'Embrapa Solos 2024', tipoSoloSugerido: 'lateritico' });
        expect(out.drenagem).toMatchObject({ distanciaM: 35, solapamento: { classe: 'alta' }, densidadeKmKm2: 1 });
        expect(out.fatoresRusle).toMatchObject({ R: 7500, K: 0.0123, LS: Math.round(lsFactor(8) * 100) / 100, C: null });
        expect(out.torreProxima).toMatchObject({ torre: '401', rusle: { classe: 'moderada' } });
        expect(out.avisos).toEqual([]);
    });

    it('gm_ponto: fora da area coberta, sem solo e com falha no relevo vira aviso, nao erro', async () => {
        const d = deps({ computePointEnvironment: jest.fn(async () => { throw new Error('fetch failed'); }) });
        d.mcpReadRepository.getPointContext.mockResolvedValue({
            coberto: false, ibge: { legenda: 'Area Urbana', ordem: null, simbolo: null }, embrapa: { k: 0 }, drenagem: null, comprimento_raio_m: 0, torre_proxima: null,
        });
        const out = await tool(d, 'gm_ponto').handler({ latitude: -22, longitude: -45 });
        expect(out.solo).toMatchObject({ ibge: null, k: null, legendaNoPonto: 'Area Urbana' });
        expect(out.relevo).toBeNull();
        expect(out.fatoresRusle.LS).toBeNull();
        expect(out.avisos.join(' ')).toContain('fora da area coberta');
        expect(out.avisos.join(' ')).toContain('fetch failed');
    });

    it('gm_ponto: lerRelevo=false nao acessa os rasters', async () => {
        const d = deps();
        d.mcpReadRepository.getPointContext.mockResolvedValue({ coberto: true, ibge: null, embrapa: null, drenagem: null, comprimento_raio_m: 0, torre_proxima: null });
        await tool(d, 'gm_ponto').handler({ latitude: -21, longitude: -46, lerRelevo: false });
        expect(d.computePointEnvironment).not.toHaveBeenCalled();
    });

    it('gm_torres_criticas: campos diferentes por indicador e repassa filtros', async () => {
        const d = deps();
        d.mcpReadRepository.listCriticalTowers.mockResolvedValueOnce([{ project_id: 'A', tower_number: '1', latitude: '-21', longitude: '-46', classe: 'muito_alta', motivo: 'rio de porte a menos de 50 m', distancia_m: '20', strahler: 4, curso: 'Rio Y' }]);
        const sol = await tool(d, 'gm_torres_criticas').handler({ indicador: 'solapamento', empreendimento: 'A', classe: 'muito_alta' });
        expect(d.mcpReadRepository.listCriticalTowers).toHaveBeenCalledWith({ projectId: 'A', indicador: 'solapamento', classe: 'muito_alta', limite: 30 });
        expect(sol.torres[0]).toMatchObject({ distanciaM: 20, strahler: 4, curso: 'Rio Y' });
        d.mcpReadRepository.listCriticalTowers.mockResolvedValueOnce([{ project_id: 'A', tower_number: '2', classe: 'alta', indice: '33.1', uso: 'Pastagem', declividade: '9' }]);
        const rus = await tool(d, 'gm_torres_criticas').handler({ indicador: 'rusle', limite: 5 });
        expect(rus.torres[0]).toMatchObject({ indice: 33.1, uso: 'Pastagem', declividadeGraus: 9 });
        expect(rus.torres[0]).not.toHaveProperty('probabilidade');
        d.mcpReadRepository.listCriticalTowers.mockResolvedValueOnce([{ project_id: 'A', tower_number: '3', classe: 'alta', probabilidade: '0.27', percentil_linha: 95, motivos: ['relevo: LS 2,0× a mediana da linha (14°)'], model_version: 'v1' }]);
        const risco = await tool(d, 'gm_torres_criticas').handler({ indicador: 'risco' });
        expect(risco.torres[0]).toMatchObject({ classe: 'alta', probabilidade: 0.27, percentilNaLinha: 95, modelo: 'v1', motivos: ['relevo: LS 2,0× a mediana da linha (14°)'] });
        expect(risco.torres[0]).not.toHaveProperty('indice');
    });

    it('gm_validacao_rusle e gm_pendencias_cadastro usam os repositorios', async () => {
        const d = deps();
        expect(await tool(d, 'gm_validacao_rusle').handler({})).toEqual({ torres: 2 });
        d.mcpReadRepository.getRegistrationGaps.mockResolvedValue({ incompletos: [{ id: 'ADRNIG' }], sem_meio_fisico: {}, sem_mapbiomas: { LBAPCA2: 518 }, sem_rusle: null });
        expect(await tool(d, 'gm_pendencias_cadastro').handler({})).toEqual({
            empreendimentosIncompletos: [{ id: 'ADRNIG' }], torresSemMeioFisico: {}, torresSemMapbiomas: { LBAPCA2: 518 }, torresSemRusle: {},
        });
    });

    it('todas as ferramentas tem nome gm_, descricao e schema', () => {
        const tools = buildTools(deps());
        expect(tools).toHaveLength(7);
        tools.forEach((t) => {
            expect(t.name).toMatch(/^gm_/);
            expect(t.description.length).toBeGreaterThan(40);
            expect(typeof t.inputSchema).toBe('object');
        });
    });
});

describe('apoio', () => {
    it('summarizeEnvironment tolera payload vazio', () => {
        expect(summarizeEnvironment(null)).toBeNull();
        expect(summarizeEnvironment({})).toMatchObject({ solo: null, rusle: null, drenagem: null, usosSoloSugeridos: [] });
    });

    it('withTimeout rejeita quando passa do tempo', async () => {
        await expect(withTimeout(new Promise(() => {}), 10, 'teste')).rejects.toThrow('teste: sem resposta');
        await expect(withTimeout(Promise.resolve(1), 100, 'x')).resolves.toBe(1);
    });

    it('runTool: falha na auditoria nao derruba a resposta', async () => {
        const audit = { record: jest.fn(async () => { throw new Error('banco fora'); }) };
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const out = await runTool({ name: 'gm_x', handler: async () => ({ a: 1 }) }, {}, audit);
        expect(JSON.parse(out.content[0].text)).toEqual({ a: 1 });
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });
});
