-- Fase 3 (docs/plans/erosao-acessos-geodados.md): trechos de drenagem da Base
-- Hidrografica Ottocodificada Multiescalas 6 da ANA (BHO 6, SNIRH), recortados na
-- area das torres (osm_road_loads). Usada para a distancia da torre a drenagem,
-- a ordem de Strahler e a densidade de drenagem por torre. Dado de referencia,
-- sem FK. Carga: ogr2ogr (imagem GDAL) com recorte + psql, ver plano.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS ana_drenagem (
    cotrecho          BIGINT PRIMARY KEY,
    cocursodag        TEXT,
    nome              TEXT,
    strahler          INTEGER,
    area_montante_km2 DOUBLE PRECISION,
    comprimento_km    DOUBLE PRECISION,
    dominialidade     TEXT,
    versao            TEXT,
    geom              geography(MultiLineString, 4326) NOT NULL,
    loaded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ana_drenagem_geom ON ana_drenagem USING GIST (geom);
