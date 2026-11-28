const { drainageProximityClass, summarizeDrainage, RAIO_DENSIDADE_M } = require('../utils/drainage');

describe('drainageProximityClass', () => {
    it('classes por distancia', () => {
        expect(drainageProximityClass(10)).toBe('muito_proxima');
        expect(drainageProximityClass(50)).toBe('proxima');
        expect(drainageProximityClass(149.9)).toBe('proxima');
        expect(drainageProximityClass(300)).toBe('media');
        expect(drainageProximityClass(500)).toBe('distante');
        expect(drainageProximityClass(null)).toBeNull();
    });
});

describe('summarizeDrainage', () => {
    it('monta o payload com densidade em km/km2', () => {
        // 1.571 m de drenagem num circulo de 500 m (0,785 km2) = 2 km/km2
        const out = summarizeDrainage({
            distancia_m: '87.4', strahler: 2, area_montante_km2: '3.456', nome: 'Corrego do Pinto', comprimento_raio_m: 1570.8,
        });
        expect(out).toEqual({
            distanciaM: 87,
            proximidade: 'proxima',
            strahler: 2,
            areaMontanteKm2: 3.46,
            nome: 'Corrego do Pinto',
            densidadeKmKm2: 2,
            raioDensidadeM: RAIO_DENSIDADE_M,
        });
    });

    it('sem trecho proximo devolve null; sem drenagem no raio, densidade 0', () => {
        expect(summarizeDrainage({ distancia_m: null })).toBeNull();
        expect(summarizeDrainage(null)).toBeNull();
        const out = summarizeDrainage({ distancia_m: 900, strahler: null, area_montante_km2: null, nome: '', comprimento_raio_m: null });
        expect(out.densidadeKmKm2).toBe(0);
        expect(out.proximidade).toBe('distante');
        expect(out.nome).toBeNull();
        expect(out.areaMontanteKm2).toBeNull();
    });
});
