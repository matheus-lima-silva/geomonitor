// Drenagem por torre a partir da BHO 6 da ANA (tabela ana_drenagem, Fase 3,
// docs/plans/erosao-acessos-geodados.md). A consulta espacial fica em
// towerEnvironmentRepository.listForDrainage; aqui so a montagem do payload.

const RAIO_DENSIDADE_M = 500;

const ANA_SOURCE = {
    nome: 'Base Hidrografica Ottocodificada Multiescalas 6 (BHO 6), ANA/SNIRH',
    produto: 'geoft_bho_trecho_drenagem.gpkg',
    url: 'https://metadados.snirh.gov.br/geonetwork/srv/api/records/32e309da-a8c1-443f-90ac-0cd79ce6a33d',
};

/** Classe de proximidade da drenagem mais proxima (metros). */
function drainageProximityClass(distanciaM) {
    if (!Number.isFinite(distanciaM)) return null;
    if (distanciaM < 50) return 'muito_proxima';
    if (distanciaM < 150) return 'proxima';
    if (distanciaM < 500) return 'media';
    return 'distante';
}

// Rio "de porte": mais vazao e mais forca para escavar a margem.
const STRAHLER_PORTE = 3;
const AREA_PORTE_KM2 = 10;

/**
 * Risco de solapamento de margem (erosao fluvial, fora da RUSLE) pela distancia
 * ao curso d'agua mais proximo e pelo porte dele. A BHO vem de cartografia
 * 1:50.000 a 1:250.000 (erro de posicao de dezenas de metros): e indicativo.
 * @returns {{ classe: 'baixa'|'moderada'|'alta'|'muito_alta', motivo: string } | null}
 */
function bankErosionRisk({ distanciaM, strahler, areaMontanteKm2 } = {}) {
    if (!Number.isFinite(distanciaM)) return null;
    const porte = (Number.isFinite(strahler) && strahler >= STRAHLER_PORTE)
        || (Number.isFinite(areaMontanteKm2) && areaMontanteKm2 >= AREA_PORTE_KM2);
    const rio = porte ? 'rio de porte' : 'curso pequeno';
    if (distanciaM < 50 && porte) return { classe: 'muito_alta', motivo: `${rio} a menos de 50 m` };
    if (distanciaM < 50) return { classe: 'alta', motivo: `${rio} a menos de 50 m` };
    if (distanciaM < 100 && porte) return { classe: 'alta', motivo: `${rio} a menos de 100 m` };
    if (distanciaM < 150) return { classe: 'moderada', motivo: `${rio} a menos de 150 m` };
    return { classe: 'baixa', motivo: "curso d'agua a 150 m ou mais" };
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/**
 * Linha da consulta -> payload.drenagem.
 * row: { distancia_m, strahler, area_montante_km2, nome, comprimento_raio_m }
 */
function summarizeDrainage(row, raioM = RAIO_DENSIDADE_M) {
    const distancia = num(row?.distancia_m);
    if (!Number.isFinite(distancia)) return null;
    const comprimento = num(row.comprimento_raio_m) || 0;
    const areaKm2 = (Math.PI * raioM * raioM) / 1e6;
    const area = num(row.area_montante_km2);
    const strahler = num(row.strahler);
    const areaMontanteKm2 = Number.isFinite(area) ? Math.round(area * 100) / 100 : null;
    return {
        distanciaM: Math.round(distancia),
        proximidade: drainageProximityClass(distancia),
        strahler,
        areaMontanteKm2,
        solapamento: bankErosionRisk({ distanciaM: distancia, strahler, areaMontanteKm2 }),
        nome: row.nome ? String(row.nome) : null,
        densidadeKmKm2: Math.round(((comprimento / 1000) / areaKm2) * 100) / 100,
        raioDensidadeM: raioM,
    };
}

module.exports = {
    ANA_SOURCE,
    bankErosionRisk,
    RAIO_DENSIDADE_M,
    drainageProximityClass,
    summarizeDrainage,
};
