-- 011 · Clima mensual completo para todos los municipios.
-- Solo unos 400 municipios tienen una estación del IDEAM con lluvia, y ninguna publica historia abierta de temperatura.
-- fact_clima_mensual sigue siendo la medición por estación; esta tabla es la estimación para la cabecera de cada
-- municipio. Método y error medido: docs/alpa/datos.md.

ALTER TABLE dim_municipio ADD COLUMN IF NOT EXISTS altitud_msnm DOUBLE PRECISION;
COMMENT ON COLUMN dim_municipio.altitud_msnm IS 'Altitud de la cabecera (Copernicus DEM, 90 m)';

CREATE TABLE IF NOT EXISTS fact_clima_municipio (
    id_municipio            CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_tiempo               INT     NOT NULL REFERENCES dim_tiempo(id_tiempo),
    precipitacion_mm        DOUBLE PRECISION NOT NULL CHECK (precipitacion_mm >= 0),
    precipitacion_normal_mm DOUBLE PRECISION NOT NULL,
    spi_3                   DOUBLE PRECISION NOT NULL,
    clase_spi               VARCHAR(30)      NOT NULL,
    percentil_lluvia_3m     DOUBLE PRECISION NOT NULL CHECK (percentil_lluvia_3m BETWEEN 0 AND 100),
    temperatura_media_c     DOUBLE PRECISION NOT NULL,
    temperatura_max_c       DOUBLE PRECISION NOT NULL,
    temperatura_min_c       DOUBLE PRECISION NOT NULL,
    anomalia_temperatura_c  DOUBLE PRECISION NOT NULL,
    humedad_relativa_pct    DOUBLE PRECISION NOT NULL CHECK (humedad_relativa_pct BETWEEN 0 AND 100),
    brillo_solar_horas_dia  DOUBLE PRECISION NOT NULL CHECK (brillo_solar_horas_dia BETWEEN 0 AND 24),
    PRIMARY KEY (id_municipio, id_tiempo),
    CHECK (temperatura_min_c <= temperatura_media_c AND temperatura_media_c <= temperatura_max_c)
);
CREATE INDEX IF NOT EXISTS idx_fact_clima_municipio_tiempo ON fact_clima_municipio(id_tiempo);

COMMENT ON TABLE  fact_clima_municipio IS 'Clima mensual estimado en la cabecera de cada municipio (CHIRPS v3, NASA POWER y normales del IDEAM)';
COMMENT ON COLUMN fact_clima_municipio.precipitacion_normal_mm IS 'Lluvia promedio de ese mes entre 1991 y 2020';
COMMENT ON COLUMN fact_clima_municipio.spi_3 IS 'Índice Estandarizado de Precipitación de tres meses: por debajo de -1 hay sequía';
COMMENT ON COLUMN fact_clima_municipio.clase_spi IS 'Clase del SPI según la Organización Meteorológica Mundial';
COMMENT ON COLUMN fact_clima_municipio.percentil_lluvia_3m IS 'De cada 100 años normales, en cuántos llueve eso o menos en los mismos tres meses';
COMMENT ON COLUMN fact_clima_municipio.anomalia_temperatura_c IS 'Diferencia con la temperatura normal de ese mes (1991-2020)';

-- La historia de temperatura, humedad y brillo solar de las estaciones nunca fue una medición: la única fuente abierta
-- conserva unas horas. Lo que haya en esas columnas, antes o ahora, es una estimación y queda marcado.
ALTER TABLE fact_clima_mensual ADD COLUMN IF NOT EXISTS temperatura_estimada BOOLEAN NOT NULL DEFAULT TRUE;
COMMENT ON COLUMN fact_clima_mensual.precipitacion_mm IS 'Lluvia medida por la estación';
COMMENT ON COLUMN fact_clima_mensual.temperatura_estimada IS 'TRUE: temperatura, humedad y brillo solar son estimados para la ubicación de la estación, no medidos';
