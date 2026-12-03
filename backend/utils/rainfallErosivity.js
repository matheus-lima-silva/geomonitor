// Fator R da RUSLE (erosividade da chuva) do REDB-BR (backend/geodata/REDBBR_Rfactor.tif,
// CC BY 4.0, grade de 0,16 grau). O arquivo e pequeno: e lido inteiro uma vez.

const fs = require('fs');
const path = require('path');

const R_TIF = path.resolve(__dirname, '..', 'geodata', 'REDBBR_Rfactor.tif');

/** Devolve (lon, lat) => R (MJ mm ha-1 h-1 ano-1) ou null fora da grade. */
async function loadRFactorSampler(file = R_TIF) {
    const { fromArrayBuffer } = await import('geotiff');
    const bytes = fs.readFileSync(file);
    const image = await (await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))).getImage();
    const [x0, , , y1] = image.getBoundingBox();
    const [rx, ry] = image.getResolution();
    const [values] = await image.readRasters();
    const width = image.getWidth();
    const height = image.getHeight();
    return (lon, lat) => {
        const px = Math.floor((lon - x0) / rx);
        const py = Math.floor((lat - y1) / ry);
        if (px < 0 || py < 0 || px >= width || py >= height) return null;
        const v = values[py * width + px];
        return Number.isFinite(v) && v > 0 && v < 1e6 ? v : null;
    };
}

let cached = null;
/** Mesmo amostrador, lido uma vez por processo (uso na API). */
function getRFactorSampler() {
    if (!cached) cached = loadRFactorSampler().catch((error) => { cached = null; throw error; });
    return cached;
}

module.exports = { R_TIF, loadRFactorSampler, getRFactorSampler };
