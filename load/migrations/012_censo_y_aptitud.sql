-- 012 · Áreas que sí publica el Censo Nacional Agropecuario 2014 y porcentajes de aptitud del suelo.

ALTER TABLE fact_censo_agropecuario
    ADD COLUMN IF NOT EXISTS area_total_ha           DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_bosques_ha         DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_no_agropecuaria_ha DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_otros_usos_ha      DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_pastos_ha          DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_rastrojo_ha        DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_agricola_ha        DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_infraestructura_ha DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_cultivos_ha        DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_descanso_ha        DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS area_barbecho_ha        DOUBLE PRECISION;

COMMENT ON COLUMN fact_censo_agropecuario.area_agricola_ha IS 'Cultivos, descanso y barbecho';
COMMENT ON COLUMN fact_censo_agropecuario.area_rastrojo_ha IS 'Tierra que se dejó de trabajar y se cubre de maleza';

-- El censo no separa permanentes y transitorios por municipio: extract_cna.py repartía el área en 60 % y 40 %.
-- Las columnas se retiran solo si están vacías o tienen exactamente ese reparto en todas las filas.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM fact_censo_agropecuario
        WHERE ABS(COALESCE(area_cultivos_permanentes_ha, 0) * 0.4 - COALESCE(area_cultivos_transitorios_ha, 0) * 0.6)
              > 0.001 * GREATEST(COALESCE(area_cultivos_permanentes_ha, 0), COALESCE(area_cultivos_transitorios_ha, 0), 1)
    ) THEN
        ALTER TABLE fact_censo_agropecuario
            DROP COLUMN area_cultivos_permanentes_ha,
            DROP COLUMN area_cultivos_transitorios_ha;
    END IF;
END $$;

ALTER TABLE fact_aptitud_suelo
    ADD COLUMN IF NOT EXISTS pct_alta            DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS pct_media           DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS pct_baja            DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS pct_no_apta         DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS pct_exclusion_legal DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS alcance             VARCHAR(100);

COMMENT ON COLUMN fact_aptitud_suelo.clase_aptitud IS 'Clase que ocupa más área del municipio (lo excluido por ley cuenta como no apto)';
COMMENT ON COLUMN fact_aptitud_suelo.alcance       IS 'Variedad o sistema que evalúa el mapa, por ejemplo arroz secano mecanizado';
COMMENT ON COLUMN fact_aptitud_suelo.pct_alta      IS 'Porcentaje del municipio con aptitud alta. Las cinco columnas pct_ suman 100';
