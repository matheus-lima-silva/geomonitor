// Ferramentas de leitura do MCP do GeoMonitor (Fase 1, docs/plans/mcp-geomonitor.md).
// Cada ferramenta: nome, descricao, schema de entrada (Zod) e handler puro que
// recebe as dependencias por injecao (testavel sem banco nem rede).

const { z } = require('zod');

const RUSLE_CLASSES = ['baixa', 'moderada', 'alta', 'muito_alta'];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function withTimeout(promise, ms, label) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: sem resposta em ${ms / 1000} s`)), ms); }),
    ]).finally(() => clearTimeout(timer));
}

/** Meio fisico de uma torre em formato enxuto (o payload completo e grande). */
function summarizeEnvironment(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const rusle = payload.rusle && typeof payload.rusle === 'object' ? payload.rusle : null;
    return {
        elevacaoM: payload.elevacaoM ?? null,
        declividadeMediaGraus: payload.declividadeMediaGraus ?? null,
        declividadeMaxGraus: payload.declividadeMaxGraus ?? null,
        orientacao: payload.orientacao ?? null,
        usoMapbiomas: payload.mapbiomas?.classePredominante ?? null,
        usosSoloSugeridos: payload.usosSoloSugeridos ?? [],
        solo: payload.solo
            ? {
                tipoSoloSugerido: payload.solo.tipoSoloSugerido ?? null,
                ibge: payload.solo.ibge ?? null,
                k: payload.solo.k ?? null,
                kFonte: payload.solo.kFonte ?? null,
                areaUrbana: payload.solo.areaUrbana ?? false,
            }
            : null,
        rusle: rusle
            ? {
                classe: rusle.classe, indice: rusle.perdaSoloIndice, fatores: rusle.fatores ?? null,
                urbano: rusle.urbano ?? false, observacao: rusle.observacao ?? null,
            }
            : null,
        drenagem: payload.drenagem ?? null,
        anadem: payload.anadem
            ? { declividadeMediaGraus: payload.anadem.declividadeMediaGraus, declividadeMaxGraus: payload.anadem.declividadeMaxGraus }
            : null,
        lsFluxo: payload.lsFluxo ? { ls: payload.lsFluxo.ls, rampaEquivM: payload.lsFluxo.rampaEquivM } : null,
    };
}

function buildTools(deps) {
    const {
        mcpReadRepository, towerEnvironmentRepository,
        computePointEnvironment, createRasterReader, getRFactorSampler,
        summarizeDrainage, soilFormTypeFromIbge, provisionalK, lsFactor,
        summarizeRusleValidation,
    } = deps;

    return [
        {
            name: 'gm_empreendimento',
            description: 'Resumo de um empreendimento (linha de transmissao) do GeoMonitor: cadastro, torres, cobertura do meio fisico (RUSLE, MapBiomas, drenagem), classes de RUSLE e de risco de solapamento, vistorias, erosoes e acessos.',
            inputSchema: { id: z.string().min(2).max(20).describe('Sigla do empreendimento, ex.: LBAPCA, ARAPCA, LBAPCA2') },
            async handler({ id }) {
                const row = await mcpReadRepository.getProjectSummary(id);
                if (!row) throw new Error(`Empreendimento ${id} nao encontrado.`);
                return {
                    id: row.id,
                    nome: row.nome,
                    tensaoKv: row.tensao,
                    extensaoKm: num(row.extensao),
                    torres: Number(row.torres),
                    torresDeclaradas: num(row.torres_declaradas),
                    meioFisico: {
                        calculadas: Number(row.meio_fisico),
                        comRusle: Number(row.com_rusle),
                        comMapbiomas: Number(row.com_mapbiomas),
                        comDrenagem: Number(row.com_drenagem),
                        classesRusle: row.classes_rusle || {},
                        classesSolapamento: row.classes_solapamento || {},
                    },
                    vistorias: Number(row.vistorias),
                    erosoes: Number(row.erosoes),
                    acessos: Number(row.acessos),
                };
            },
        },
        {
            name: 'gm_torre',
            description: 'Meio fisico completo de uma torre (relevo, uso do solo, solo/K, RUSLE e fatores, drenagem e risco de solapamento de margem, ANADEM, LS por fluxo) e o que referencia a torre (fotos, erosoes, vistorias).',
            inputSchema: {
                empreendimento: z.string().min(2).max(20).describe('Sigla do empreendimento'),
                torre: z.string().min(1).max(12).describe('Numero da torre como no cadastro, ex.: 404, 0A, 159A'),
            },
            async handler({ empreendimento, torre }) {
                const row = await mcpReadRepository.getTower(empreendimento, torre);
                if (!row) throw new Error(`Torre ${torre} nao existe em ${empreendimento}.`);
                return {
                    empreendimento: row.project_id,
                    torre: row.numero,
                    latitude: row.latitude,
                    longitude: row.longitude,
                    meioFisico: summarizeEnvironment(row.meio_fisico),
                    meioFisicoCalculadoEm: row.computed_at || null,
                    referencias: {
                        fotos: Number(row.fotos || 0),
                        erosoes: row.erosoes || [],
                        vistorias: Number(row.vistorias || 0),
                        erosaoMarcadaEmVistoria: row.erosao_em_vistoria === true,
                    },
                };
            },
        },
        {
            name: 'gm_ponto',
            description: 'Diagnostico do meio fisico de uma coordenada qualquer (ex.: ponto de erosao que nao e torre): solo IBGE e K Embrapa no ponto, drenagem mais proxima e risco de solapamento, fator R, declividade e cobertura lidas na hora (Copernicus e WorldCover), LS e a torre mais proxima. O fator C (MapBiomas) nao existe para pontos avulsos: a RUSLE vem da torre mais proxima.',
            inputSchema: {
                latitude: z.number().min(-34).max(6).describe('Latitude em graus decimais (SIRGAS 2000/WGS84)'),
                longitude: z.number().min(-74).max(-28).describe('Longitude em graus decimais'),
                lerRelevo: z.boolean().optional().describe('Ler declividade e cobertura dos rasters publicos (padrao true; leva alguns segundos)'),
            },
            async handler({ latitude, longitude, lerRelevo = true }) {
                const ctx = await mcpReadRepository.getPointContext(latitude, longitude, 500);
                const ibge = ctx.ibge && (ctx.ibge.ordem || ctx.ibge.simbolo) ? ctx.ibge : null;
                const kEmbrapa = num(ctx.embrapa?.k);
                const k = Number.isFinite(kEmbrapa) && kEmbrapa > 0 ? kEmbrapa : (ibge ? provisionalK(ibge) : null);
                const drenagem = ctx.drenagem
                    ? summarizeDrainage({ ...ctx.drenagem, comprimento_raio_m: ctx.comprimento_raio_m })
                    : null;
                let relevo = null;
                let avisoRelevo = null;
                if (lerRelevo) {
                    try {
                        const env = await withTimeout(computePointEnvironment(createRasterReader(), { lat: latitude, lon: longitude, radiusM: 50 }), 30000, 'leitura do relevo');
                        relevo = {
                            elevacaoM: env.payload.elevacaoM ?? null,
                            declividadeMediaGraus: env.payload.declividadeMediaGraus ?? null,
                            declividadeMaxGraus: env.payload.declividadeMaxGraus ?? null,
                            coberturaWorldCover: env.payload.cobertura ?? null,
                            usosSoloSugeridos: env.payload.usosSoloSugeridos ?? [],
                        };
                        if (env.errors?.length) avisoRelevo = env.errors.join('; ');
                    } catch (error) {
                        avisoRelevo = error.message;
                    }
                }
                let r = null;
                try {
                    r = (await getRFactorSampler())(longitude, latitude);
                } catch {
                    r = null;
                }
                const declividade = relevo?.declividadeMediaGraus;
                const ls = Number.isFinite(declividade) ? Math.round(lsFactor(declividade) * 100) / 100 : null;
                const avisos = [];
                if (!ctx.coberto) avisos.push('Ponto fora da area coberta pelas bases recortadas (ladrilhos do OSM): solo, K e drenagem podem faltar ou estar distantes.');
                if (avisoRelevo) avisos.push(`Relevo/cobertura: ${avisoRelevo}`);
                let torreProxima = ctx.torre_proxima || null;
                if (torreProxima) {
                    const t = await mcpReadRepository.getTower(torreProxima.empreendimento, torreProxima.torre);
                    torreProxima = { ...torreProxima, rusle: summarizeEnvironment(t?.meio_fisico)?.rusle ?? null };
                }
                return {
                    latitude,
                    longitude,
                    coberto: Boolean(ctx.coberto),
                    solo: {
                        ibge,
                        tipoSoloSugerido: ibge ? soilFormTypeFromIbge(ibge) : null,
                        legendaNoPonto: ctx.ibge?.legenda ?? null,
                        k,
                        kFonte: Number.isFinite(kEmbrapa) && kEmbrapa > 0 ? 'Embrapa Solos 2024' : (k ? 'provisorio por ordem de solo' : null),
                        classeErodibilidade: ctx.embrapa?.classe ?? null,
                    },
                    drenagem,
                    relevo,
                    fatoresRusle: { R: r === null ? null : Math.round(r), K: k, LS: ls, C: null, observacao: 'C depende do MapBiomas, calculado so para torres' },
                    torreProxima,
                    avisos,
                };
            },
        },
        {
            name: 'gm_torres_criticas',
            description: 'Ranking de torres por risco de erosao do modelo estatistico (probabilidade calibrada nas vistorias, percentil na linha e motivos), por suscetibilidade (RUSLE, indice relativo) ou por risco de solapamento de margem (distancia ao curso d\'agua e porte do rio). Pode filtrar por empreendimento e classe.',
            inputSchema: {
                indicador: z.enum(['risco', 'rusle', 'solapamento']).describe('risco (modelo da Fase 7: probabilidade de erosao, percentil na linha e motivos), rusle (erosao laminar/sulcos pela chuva) ou solapamento (erosao de margem de curso d\'agua)'),
                empreendimento: z.string().min(2).max(20).optional().describe('Sigla; sem ela, todas as linhas'),
                classe: z.enum(RUSLE_CLASSES).optional().describe('So torres desta classe'),
                limite: z.number().int().min(1).max(200).optional().describe('Quantidade (padrao 30)'),
            },
            async handler({ indicador, empreendimento, classe, limite = 30 }) {
                const rows = await mcpReadRepository.listCriticalTowers({ projectId: empreendimento || null, indicador, classe: classe || null, limite });
                return {
                    indicador,
                    torres: rows.map((r) => ({
                        empreendimento: r.project_id,
                        torre: r.tower_number,
                        latitude: num(r.latitude),
                        longitude: num(r.longitude),
                        classe: r.classe,
                        ...(indicador === 'risco' ? {
                            probabilidade: num(r.probabilidade),
                            percentilNaLinha: num(r.percentil_linha),
                            motivos: r.motivos || [],
                            modelo: r.model_version,
                        } : {}),
                        ...(indicador === 'solapamento'
                            ? { motivo: r.motivo, distanciaM: num(r.distancia_m), strahler: num(r.strahler), curso: r.curso || null }
                            : {}),
                        ...(indicador === 'rusle'
                            ? { indice: num(r.indice), uso: r.uso, declividadeGraus: num(r.declividade) }
                            : {}),
                    })),
                };
            },
        },
        {
            name: 'gm_validacao_rusle',
            description: 'Validacao do indice RUSLE contra as torres vistoriadas (erosao marcada em vistoria ou cadastrada): AUC geral e dentro do empreendimento de cada fator e taxa de erosao por classe.',
            inputSchema: {},
            async handler() {
                return summarizeRusleValidation(await towerEnvironmentRepository.listForRusleValidation());
            },
        },
        {
            name: 'gm_pendencias_cadastro',
            description: 'Pendencias de cadastro e de dados: empreendimentos com menos da metade das torres declaradas, torres sem meio fisico, sem MapBiomas e sem RUSLE (por empreendimento).',
            inputSchema: {},
            async handler() {
                const row = await mcpReadRepository.getRegistrationGaps();
                return {
                    empreendimentosIncompletos: row.incompletos || [],
                    torresSemMeioFisico: row.sem_meio_fisico || {},
                    torresSemMapbiomas: row.sem_mapbiomas || {},
                    torresSemRusle: row.sem_rusle || {},
                };
            },
        },
        {
            name: 'gm_erosoes',
            description: 'Erosoes cadastradas no GeoMonitor, com torre, status, criticidade, tipos de feicao e coordenada. Filtros opcionais.',
            inputSchema: {
                empreendimento: z.string().min(2).max(20).optional(),
                tipo: z.enum(['laminar', 'sulco', 'ravina', 'vocoroca', 'movimento_massa']).optional().describe('Tipo de feicao'),
                status: z.string().max(30).optional().describe('Ex.: Ativo'),
                limite: z.number().int().min(1).max(500).optional().describe('Padrao 100'),
            },
            async handler({ empreendimento, tipo, status, limite = 100 }) {
                const rows = await mcpReadRepository.listErosions({ projectId: empreendimento || null, tipo: tipo || null, status: status || null, limite });
                return {
                    erosoes: rows.map((r) => ({
                        id: r.id,
                        empreendimento: r.project_id,
                        torre: r.torre,
                        status: r.status,
                        criticidade: r.criticidade,
                        tiposFeicao: r.tipos_feicao || [],
                        localTipo: r.local_tipo,
                        latitude: num(r.latitude),
                        longitude: num(r.longitude),
                        atualizadaEm: r.updated_at,
                    })),
                };
            },
        },
    ];
}

module.exports = { buildTools, summarizeEnvironment, withTimeout };
