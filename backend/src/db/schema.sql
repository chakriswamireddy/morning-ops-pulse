CREATE TABLE IF NOT EXISTS service_usage_daily (
  recorded_date      DATE NOT NULL,
  service_name       TEXT NOT NULL,
  region             TEXT NOT NULL,
  requests           BIGINT,
  errors             BIGINT,
  p95_ms             INTEGER,
  cost_usd           NUMERIC(12, 4),
  data_quality_flags TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (recorded_date, service_name, region)
);

CREATE INDEX IF NOT EXISTS idx_usage_date_service
  ON service_usage_daily (recorded_date, service_name);

CREATE TABLE IF NOT EXISTS ingestion_audit (
  id                 SERIAL PRIMARY KEY,
  raw_row_count      INTEGER NOT NULL,
  loaded_row_count   INTEGER NOT NULL,
  dropped_row_count  INTEGER NOT NULL,
  flagged_row_count  INTEGER NOT NULL,
  notes              JSONB NOT NULL,
  ingested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
