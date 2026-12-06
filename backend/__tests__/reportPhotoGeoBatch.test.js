// Fase C dos circuitos: recalculo em lote das distancias quando o tracado muda e
// fotos mais perto de torre de outro empreendimento (aviso de circuito vizinho).
const mockQuery = jest.fn();
jest.mock('../data/postgresStore', () => ({ query: mockQuery, connect: jest.fn() }));
jest.mock('../repositories/reportDefaultsRepository', () => ({ getByProjectId: jest.fn(async () => null) }));

const repo = require('../repositories/reportPhotoRepository');

beforeEach(() => mockQuery.mockReset());

describe('reportPhotoRepository.recomputeDistancesByProject', () => {
    it('atualiza so as fotos com GPS, sem override manual e cujo valor mudou', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 7 });
        const result = await repo.recomputeDistancesByProject('adritu', { faixaBufferM: 150, towerRadiusM: 25 });

        expect(result).toEqual({ updated: 7 });
        expect(mockQuery).toHaveBeenCalledTimes(1);
        const [sql, params] = mockQuery.mock.calls[0];
        expect(params).toEqual(['ADRITU', 150, 25]);
        expect(sql).toContain('UPDATE report_photos rp SET');
        expect(sql).toContain('JOIN project_geometries pg ON pg.project_id = p.project_id');
        expect(sql).toContain('p.geom IS NOT NULL');
        expect(sql).toContain('p.manual_override = false');
        expect(sql).toContain('IS DISTINCT FROM');
        // copia do payload acompanha a coluna
        expect(sql).toContain("'distanceToTowerM', d.tower_m");
        // a ordem da listagem desempata por updated_at: o recalculo nao pode mexer nele
        expect(sql).not.toMatch(/updated_at\s*=/);
    });

    it('sem faixa e raio do projeto usa os padroes', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
        await repo.recomputeDistancesByProject('P1');
        expect(mockQuery.mock.calls[0][1]).toEqual(['P1', 200, 30]);
    });

    it('dryRun so conta, sem UPDATE', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [{ total: 3 }] });
        const result = await repo.recomputeDistancesByProject('P1', { dryRun: true });
        expect(result).toEqual({ updated: 3 });
        const [sql] = mockQuery.mock.calls[0];
        expect(sql).not.toContain('UPDATE report_photos');
        expect(sql).toContain('COUNT(*)');
    });

    it('sem projeto nao toca o banco', async () => {
        expect(await repo.recomputeDistancesByProject('')).toEqual({ updated: 0 });
        expect(mockQuery).not.toHaveBeenCalled();
    });
});

describe('reportPhotoRepository.listCloserToOtherProject', () => {
    it('devolve as fotos com o empreendimento e a torre vizinha', async () => {
        mockQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: 'F1', tower_id: '207', project_id: 'ADRITU', own_distance_m: '41.5',
                    other_project_id: 'ADRITU2', other_distance_m: '6.2',
                    other_project_name: 'Adrianopolis - Itutinga 2', other_tower_number: '207',
                },
                {
                    id: 'F2', tower_id: null, project_id: 'ADRITU', own_distance_m: null,
                    other_project_id: 'ADRITU2', other_distance_m: 12, other_project_name: null, other_tower_number: null,
                },
            ],
        });
        const photos = await repo.listCloserToOtherProject('WS-1', { radiusM: 25, factor: 2 });

        const [sql, params] = mockQuery.mock.calls[0];
        expect(params).toEqual(['WS-1', 25, 2]);
        expect(sql).toContain('c.project_id <> rp.project_id');
        expect(sql).toContain('deleted_at IS NULL');
        expect(sql).toContain('archived_at IS NULL');
        expect(sql).toContain('n.dist * $3 <= ST_Distance(rp.geom, own.towers)');
        expect(photos).toEqual([
            {
                photoId: 'F1', towerId: '207', projectId: 'ADRITU', ownDistanceM: 41.5,
                other: { projectId: 'ADRITU2', nome: 'Adrianopolis - Itutinga 2', towerNumber: '207', distanceM: 6.2 },
            },
            {
                photoId: 'F2', towerId: '', projectId: 'ADRITU', ownDistanceM: null,
                other: { projectId: 'ADRITU2', nome: '', towerNumber: '', distanceM: 12 },
            },
        ]);
    });

    it('sem raio e fator usa o raio de torre padrao e o fator 2', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [] });
        expect(await repo.listCloserToOtherProject('WS-1')).toEqual([]);
        expect(mockQuery.mock.calls[0][1]).toEqual(['WS-1', 30, 2]);
    });

    it('sem workspace nao toca o banco', async () => {
        expect(await repo.listCloserToOtherProject('')).toEqual([]);
        expect(mockQuery).not.toHaveBeenCalled();
    });
});
