-- 006 · Alinea la base desplegada con el esquema del repositorio. Solo agrega: no borra ni cambia datos.

ALTER TABLE dim_tiempo              ADD COLUMN IF NOT EXISTS es_cierre_anual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE fact_clima_mensual      ADD COLUMN IF NOT EXISTS humedad_relativa_pct DOUBLE PRECISION;
ALTER TABLE fact_clima_mensual      ADD COLUMN IF NOT EXISTS brillo_solar_horas_dia DOUBLE PRECISION;
ALTER TABLE fact_precios_mayoristas ADD COLUMN IF NOT EXISTS volumen_abastecimiento_ton DOUBLE PRECISION;
ALTER TABLE fact_precios_insumos    ADD COLUMN IF NOT EXISTS unidad_medida VARCHAR(50);
ALTER TABLE fact_precios_insumos    ADD COLUMN IF NOT EXISTS fuente_origen VARCHAR(100);
ALTER TABLE fact_precios_insumos    ALTER COLUMN unidad_medida TYPE VARCHAR(50);
ALTER TABLE fact_censo_agropecuario ADD COLUMN IF NOT EXISTS area_agropecuaria_ha DOUBLE PRECISION;

-- Columnas y tabla que los entrenadores creaban al ejecutarse. El rol de carga no puede crear objetos.
ALTER TABLE pred_rendimiento ADD COLUMN IF NOT EXISTS shap_top JSONB;
ALTER TABLE pred_rendimiento ADD COLUMN IF NOT EXISTS es_anomalia BOOLEAN DEFAULT FALSE;
ALTER TABLE pred_rendimiento ADD COLUMN IF NOT EXISTS anomalia_score NUMERIC;

CREATE TABLE IF NOT EXISTS pred_clima_forecast (
    id                SERIAL PRIMARY KEY,
    id_municipio      CHAR(5) NOT NULL,
    fecha             DATE NOT NULL,
    horizonte_meses   SMALLINT NOT NULL,
    precipitacion_mm  DOUBLE PRECISION,
    temperatura_med_c DOUBLE PRECISION,
    metodo            VARCHAR(50) NOT NULL DEFAULT 'holt_winters',
    fecha_calculo     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_municipio, fecha, horizonte_meses)
);

CREATE INDEX IF NOT EXISTS idx_fact_clima_id_tiempo    ON fact_clima_mensual(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_clima_id_municipio ON fact_clima_mensual(id_municipio);
CREATE INDEX IF NOT EXISTS idx_fact_clima_mun_tiempo   ON fact_clima_mensual(id_municipio, id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_tiempo     ON fact_produccion_agricola(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_municipio  ON fact_produccion_agricola(id_municipio);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_cultivo    ON fact_produccion_agricola(id_cultivo);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_tiempo  ON fact_precios_mayoristas(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_central ON fact_precios_mayoristas(id_central);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_cultivo ON fact_precios_mayoristas(id_cultivo);
