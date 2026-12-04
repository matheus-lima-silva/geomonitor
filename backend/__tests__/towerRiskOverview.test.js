// Visao de todas as linhas (towerRiskRepository.overview): ordenacao das linhas
// pela fracao de torres em risco alto, top e pontos compactos para o mapa.
jest.mock('../data/postgresStore', () => ({ query: jest.fn() }));

const postgresStore = require('../data/postgresStore');
const { overview } = require('../repositories/towerRiskRepository');

describe('towerRiskRepository.overview', () => {
    beforeEach(() => postgresStore.query.mockReset());

    it('ordena as linhas por risco alto, limita o top e compacta os pontos', async () => {
        postgresStore.query.mockImplementation(async (sql, params) => {
            if (sql.includes('GROUP BY r.project_id')) {
                return {
                    rows: [
                        { project_id: 'A', nome: 'Linha A', com_risco: 10, baixa: 9, moderada: 0, alta: 1, muito_alta: 0, prob_media: '0.08', prob_max: '0.22', erosoes: 0 },
                        { project_id: 'B', nome: null, com_risco: 4, baixa: 1, moderada: 1, alta: 1, muito_alta: 1, prob_media: '0.2', prob_max: '0.41', erosoes: 3 },
                    ],
                };
            }
            if (sql.includes('LIMIT $1')) {
                expect(params).toEqual([200]);
                return { rows: [{ project_id: 'B', nome: null, tower_number: '7', probabilidade: '0.41', classe: 'muito_alta', percentil_linha: 100, motivos: null }] };
            }
            return { rows: [{ project_id: 'B', tower_number: '7', latitude: '-21.5', longitude: '-47.1', probabilidade: '0.41234', classe: 'muito_alta' }] };
        });
        const out = await overview({ topLimit: 999 });
        expect(out.projects.map((p) => p.projectId)).toEqual(['B', 'A']);
        expect(out.projects[0]).toMatchObject({ nome: 'B', altas: 2, pctAltas: 0.5, probMax: 0.41, erosoes: 3 });
        expect(out.projects[1].pctAltas).toBeCloseTo(0.1);
        expect(out.top[0]).toEqual({ projectId: 'B', nome: 'B', towerNumber: '7', probabilidade: 0.41, classe: 'muito_alta', percentilLinha: 100, motivos: [] });
        expect(out.points).toEqual([['B', '7', -21.5, -47.1, 0.412, 'muito_alta']]);
    });
});
