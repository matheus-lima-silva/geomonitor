-- Risco dinamico (Fase 8, docs/plans/erosao-acessos-geodados.md): chuva diaria
-- por celula de grade (0,25 grau) que contem torres, buscada no Open-Meteo
-- (7 dias observados + 3 de previsao). Sem FK e sem historico: e um retrato
-- recente, substituido a cada atualizacao (utils/rainRefresh.js). O alerta
-- "vistoriar apos evento" e calculado na leitura, cruzando com tower_risk.

CREATE TABLE IF NOT EXISTS rain_cells (
    cell_id     TEXT PRIMARY KEY,
    latitude    DOUBLE PRECISION NOT NULL,
    longitude   DOUBLE PRECISION NOT NULL,
    days        JSONB NOT NULL DEFAULT '[]'::jsonb,
    fetched_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rain_cells_fetched_at ON rain_cells (fetched_at);
