-- Modelo estatistico de risco de erosao por torre (Fase 7,
-- docs/plans/erosao-acessos-geodados.md). risk_models guarda cada treino
-- (modelo escolhido, coeficientes e metricas da validacao); tower_risk guarda a
-- probabilidade, a classe e os motivos por torre do modelo ativo. Sem FK: dado
-- derivado, refeito por scripts/trainTowerRisk.js (mesmo padrao de tower_environment).

CREATE TABLE IF NOT EXISTS risk_models (
    id          BIGSERIAL PRIMARY KEY,
    version     TEXT NOT NULL UNIQUE,
    escolhido   TEXT NOT NULL,
    model       JSONB NOT NULL,
    metrics     JSONB NOT NULL DEFAULT '{}'::jsonb,
    active      BOOLEAN NOT NULL DEFAULT false,
    trained_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_risk_models_active ON risk_models (active) WHERE active;

CREATE TABLE IF NOT EXISTS tower_risk (
    project_id      TEXT NOT NULL,
    tower_number    TEXT NOT NULL,
    model_version   TEXT NOT NULL,
    probabilidade   DOUBLE PRECISION NOT NULL,
    classe          TEXT NOT NULL,
    percentil_linha INTEGER,
    motivos         JSONB NOT NULL DEFAULT '[]'::jsonb,
    computed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, tower_number)
);

CREATE INDEX IF NOT EXISTS idx_tower_risk_prob ON tower_risk (probabilidade DESC);
