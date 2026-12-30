-- 013 · Precios mayoristas de cada día, su pronóstico a diez días hábiles y la bitácora de cargas.
-- fact_precios_mayoristas sigue siendo el resumen por mes. Los mercados son los mismos de dim_central_abastos.

ALTER TABLE dim_central_abastos
    ADD COLUMN IF NOT EXISTS id_departamento     CHAR(2),
    ADD COLUMN IF NOT EXISTS nombre_departamento VARCHAR(100);
UPDATE dim_central_abastos c SET id_departamento = m.id_departamento, nombre_departamento = m.nombre_departamento
FROM dim_municipio m
WHERE m.id_municipio = c.id_municipio;
COMMENT ON COLUMN dim_central_abastos.nombre_departamento IS 'Copiado de dim_municipio, para filtrar mercados sin otro cruce';

CREATE TABLE IF NOT EXISTS dim_producto_precio (
    id_producto        SERIAL PRIMARY KEY,
    nombre             VARCHAR(100) NOT NULL,
    nombre_normalizado VARCHAR(100) NOT NULL UNIQUE,
    grupo              VARCHAR(60),
    id_cultivo         INT REFERENCES dim_cultivo(id_cultivo)
);
COMMENT ON TABLE  dim_producto_precio IS 'Productos con precio diario. Los que también tienen precio mensual se llaman igual en dim_producto_mayorista';
COMMENT ON COLUMN dim_producto_precio.nombre_normalizado IS 'En mayúsculas y sin tildes: identifica el producto aunque la fuente cambie cómo lo escribe';
COMMENT ON COLUMN dim_producto_precio.id_cultivo IS 'Cultivo de la EVA. Vacío si no es una cosecha del país, como la manzana importada';

CREATE TABLE IF NOT EXISTS fact_precio_diario (
    id             BIGSERIAL PRIMARY KEY,
    id_central     INT  NOT NULL REFERENCES dim_central_abastos(id_central),
    id_producto    INT  NOT NULL REFERENCES dim_producto_precio(id_producto),
    fecha          DATE NOT NULL,
    precio_min_kg  DOUBLE PRECISION CHECK (precio_min_kg > 0 AND precio_min_kg <= precio_prom_kg),
    precio_max_kg  DOUBLE PRECISION CHECK (precio_max_kg >= precio_prom_kg),
    precio_prom_kg DOUBLE PRECISION NOT NULL CHECK (precio_prom_kg > 0),
    fuente         VARCHAR(10) NOT NULL DEFAULT 'soap' CHECK (fuente IN ('soap', 'excel')),
    ingested_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- En este orden también sirve para leer la serie de un producto en un mercado, sin otro índice.
    UNIQUE (id_producto, id_central, fecha)
);
CREATE INDEX IF NOT EXISTS idx_fact_precio_diario_fecha ON fact_precio_diario(fecha);
COMMENT ON TABLE  fact_precio_diario IS 'Precio mayorista por mercado, producto y día, en pesos por kilogramo (SIPSA, DANE)';
COMMENT ON COLUMN fact_precio_diario.precio_min_kg IS 'Vacío si el DANE no lo publicó: el boletín en Excel no lo trae, y en 2021 hay días en que el servicio web lo entrega en cero';
COMMENT ON COLUMN fact_precio_diario.precio_max_kg IS 'Vacío en los días que solo están en el boletín en Excel';
COMMENT ON COLUMN fact_precio_diario.fuente IS 'soap: servicio web del SIPSA. excel: boletín diario, hasta que el servicio web publique ese día';

CREATE TABLE IF NOT EXISTS pred_precio (
    id             BIGSERIAL PRIMARY KEY,
    id_central     INT  NOT NULL REFERENCES dim_central_abastos(id_central),
    id_producto    INT  NOT NULL REFERENCES dim_producto_precio(id_producto),
    fecha_objetivo DATE NOT NULL,
    horizonte_dias SMALLINT NOT NULL,
    fecha_base     DATE NOT NULL,
    precio_base_kg DOUBLE PRECISION NOT NULL,
    precio_pred_kg DOUBLE PRECISION NOT NULL,
    p10_kg         DOUBLE PRECISION,
    p90_kg         DOUBLE PRECISION,
    metodo         VARCHAR(30) NOT NULL,
    confianza      VARCHAR(10) NOT NULL DEFAULT 'media' CHECK (confianza IN ('alta', 'media', 'baja')),
    id_version     INT REFERENCES model_version(id_version),
    generado_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_producto, id_central, fecha_objetivo)
);
COMMENT ON TABLE  pred_precio IS 'Pronóstico vigente del precio diario; cada corrida reemplaza al anterior';
COMMENT ON COLUMN pred_precio.horizonte_dias IS 'Días de mercado después del último día con precios: de lunes a viernes, sin Año Nuevo, jueves y viernes santos ni Navidad';
COMMENT ON COLUMN pred_precio.fecha_base IS 'Fecha del último precio de la serie, del que parte el pronóstico (precio_base_kg)';
COMMENT ON COLUMN pred_precio.p10_kg IS 'El rango p10_kg a p90_kg busca contener el precio 8 de cada 10 veces; cuántas lo logró en la prueba está en model_version.metricas_json, publicado.cobertura_p10_p90';
COMMENT ON COLUMN pred_precio.metodo IS 'xgboost, o naive (repetir el último precio) donde el modelo no lo supera en la validación';

CREATE TABLE IF NOT EXISTS informe_precio_diario (
    fecha       DATE PRIMARY KEY,
    payload     JSONB NOT NULL,
    generado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE informe_precio_diario IS 'Resumen de cada día de precios: subidas, bajadas, brechas entre mercados y valores atípicos';

CREATE TABLE IF NOT EXISTS ingest_run (
    id                   SERIAL PRIMARY KEY,
    fuente               VARCHAR(30) NOT NULL,
    started_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at          TIMESTAMPTZ,
    status               VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'sin_cambios', 'error')),
    filas_nuevas         INT,
    fecha_dato_max       DATE,
    source_last_modified TIMESTAMPTZ,
    source_ref           VARCHAR(200),
    error                TEXT
);
CREATE INDEX IF NOT EXISTS idx_ingest_run_fuente ON ingest_run(fuente, started_at DESC);
COMMENT ON TABLE  ingest_run IS 'Bitácora de las cargas de precios. La web no la lee: guarda errores internos. Para mostrarla está v_ingest_run';
COMMENT ON COLUMN ingest_run.source_last_modified IS 'Cuándo publicó el DANE el archivo, según su servidor';
