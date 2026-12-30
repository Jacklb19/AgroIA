-- Precios diarios y de insumos SINTÉTICOS para las pruebas de la web: las cifras están inventadas y las fechas se cuentan desde hoy, para
-- probar lo que depende de la fecha. Reemplaza los precios que haya: sembrarPrecios (apoyo.mjs) la carga solo en la base
-- sintética. Se puede repetir. Las tablas son las de las migraciones de precios; aquí se crean si todavía no están.
SELECT pg_advisory_xact_lock(7300125);     -- los archivos de prueba corren a la vez sobre la misma base

ALTER TABLE dim_central_abastos ADD COLUMN IF NOT EXISTS id_departamento CHAR(2), ADD COLUMN IF NOT EXISTS nombre_departamento VARCHAR(100);
CREATE TABLE IF NOT EXISTS dim_producto_precio (
    id_producto SERIAL PRIMARY KEY, nombre VARCHAR(100) NOT NULL, nombre_normalizado VARCHAR(100) NOT NULL UNIQUE,
    grupo VARCHAR(60), id_cultivo INT REFERENCES dim_cultivo(id_cultivo));
CREATE TABLE IF NOT EXISTS fact_precio_diario (
    id BIGSERIAL PRIMARY KEY, id_central INT NOT NULL REFERENCES dim_central_abastos(id_central),
    id_producto INT NOT NULL REFERENCES dim_producto_precio(id_producto), fecha DATE NOT NULL,
    precio_min_kg DOUBLE PRECISION, precio_max_kg DOUBLE PRECISION, precio_prom_kg DOUBLE PRECISION NOT NULL,
    fuente VARCHAR(10) NOT NULL DEFAULT 'soap', ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (id_producto, id_central, fecha));
CREATE INDEX IF NOT EXISTS idx_fact_precio_diario_fecha ON fact_precio_diario(fecha);
CREATE TABLE IF NOT EXISTS pred_precio (
    id BIGSERIAL PRIMARY KEY, id_central INT NOT NULL REFERENCES dim_central_abastos(id_central),
    id_producto INT NOT NULL REFERENCES dim_producto_precio(id_producto), fecha_objetivo DATE NOT NULL, horizonte_dias SMALLINT NOT NULL,
    fecha_base DATE NOT NULL, precio_base_kg DOUBLE PRECISION NOT NULL, precio_pred_kg DOUBLE PRECISION NOT NULL,
    p10_kg DOUBLE PRECISION, p90_kg DOUBLE PRECISION, metodo VARCHAR(30) NOT NULL,
    confianza VARCHAR(10) NOT NULL DEFAULT 'media', id_version INT REFERENCES model_version(id_version),
    generado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (id_producto, id_central, fecha_objetivo));
CREATE TABLE IF NOT EXISTS informe_precio_diario (fecha DATE PRIMARY KEY, payload JSONB NOT NULL, generado_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS ingest_run (
    id SERIAL PRIMARY KEY, fuente VARCHAR(30) NOT NULL, started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), finished_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'running', filas_nuevas INT, fecha_dato_max DATE, source_last_modified TIMESTAMPTZ,
    source_ref VARCHAR(200), error TEXT);
CREATE TABLE IF NOT EXISTS dim_insumo (
    id_insumo SERIAL PRIMARY KEY, tipo_insumo VARCHAR(40) NOT NULL, nombre_insumo VARCHAR(200) NOT NULL, presentacion VARCHAR(80) NOT NULL,
    UNIQUE (tipo_insumo, nombre_insumo, presentacion));
CREATE TABLE IF NOT EXISTS fact_precio_insumo_departamento (
    id_insumo INT NOT NULL REFERENCES dim_insumo(id_insumo), id_departamento CHAR(2) NOT NULL, id_tiempo INT NOT NULL REFERENCES dim_tiempo(id_tiempo),
    precio_cop DOUBLE PRECISION NOT NULL CHECK (precio_cop > 0), numero_articulos SMALLINT NOT NULL CHECK (numero_articulos > 0),
    PRIMARY KEY (id_insumo, id_departamento, id_tiempo));

