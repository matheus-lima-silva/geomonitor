const {
    buildRainAlerts, cellOf, dynamicRisk, intensity, summarizeRain, todayInSaoPaulo,
} = require('../utils/rainEvents');

const day = (date, mm) => ({ date, mm });

describe('rainEvents', () => {
    it('cellOf usa grade de 0,25 grau com id estavel e centro da celula', () => {
        expect(cellOf(-22.74, -45.04)).toEqual({ cellId: '-91:-181', latitude: -22.625, longitude: -45.125 });
        expect(cellOf(-22.51, -45.01).cellId).toBe('-91:-181');
        expect(cellOf(null, 1)).toBeNull();
    });

    it('intensity aplica os limiares de 24 h e 72 h', () => {
        expect(intensity(55, 60)).toBe('forte');
        expect(intensity(20, 85)).toBe('forte');
        expect(intensity(35, 40)).toBe('moderado');
        expect(intensity(10, 52)).toBe('moderado');
        expect(intensity(29, 49)).toBeNull();
    });

    it('summarizeRain separa observado e previsao e acha a janela de 72 h', () => {
        const days = [
            day('2026-11-27', 0), day('2026-11-28', 30), day('2026-11-29', 25), day('2026-11-30', 30),
            day('2026-12-01', 2), day('2026-12-02', 0), day('2026-12-03', 1), day('2026-12-04', 0),
            day('2026-12-05', 40), day('2026-12-06', 15), day('2026-12-07', null),
        ];
        const r = summarizeRain(days, '2026-12-04');
        expect(r.dias).toBe(7); // 11-28 a 12-04
        expect(r.max24h).toBe(30);
        expect(r.max72h).toBe(85);
        expect(r.dataEvento).toBe('2026-11-30');
        expect(r.evento).toBe('forte');
        expect(r.total7d).toBe(88);
        expect(r.previsao24h).toBe(40);
        expect(r.previsao72h).toBe(55);
        expect(r.previsao).toBe('moderado');
    });

    it('summarizeRain sem chuva nao gera evento', () => {
        const r = summarizeRain([day('2026-12-03', 0), day('2026-12-04', 0)], '2026-12-04');
        expect(r).toMatchObject({ max24h: 0, max72h: 0, dataEvento: null, evento: null, previsao: null });
    });

    it('dynamicRisk cruza a classe da torre com a intensidade', () => {
        expect(dynamicRisk('muito_alta', { evento: 'moderado', previsao: null })).toEqual({ nivel: 'vistoriar', previsto: null });
        expect(dynamicRisk('alta', { evento: 'moderado', previsao: 'forte' })).toEqual({ nivel: 'atencao', previsto: 'vistoriar' });
        expect(dynamicRisk('moderada', { evento: 'forte' }).nivel).toBe('atencao');
        expect(dynamicRisk('baixa', { evento: 'forte' }).nivel).toBeNull();
        expect(dynamicRisk('alta', null)).toEqual({ nivel: null, previsto: null });
    });

    it('todayInSaoPaulo usa o fuso de Sao Paulo', () => {
        expect(todayInSaoPaulo(new Date('2026-12-05T02:00:00Z'))).toBe('2026-12-04');
        expect(todayInSaoPaulo(new Date('2026-12-05T04:00:00Z'))).toBe('2026-12-05');
    });

    describe('buildRainAlerts', () => {
        const cells = [
            { cellId: 'a', days: [day('2026-12-02', 60), day('2026-12-03', 5), day('2026-12-04', 0)] },
            { cellId: 'b', days: [day('2026-12-04', 2), day('2026-12-05', 35)] },
        ];
        const towers = [
            { projectId: 'ARAPCA', towerNumber: '1', probabilidade: 0.35, classe: 'muito_alta', cellId: 'a' },
            { projectId: 'ARAPCA', towerNumber: '2', probabilidade: 0.15, classe: 'moderada', cellId: 'a' },
            { projectId: 'ARAPCA', towerNumber: '3', probabilidade: 0.05, classe: 'baixa', cellId: 'a' },
            { projectId: 'BFLCHP', towerNumber: '9', probabilidade: 0.25, classe: 'alta', cellId: 'b' },
            { projectId: 'BFLCHP', towerNumber: '10', probabilidade: 0.4, classe: 'muito_alta', cellId: 'zz' },
        ];
        const names = new Map([['ARAPCA', 'Aparecida'], ['BFLCHP', 'Baixada']]);

        it('so as torres com alerta, em ordem de nivel, com resumo por linha', () => {
            const r = buildRainAlerts({ towers, cells, names, today: '2026-12-04' });
            expect(r.resumo).toEqual({ vistoriar: 1, atencao: 1, previstos: 1, semChuva: 1 });
            expect(r.towers.map((t) => [t.towerNumber, t.nivel, t.previsto])).toEqual([
                ['1', 'vistoriar', null], ['2', 'atencao', null], ['9', null, 'atencao'],
            ]);
            expect(r.towers[0].chuva).toMatchObject({ max24h: 60, max72h: 65, dataEvento: '2026-12-03', evento: 'forte' });
            expect(r.projects.map((p) => p.projectId)).toEqual(['ARAPCA', 'BFLCHP']);
            expect(r.projects[0]).toMatchObject({ nome: 'Aparecida', torres: 3, vistoriar: 1, atencao: 1, maxChuva72h: 65 });
            expect(r.projects[1]).toMatchObject({ previstos: 1, maxPrevisao72h: 35 });
        });

        it('com allTowers devolve todas as torres da linha, inclusive sem chuva', () => {
            const r = buildRainAlerts({ towers: towers.filter((t) => t.projectId === 'BFLCHP'), cells, names, today: '2026-12-04', allTowers: true });
            expect(r.towers.map((t) => t.towerNumber)).toEqual(['9', '10']);
            expect(r.towers[1].chuva).toBeNull();
            expect(r.projects).toHaveLength(1);
        });

        it('limita a lista sem allTowers', () => {
            const r = buildRainAlerts({ towers, cells, names, today: '2026-12-04', limit: 1 });
            expect(r.towers).toHaveLength(1);
            expect(r.totalTowers).toBe(3);
        });
    });
});
