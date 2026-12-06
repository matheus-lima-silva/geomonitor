// Busca do poligono de solo/erodibilidade pelo ponto: a condicao precisa usar o
// indice pela caixa e decidir em geometry. Em geography, linhas ao lado de
// reservatorios (poligonos com centenas de milhares de vertices) estouravam o
// statement_timeout do pool.
const mockQuery = jest.fn();
jest.mock('../data/postgresStore', () => ({ query: mockQuery, connect: jest.fn() }));

const { pointInPolygonSql } = require('../utils/pointInPolygonSql');
const towerEnvironmentRepository = require('../repositories/towerEnvironmentRepository');
const mcpReadRepository = require('../repositories/mcpReadRepository');

const squash = (sql) => String(sql).replace(/\s+/g, ' ');
// ST_Intersects recebendo a coluna geography crua (sem ::geometry) e o padrao lento.
const SLOW_GEOGRAPHY = /ST_Intersects\(\s*(ip|ee)\.geom\s*,/;

beforeEach(() => mockQuery.mockReset());

describe('pointInPolygonSql', () => {
    it('filtra pela caixa em geography e decide o ponto-em-poligono em geometry', () => {
        expect(pointInPolygonSql('ip.geom', 'te.longitude', 'te.latitude')).toBe(
            'ip.geom && ST_SetSRID(ST_MakePoint(te.longitude, te.latitude), 4326)::geography'
            + ' AND ST_Intersects(ip.geom::geometry, ST_SetSRID(ST_MakePoint(te.longitude, te.latitude), 4326))',
        );
    });

    it('aceita parametros posicionais, longitude antes da latitude', () => {
        const sql = pointInPolygonSql('ee.geom', '$2', '$1');
        expect(sql).toContain('ST_MakePoint($2, $1)');
        expect(sql).not.toMatch(SLOW_GEOGRAPHY);
    });
});

describe('towerEnvironmentRepository.listForSoilErosion', () => {
    it('busca solo e erodibilidade pela condicao rapida, por empreendimento', async () => {
        const rows = [{ project_id: 'FURITU', tower_number: '1', simbolo: 'LVd1', k_solos: 0.02 }];
        mockQuery.mockResolvedValueOnce({ rows });

        await expect(towerEnvironmentRepository.listForSoilErosion(['FURITU'])).resolves.toEqual(rows);

        expect(mockQuery).toHaveBeenCalledTimes(1);
        const [sql, params] = mockQuery.mock.calls[0];
        const text = squash(sql);
        expect(params).toEqual([['FURITU']]);
        expect(text).toContain(`FROM ibge_pedologia ip WHERE ${pointInPolygonSql('ip.geom', 'te.longitude', 'te.latitude')} LIMIT 1`);
        expect(text).toContain(`FROM embrapa_erodibilidade ee WHERE ${pointInPolygonSql('ee.geom', 'te.longitude', 'te.latitude')} LIMIT 1`);
        expect(text).not.toMatch(SLOW_GEOGRAPHY);
        expect(text).toContain('WHERE te.project_id = ANY($1::text[])');
    });
});

describe('mcpReadRepository.getPointContext', () => {
    it('usa a mesma condicao para o solo e o K do ponto consultado', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [{ coberto: true }] });

        await expect(mcpReadRepository.getPointContext(-20.66, -46.32, 300)).resolves.toEqual({ coberto: true });

        const [sql, params] = mockQuery.mock.calls[0];
        const text = squash(sql);
        expect(params).toEqual([-20.66, -46.32, 300]);
        expect(text).toContain(`FROM ibge_pedologia ip WHERE ${pointInPolygonSql('ip.geom', '$2', '$1')} LIMIT 1`);
        expect(text).toContain(`FROM embrapa_erodibilidade ee WHERE ${pointInPolygonSql('ee.geom', '$2', '$1')} LIMIT 1`);
        expect(text).not.toMatch(SLOW_GEOGRAPHY);
    });
});
