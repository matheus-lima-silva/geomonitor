// Condicao SQL de "ponto dentro do poligono" para as tabelas de referencia em
// geography (ibge_pedologia, embrapa_erodibilidade).
//
// ST_Intersects(geography, geography) fica lento demais quando o poligono e
// grande: os reservatorios (Furnas, Itaipu...) chegam a 300 mil vertices e uma
// linha inteira de torres ao lado deles estourava o statement_timeout (medido em
// 2026-12-06: FURITU, 502 torres, mais de 2 min; com a forma abaixo, 6 s e o
// mesmo resultado). A condicao usa o indice GIST pela caixa (&&) e decide o
// ponto-em-poligono em geometry (planar). Em lon/lat a diferenca para o calculo
// geodesico so apareceria em arestas de dezenas de quilometros, que estes
// mapas nao tem.

/**
 * @param {string} geomColumn  coluna geography do poligono (ex.: 'ip.geom')
 * @param {string} lonSql      expressao SQL da longitude (coluna ou parametro)
 * @param {string} latSql      expressao SQL da latitude
 * @returns {string} condicao para usar em WHERE
 */
function pointInPolygonSql(geomColumn, lonSql, latSql) {
    const point = `ST_SetSRID(ST_MakePoint(${lonSql}, ${latSql}), 4326)`;
    return `${geomColumn} && ${point}::geography AND ST_Intersects(${geomColumn}::geometry, ${point})`;
}

module.exports = { pointInPolygonSql };