DO $carga$
DECLARE
    hoy    DATE := (NOW() AT TIME ZONE 'America/Bogota')::date;
    ultimo DATE := hoy - CASE EXTRACT(ISODOW FROM hoy) WHEN 6 THEN 1 WHEN 7 THEN 2 ELSE 0 END;     -- el último día hábil
    antes  DATE := ultimo - CASE EXTRACT(ISODOW FROM ultimo) WHEN 1 THEN 3 ELSE 1 END;
    modelo INT;
BEGIN
    IF to_regclass('v_ingest_run') IS NULL THEN
        CREATE VIEW v_ingest_run AS
        SELECT id, fuente, started_at, finished_at, status, filas_nuevas, fecha_dato_max, source_last_modified FROM ingest_run WHERE fuente NOT LIKE 'alerta:%';
    END IF;
    IF EXISTS (SELECT 1 FROM ingest_run WHERE fuente = 'sipsa_soap' AND fecha_dato_max = ultimo) THEN RETURN; END IF;
    DELETE FROM pred_precio; DELETE FROM fact_precio_diario; DELETE FROM informe_precio_diario; DELETE FROM ingest_run;
    DELETE FROM model_version WHERE nombre_modelo = 'xgboost_precio_diario';

    INSERT INTO dim_central_abastos (nombre_central, ciudad, id_municipio, id_departamento, nombre_departamento) VALUES
        ('Central sintética', 'IBAGUÉ', '73001', '73', 'TOLIMA'),
        ('Armenia, Mercado de prueba', 'ARMENIA', '63001', '63', 'QUINDÍO'),
        ('Cali, Central de Abastecimientos del Valle del Cauca, bodega de prueba número catorce', 'SANTIAGO DE CALI', '76001', '76', 'VALLE DEL CAUCA')
    ON CONFLICT (nombre_central, ciudad) DO UPDATE SET id_departamento = EXCLUDED.id_departamento, nombre_departamento = EXCLUDED.nombre_departamento;
    INSERT INTO dim_producto_precio (nombre, nombre_normalizado, grupo, id_cultivo)
    SELECT v.nombre, v.clave, v.grupo, c.id_cultivo
    FROM (VALUES ('Papa parda', 'PAPA PARDA', 'Tubérculos, raíces y plátanos', 'papa'), ('Tomate chonto', 'TOMATE CHONTO', 'Verduras y hortalizas', NULL),
                 ('Fríjol cargamanto rojo importado en bulto de cincuenta kilos', 'FRIJOL CARGAMANTO ROJO IMPORTADO', 'Granos y cereales', NULL),
                 ('Ñame espino', 'NAME ESPINO', 'Tubérculos, raíces y plátanos', NULL), ('Uchuva', 'UCHUVA', 'Frutas', NULL)) AS v(nombre, clave, grupo, cultivo)
    LEFT JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = v.cultivo
    ON CONFLICT (nombre_normalizado) DO NOTHING;

    -- Todos los días hábiles de dos años, con una onda suave alrededor de un precio base.
    INSERT INTO fact_precio_diario (id_central, id_producto, fecha, precio_prom_kg)
    SELECT m.id_central, p.id_producto, d::date, ROUND(b.base * m.factor * (1 + 0.15 * SIN((ultimo - d::date) / 25.0)))
    FROM (VALUES ('PAPA PARDA', 1800), ('TOMATE CHONTO', 2600), ('FRIJOL CARGAMANTO ROJO IMPORTADO', 9000)) AS b(clave, base)
    JOIN dim_producto_precio p ON p.nombre_normalizado = b.clave
    CROSS JOIN (SELECT id_central, CASE id_departamento WHEN '73' THEN 1 WHEN '63' THEN 1.1 ELSE 1.3 END AS factor
                FROM dim_central_abastos WHERE id_departamento IN ('73', '63', '76')) m
    CROSS JOIN generate_series(ultimo - 730, ultimo, INTERVAL '1 day') d
    WHERE EXTRACT(ISODOW FROM d) < 6 AND (b.clave <> 'FRIJOL CARGAMANTO ROJO IMPORTADO' OR m.factor = 1.3);

    -- Papa parda en Ibagué: sube 10 % frente al día anterior y 25 % frente a la semana, y baja 20 % frente al mes.
    UPDATE fact_precio_diario f SET precio_prom_kg =
        CASE WHEN f.fecha = ultimo THEN 2200 WHEN f.fecha > ultimo - 7 THEN 2000 WHEN f.fecha > ultimo - 30 THEN 1760 ELSE 2750 END
    FROM dim_central_abastos c, dim_producto_precio p
    WHERE c.id_central = f.id_central AND p.id_producto = f.id_producto AND c.id_departamento = '73'
      AND p.nombre_normalizado = 'PAPA PARDA' AND f.fecha > ultimo - 60;
    UPDATE fact_precio_diario SET precio_min_kg = ROUND(precio_prom_kg * 0.9), precio_max_kg = ROUND(precio_prom_kg * 1.1);
    -- El boletín en Excel no trae mínimo ni máximo.
    UPDATE fact_precio_diario f SET fuente = 'excel', precio_min_kg = NULL, precio_max_kg = NULL
    FROM dim_producto_precio p WHERE p.id_producto = f.id_producto AND p.nombre_normalizado = 'TOMATE CHONTO' AND f.fecha = ultimo;
    -- Ñame: un solo dato, sin con qué compararlo. Uchuva: se reportaba cada semana, estuvo 26 días sin precio y dejó de reportarse hace dos meses.
    INSERT INTO fact_precio_diario (id_central, id_producto, fecha, precio_prom_kg, precio_min_kg, precio_max_kg)
    SELECT c.id_central, p.id_producto, v.fecha, 3000, 2800, 3100
    FROM (VALUES ('NAME ESPINO', antes), ('UCHUVA', ultimo - 60), ('UCHUVA', ultimo - 67), ('UCHUVA', ultimo - 74), ('UCHUVA', ultimo - 100),
                 ('UCHUVA', ultimo - 107)) AS v(clave, fecha)
    JOIN dim_producto_precio p ON p.nombre_normalizado = v.clave CROSS JOIN dim_central_abastos c WHERE c.id_departamento = '73';

    INSERT INTO model_version (nombre_modelo, fecha_entrenamiento, activo, ejecucion, metricas_json)
    SELECT 'xgboost_precio_diario', NOW(), TRUE, 'precios_prueba',
           json_build_object('entrenado_hasta', ultimo,
             'publicado', '{"n": 5000, "mejora": 0.031, "mae_log_naive": 0.12, "mae_log_publicado": 0.1163, "cobertura_p10_p90": 0.684}'::json, 'por_producto', json_object_agg(id_producto,
             CASE nombre_normalizado WHEN 'PAPA PARDA' THEN '{"n": 400, "mae_modelo": 0.081, "mae_naive": 0.104, "mejora": 0.221, "confianza": "media", "desde": 3}'::json
                                     ELSE '{"n": 380, "mae_modelo": 0.152, "mae_naive": 0.149, "mejora": -0.02, "confianza": "baja", "desde": null}'::json END))
    FROM dim_producto_precio
    RETURNING id_version INTO modelo;

    -- Diez días hábiles: la papa sube de a 10 pesos desde el tercero y, del tomate, el modelo no sabe más que repetir el último precio.
    INSERT INTO pred_precio (id_central, id_producto, fecha_objetivo, horizonte_dias, fecha_base, precio_base_kg, precio_pred_kg, p10_kg, p90_kg,
                             metodo, confianza, id_version)
    SELECT c.id_central, p.id_producto, h.fecha, h.n, ultimo, CASE WHEN e.papa THEN 2200 ELSE 2600 END, e.precio, ROUND(e.precio * (1 - 0.02 * h.n)), ROUND(e.precio * (1 + 0.02 * h.n)),
           CASE WHEN e.del_modelo THEN 'xgboost' ELSE 'naive' END, CASE WHEN e.del_modelo THEN 'media' ELSE 'baja' END, modelo
    FROM (SELECT d::date AS fecha, ROW_NUMBER() OVER (ORDER BY d) AS n
          FROM generate_series(ultimo + 1, ultimo + 14, INTERVAL '1 day') d WHERE EXTRACT(ISODOW FROM d) < 6) h
    CROSS JOIN dim_central_abastos c CROSS JOIN dim_producto_precio p
    CROSS JOIN LATERAL (SELECT p.nombre_normalizado = 'PAPA PARDA' AS papa, p.nombre_normalizado = 'PAPA PARDA' AND h.n >= 3 AS del_modelo,
                               CASE WHEN p.nombre_normalizado <> 'PAPA PARDA' THEN 2600 WHEN h.n < 3 THEN 2200 ELSE 2200 + 10 * h.n END AS precio) e
    WHERE h.n <= 10 AND c.id_departamento = '73' AND p.nombre_normalizado IN ('PAPA PARDA', 'TOMATE CHONTO');

    INSERT INTO informe_precio_diario (fecha, payload)
    SELECT d.fecha, json_build_object(
        'fecha', d.fecha, 'fuente', 'SIPSA, DANE',
        'cobertura', json_build_object('series_activas', 8, 'series_con_dato', 7, 'mercados_activos', 3, 'mercados_con_dato', 3),
        'mayores_subidas_dia', json_build_array(
            json_build_object('producto', 'Papa parda', 'mercado', 'Central sintética', 'departamento', 'TOLIMA', 'precio', 2200, 'anterior', 2000, 'var_pct', 10)),
        'mayores_bajadas_dia', json_build_array(),
        'mayores_subidas_7d', json_build_array(
            json_build_object('producto', 'Papa parda', 'mercado', 'Central sintética', 'departamento', 'TOLIMA', 'precio', 2200, 'anterior', 1760, 'var_pct', 25)),
        'mayores_bajadas_7d', json_build_array(
            json_build_object('producto', 'Tomate chonto', 'mercado', 'Armenia, Mercado de prueba', 'departamento', 'QUINDÍO', 'precio', 2860, 'anterior', 2980, 'var_pct', -4.03)),
        'brecha_entre_mercados', json_build_array(json_build_object('producto', 'Papa parda', 'n_mercados', 3, 'mediana', 2200, 'brecha_pct', 18.2,
            'mas_barato', json_build_object('mercado', 'Armenia, Mercado de prueba', 'departamento', 'QUINDÍO', 'precio', 1980),
            'mas_caro', json_build_object('mercado', 'Cali, Central de Abastecimientos del Valle del Cauca, bodega de prueba número catorce',
                                          'departamento', 'VALLE DEL CAUCA', 'precio', 2340))),
        'por_departamento', json_build_array(
            json_build_object('departamento', 'TOLIMA', 'series', 3, 'var_dia_mediana', 0.4, 'var_7d_mediana', 3.1, 'suben_dia', 2, 'bajan_dia', 1)),
        'atipicos', (       -- cinco productos en tres mercados: más de los que la página muestra de entrada
            SELECT json_agg(json_build_object('producto', p.nombre, 'mercado', c.nombre_central, 'departamento', c.nombre_departamento, 'precio', 2200,
                                              'z', 3.4, 'promedio_45d', 1850) ORDER BY p.id_producto, c.id_central)
            FROM dim_producto_precio p CROSS JOIN dim_central_abastos c
            WHERE c.id_departamento IN ('73', '63', '76')
              AND p.nombre_normalizado IN ('PAPA PARDA', 'TOMATE CHONTO', 'FRIJOL CARGAMANTO ROJO IMPORTADO', 'NAME ESPINO', 'UCHUVA')))
    FROM (VALUES (ultimo), (antes)) AS d(fecha);

    -- Insumos. Urea: en Tolima sube mil pesos cada mes, en Valle se reporta cada tres y en Antioquia dejó de reportarse. Jornal: un
    -- solo precio. Fumigadora: meses sueltos. Fungicida: ya no se vende.
    TRUNCATE fact_precio_insumo_departamento, dim_insumo RESTART IDENTITY;
    INSERT INTO dim_insumo (tipo_insumo, nombre_insumo, presentacion) VALUES
        ('fertilizante', 'Urea sintética', 'bulto por 50 kilogramos'), ('jornal', 'Jornal agrícola, sin alimentación', 'No aplica'),
        ('elemento agropecuario', 'Fumigadora plástica manual de veinte litros con lanza telescópica, boquilla doble y correas acolchadas', 'unidad'),
        ('fungicida', 'Fungicida retirado', '1 litro');
    INSERT INTO fact_precio_insumo_departamento (id_insumo, id_departamento, id_tiempo, precio_cop, numero_articulos)
    SELECT i.id_insumo, v.departamento, t.id_tiempo, v.precio + v.mensual * (12 * (t.anio - 2024) + t.mes - 1), v.articulos
    FROM (VALUES ('Urea%', '73', 100000, 1000, 8, 1, DATE '2024-01-01', DATE '2026-11-01'), ('Urea%', '63', 128000, 0, 3, 1, '2026-11-01', '2026-11-01'),
                 ('Urea%', '76', 140000, 0, 5, 3, '2025-03-01', '2026-09-01'), ('Urea%', '05', 90000, 0, 2, 1, '2024-01-01', '2024-06-01'),
                 ('Jornal%', '73', 60000, 0, 1, 1, '2026-09-01', '2026-09-01'), ('Fumigadora%', '76', 400000, 0, 2, 1, '2025-03-01', '2025-03-01'),
                 ('Fumigadora%', '76', 420000, 0, 2, 1, '2026-01-01', '2026-02-01'), ('Fumigadora%', '76', 450000, 0, 2, 1, '2026-11-01', '2026-11-01'),
                 ('Fungicida%', '73', 30000, 0, 1, 1, '2025-01-01', '2025-05-01')) AS v(nombre, departamento, precio, mensual, articulos, cada, desde, hasta)
    JOIN dim_insumo i ON i.nombre_insumo LIKE v.nombre
    JOIN dim_tiempo t ON t.fecha BETWEEN v.desde AND v.hasta AND t.mes % v.cada = 0;

    INSERT INTO fuente_dato (id_fuente, nombre, entidad, referencia, tabla, periodo, fecha_disponible, fecha_descarga, filas_origen, es_sintetico)
    VALUES ('SIPSA-DIARIO', 'Precios sintéticos de cada día', 'Equipo del proyecto', 'web/tests/precios.sql', 'fact_precio_diario',
            '2024-01-01 a 2024-12-31', '2025-01-01', '2025-01-01', 1, FALSE)
    ON CONFLICT (id_fuente) DO UPDATE SET nombre = EXCLUDED.nombre, periodo = EXCLUDED.periodo, fecha_descarga = EXCLUDED.fecha_descarga;

    INSERT INTO ingest_run (fuente, started_at, finished_at, status, filas_nuevas, fecha_dato_max, error)
    VALUES ('sipsa_soap', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours', 'ok', 7, ultimo, NULL),
           ('sipsa_excel', NOW() - INTERVAL '1 hour', NOW() - INTERVAL '1 hour', 'sin_cambios', 0, ultimo, NULL),
           ('alerta:precios', NOW(), NOW(), 'error', NULL, NULL, 'Texto interno que la web no debe mostrar');
END
$carga$;
