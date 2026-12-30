-- Alpa · Esquema base (modelo estrella, PostgreSQL)
--
-- Equivale a una base con las migraciones 000, 001 y 002 aplicadas. Lo usa `python -m load.migrate`
-- solo cuando la base está vacía; después aplica las migraciones siguientes.
--
-- No se edita para cambiar una base existente: cada cambio va en load/migrations/NNN_nombre.sql.
-- Las vistas de Power BI están en load/migrations/R__1_vistas.sql y los permisos en R__2_permisos.sql.

-- ── Dimensiones ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS dim_region_natural (
    id_region     SERIAL PRIMARY KEY,
    nombre_region VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS dim_municipio (
    id_municipio        CHAR(5) PRIMARY KEY,        -- código DIVIPOLA, 5 dígitos
    nombre_municipio    VARCHAR(100) NOT NULL,
    id_departamento     CHAR(2) NOT NULL,
    nombre_departamento VARCHAR(100) NOT NULL,
    id_region           INT REFERENCES dim_region_natural(id_region),
    latitud_centroide   DOUBLE PRECISION,           -- NULL si la fuente no la trae; nunca 0
    longitud_centroide  DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS dim_tiempo (
    id_tiempo       SERIAL PRIMARY KEY,
    fecha           DATE NOT NULL UNIQUE,           -- primer día del mes
    anio            SMALLINT NOT NULL,
    mes             SMALLINT NOT NULL,
    trimestre       SMALLINT NOT NULL,
    semestre        CHAR(1) NOT NULL CHECK (semestre IN ('A','B')),
    nombre_mes      VARCHAR(20) NOT NULL,
    es_anio_nino    BOOLEAN NOT NULL DEFAULT FALSE,
    es_cierre_anual BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS dim_cultivo (
    id_cultivo         SERIAL PRIMARY KEY,
    nombre_cultivo     VARCHAR(100) NOT NULL,
    nombre_normalizado VARCHAR(100) NOT NULL UNIQUE,
    tipo_ciclo         VARCHAR(20) CHECK (tipo_ciclo IN ('transitorio','permanente')),
    familia_botanica   VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS dim_estacion_ideam (
    id_estacion     VARCHAR(20) PRIMARY KEY,
    nombre_estacion VARCHAR(150),
    tipo_estacion   VARCHAR(50),
    latitud         DOUBLE PRECISION,
    longitud        DOUBLE PRECISION,
    altitud_msnm    DOUBLE PRECISION,
    id_municipio    CHAR(5) REFERENCES dim_municipio(id_municipio),
    estado_activa   BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS dim_central_abastos (
    id_central     SERIAL PRIMARY KEY,
    nombre_central VARCHAR(150) NOT NULL,
    ciudad         VARCHAR(100) NOT NULL,
    id_municipio   CHAR(5) REFERENCES dim_municipio(id_municipio),
    UNIQUE (nombre_central, ciudad)
);

-- ── Hechos ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fact_produccion_agricola (
    id                   SERIAL PRIMARY KEY,
    id_municipio         CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_cultivo           INT     NOT NULL REFERENCES dim_cultivo(id_cultivo),
    id_tiempo            INT     NOT NULL REFERENCES dim_tiempo(id_tiempo),
    area_sembrada_ha     DOUBLE PRECISION,
    area_cosechada_ha    DOUBLE PRECISION,
    produccion_total_ton DOUBLE PRECISION,
    rendimiento_t_ha     DOUBLE PRECISION,          -- producción ÷ área cosechada; NULL si no hubo cosecha
    fuente_origen        VARCHAR(50),
    UNIQUE (id_municipio, id_cultivo, id_tiempo)
);

CREATE TABLE IF NOT EXISTS fact_clima_mensual (
    id                     SERIAL PRIMARY KEY,
    id_estacion            VARCHAR(20) NOT NULL REFERENCES dim_estacion_ideam(id_estacion),
    id_municipio           CHAR(5)     NOT NULL REFERENCES dim_municipio(id_municipio),
    id_tiempo              INT         NOT NULL REFERENCES dim_tiempo(id_tiempo),
    precipitacion_mm       DOUBLE PRECISION,
    temperatura_media_c    DOUBLE PRECISION,
    temperatura_max_c      DOUBLE PRECISION,
    temperatura_min_c      DOUBLE PRECISION,
    humedad_relativa_pct   DOUBLE PRECISION,
    brillo_solar_horas_dia DOUBLE PRECISION,
    UNIQUE (id_estacion, id_tiempo)
);

CREATE TABLE IF NOT EXISTS fact_precios_mayoristas (
    id                         SERIAL PRIMARY KEY,
    id_central                 INT NOT NULL REFERENCES dim_central_abastos(id_central),
    id_cultivo                 INT NOT NULL REFERENCES dim_cultivo(id_cultivo),
    id_tiempo                  INT NOT NULL REFERENCES dim_tiempo(id_tiempo),
    precio_min_cop_kg          DOUBLE PRECISION,
    precio_max_cop_kg          DOUBLE PRECISION,
    precio_promedio_cop_kg     DOUBLE PRECISION,
    volumen_abastecimiento_ton DOUBLE PRECISION,
    UNIQUE (id_central, id_cultivo, id_tiempo)
);

CREATE TABLE IF NOT EXISTS fact_aptitud_suelo (
    id            SERIAL PRIMARY KEY,
    id_municipio  CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_cultivo    INT REFERENCES dim_cultivo(id_cultivo),
    clase_aptitud VARCHAR(20) CHECK (clase_aptitud IN ('alta','moderada','marginal','no_apta')),
    UNIQUE (id_municipio, id_cultivo)
);

CREATE TABLE IF NOT EXISTS fact_censo_agropecuario (
    id                            SERIAL PRIMARY KEY,
    id_municipio                  CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_tiempo                     INT REFERENCES dim_tiempo(id_tiempo),
    anio_censo                    SMALLINT NOT NULL,
    area_cultivos_permanentes_ha  DOUBLE PRECISION,
    area_cultivos_transitorios_ha DOUBLE PRECISION,
    area_agropecuaria_ha          DOUBLE PRECISION,
    UNIQUE (id_municipio, anio_censo),
    CONSTRAINT fact_censo_agropecuario_mun_tiempo_key UNIQUE (id_municipio, id_tiempo)
);

CREATE TABLE IF NOT EXISTS fact_alerta_enso (
    id            SERIAL PRIMARY KEY,
    id_tiempo     INT NOT NULL REFERENCES dim_tiempo(id_tiempo),
    id_region     INT NOT NULL REFERENCES dim_region_natural(id_region),
    fase_enso     VARCHAR(20),                      -- El Niño, La Niña, Neutro
    indice_oni    DOUBLE PRECISION,                 -- Oceanic Niño Index (NOAA), °C
    fuente_origen VARCHAR(100),
    es_sintetico  BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (id_tiempo, id_region)
);

CREATE TABLE IF NOT EXISTS fact_precios_insumos (
    id                SERIAL PRIMARY KEY,
    id_tiempo         INT NOT NULL REFERENCES dim_tiempo(id_tiempo),
    tipo_insumo       VARCHAR(50),
    nombre_insumo     VARCHAR(100),
    precio_cop_unidad DOUBLE PRECISION,
    unidad_medida     VARCHAR(50),
    id_region         INT REFERENCES dim_region_natural(id_region),
    fuente_origen     VARCHAR(100),
    es_sintetico      BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fact_precios_insumos_unique_region UNIQUE (id_tiempo, tipo_insumo, nombre_insumo, id_region)
);

-- ── Modelos ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS model_version (
    id_version          SERIAL PRIMARY KEY,
    nombre_modelo       VARCHAR(100) NOT NULL,
    fecha_entrenamiento TIMESTAMPTZ DEFAULT NOW(),
    metricas_json       JSONB,
    activo              BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS pred_rendimiento (
    id                           SERIAL PRIMARY KEY,
    id_municipio                 CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_cultivo                   INT     NOT NULL REFERENCES dim_cultivo(id_cultivo),
    id_tiempo                    INT     NOT NULL REFERENCES dim_tiempo(id_tiempo),
    rendimiento_predicho_t_ha    DOUBLE PRECISION,
    intervalo_confianza_inferior DOUBLE PRECISION,
    intervalo_confianza_superior DOUBLE PRECISION,
    id_version                   INT REFERENCES model_version(id_version),
    CONSTRAINT pred_rendimiento_unique_natural_key UNIQUE (id_municipio, id_cultivo, id_tiempo)
);

CREATE TABLE IF NOT EXISTS pred_alerta_climatica (
    id                   SERIAL PRIMARY KEY,
    id_municipio         CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_tiempo            INT     NOT NULL REFERENCES dim_tiempo(id_tiempo),
    nivel_riesgo         VARCHAR(10) CHECK (nivel_riesgo IN ('BAJO','MEDIO','ALTO')),
    tipo_evento          VARCHAR(30),
    score_probabilidad   DOUBLE PRECISION,
    descripcion_generada TEXT,
    activa               BOOLEAN DEFAULT TRUE,
    id_version           INT REFERENCES model_version(id_version),
    CONSTRAINT pred_alerta_climatica_unique_natural_key UNIQUE (id_municipio, id_tiempo)
);

-- ── Índices de claves foráneas (PostgreSQL no los crea solo) ────────

CREATE INDEX IF NOT EXISTS idx_fact_clima_id_tiempo    ON fact_clima_mensual(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_clima_id_municipio ON fact_clima_mensual(id_municipio);
CREATE INDEX IF NOT EXISTS idx_fact_clima_mun_tiempo   ON fact_clima_mensual(id_municipio, id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_tiempo     ON fact_produccion_agricola(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_municipio  ON fact_produccion_agricola(id_municipio);
CREATE INDEX IF NOT EXISTS idx_fact_prod_id_cultivo    ON fact_produccion_agricola(id_cultivo);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_tiempo  ON fact_precios_mayoristas(id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_central ON fact_precios_mayoristas(id_central);
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_cultivo ON fact_precios_mayoristas(id_cultivo);
