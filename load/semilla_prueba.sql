-- Datos SINTÉTICOS para desarrollo y pruebas. Los códigos y nombres de municipios son reales; todas las cifras
-- (rendimientos, clima, precios, métricas) están inventadas y no sirven como evidencia.
--
-- Se carga con:  python -m load.semilla_prueba   (solo en una base local y vacía)
--
-- Casos del piloto, para maíz en 2026, 2027 y 2028:
--   Espinal   73268   monitorear      el límite superior supera el último rendimiento observado
--   Saldaña   73671   revisar         ni el límite superior lo alcanza
--   Flandes   73275   sin_datos       tiene historia pero no pronóstico
--   Ibagué    73001   sin_evidencia   tiene pronóstico pero no historia
--
-- es_sintetico se usa como en producción: TRUE marca las filas de relleno que la API nunca debe publicar, y las pruebas
-- comprueban que no aparecen. Las demás son igual de inventadas, y lo dicen en su nombre o en fuente_origen.

INSERT INTO dim_region_natural (nombre_region)
VALUES ('Andina'), ('Caribe'), ('Pacífico'), ('Orinoquía'), ('Amazonía') ON CONFLICT DO NOTHING;

INSERT INTO dim_municipio (id_municipio, nombre_municipio, id_departamento, nombre_departamento, id_region, latitud_centroide, longitud_centroide, altitud_msnm)
SELECT v.id, v.nombre, LEFT(v.id, 2), v.depto, r.id_region, v.lat, v.lon, v.altitud
FROM (VALUES
    ('73268', 'ESPINAL', 'TOLIMA',    4.15, -74.88, 320),
    ('73671', 'SALDAÑA', 'TOLIMA',    3.93, -75.02, 310),
    ('73275', 'FLANDES', 'TOLIMA',    4.28, -74.82, 290),
    ('73001', 'IBAGUÉ',  'TOLIMA',    4.43, -75.20, 1285),
    ('63001', 'ARMENIA', 'QUINDÍO',   4.53, -75.69, 1480),
    ('05059', 'ARMENIA', 'ANTIOQUIA', 6.16, -75.79, 1800),      -- mismo nombre y código con cero inicial
    ('76001', 'SANTIAGO DE CALI',    'VALLE DEL CAUCA', 3.45, -76.53, 990),    -- nombres que se confunden: Cali y Calima,
    ('76126', 'CALIMA',              'VALLE DEL CAUCA', 3.93, -76.48, 1480),   -- Buga y Bugalagrande
    ('76111', 'GUADALAJARA DE BUGA', 'VALLE DEL CAUCA', 3.90, -76.30, 980),
    ('76113', 'BUGALAGRANDE',        'VALLE DEL CAUCA', 4.21, -76.16, 960)
) AS v(id, nombre, depto, lat, lon, altitud)
JOIN dim_region_natural r ON r.nombre_region = 'Andina';

INSERT INTO dim_cultivo (nombre_cultivo, nombre_normalizado, tipo_ciclo, familia_botanica) VALUES
    ('Maíz', 'MAIZ', 'transitorio', 'Cereales'), ('Arroz', 'ARROZ', 'transitorio', 'Cereales'), ('Papa', 'PAPA', 'transitorio', 'Tubérculos'),
    ('Papaya', 'PAPAYA', 'permanente', 'Frutales'), ('Café', 'CAFE', 'permanente', 'Tropicales tradicionales');

INSERT INTO dim_tiempo (fecha, anio, mes, trimestre, semestre, nombre_mes, es_cierre_anual)
SELECT f, EXTRACT(YEAR FROM f), EXTRACT(MONTH FROM f), EXTRACT(QUARTER FROM f), CASE WHEN EXTRACT(MONTH FROM f) <= 6 THEN 'A' ELSE 'B' END,
       (ARRAY['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[EXTRACT(MONTH FROM f)::int],
       EXTRACT(MONTH FROM f) = 12
FROM generate_series(DATE '2019-01-01', DATE '2026-12-01', INTERVAL '1 month') AS f;

-- Producción de 2019 a 2025: rendimiento = base + desvío del año. En 2023 el arroz de Saldaña no tuvo cosecha.
INSERT INTO fact_produccion_agricola (id_municipio, id_cultivo, id_tiempo, area_sembrada_ha, area_cosechada_ha, produccion_total_ton, rendimiento_t_ha, fuente_origen)
SELECT s.muni, c.id_cultivo, t.id_tiempo, 1100, h.ha, h.ha * (s.base + d.desvio), CASE WHEN h.ha > 0 THEN s.base + d.desvio END, 'SINTÉTICO'
FROM (VALUES ('73268', 'maiz', 5.0), ('73671', 'maiz', 4.0), ('73275', 'maiz', 5.0), ('63001', 'maiz', 3.0), ('05059', 'maiz', 2.0),
             ('73268', 'arroz', 7.0), ('73671', 'arroz', 7.5), ('63001', 'cafe', 1.0), ('05059', 'cafe', 1.2),
             ('63001', 'papa', 20.0), ('73268', 'papaya', 30.0)) AS s(muni, cultivo, base)
JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = s.cultivo
CROSS JOIN (VALUES (2019, 0.0), (2020, 0.1), (2021, 0.2), (2022, 0.1), (2023, 0.0), (2024, 0.3), (2025, 0.5)) AS d(anio, desvio)
JOIN dim_tiempo t ON t.anio = d.anio AND t.es_cierre_anual
CROSS JOIN LATERAL (SELECT CASE WHEN s.muni = '73671' AND s.cultivo = 'arroz' AND d.anio = 2023 THEN 0 ELSE 1000 END AS ha) h;

INSERT INTO model_version (nombre_modelo, fecha_entrenamiento, activo, fecha_corte, fuentes, commit_codigo, ejecucion, metricas_json)
VALUES ('xgboost_pronostico', '2026-12-01T00:00:00Z', TRUE, '2026-08-28',
    '[{"nombre": "Datos sintéticos de prueba", "fecha_disponible": "2026-08-28", "referencia": "load/semilla_prueba.sql"}]',
    NULL, 'semilla_prueba',
    '{"tipo": "SINTÉTICO", "validacion": "sintética, años [2022, 2023, 2024, 2025]", "anios_datos": [2019, 2025], "anios_pronostico": [2026, 2027, 2028],
      "alpha": 0.5, "cobertura_rango_90": 0.9,
      "modelo": {"n": 20, "mae": 0.5, "rmse": 0.7, "r2": 0.9, "error_relativo_mediano": 0.05},
      "referencias": {"anio_anterior": {"n": 20, "mae": 0.6, "rmse": 0.9, "r2": 0.85, "error_relativo_mediano": 0.06},
                      "modelo_mismas_filas": {"n": 20, "mae": 0.5, "rmse": 0.7, "r2": 0.9, "error_relativo_mediano": 0.05},
                      "mediana_historica": {"n": 20, "mae": 0.75, "rmse": 1.0, "r2": 0.82, "error_relativo_mediano": 0.08},
                      "promedio_historico": {"n": 20, "mae": 0.8, "rmse": 1.1, "r2": 0.8, "error_relativo_mediano": 0.09}},
      "cobertura_por_anio": [{"horizonte": 1, "anio": 2024, "n": 20, "cobertura": 0.88, "cobertura_actualizadas": 0.8},
                             {"horizonte": 1, "anio": 2025, "n": 20, "cobertura": 0.9, "cobertura_actualizadas": 0.85}],
      "importancia": [{"feature": "y_lag1", "peso": 0.5}, {"feature": "y_hist_mean", "peso": 0.3}, {"feature": "oni", "peso": 0.1}]}');

-- La referencia es el último rendimiento observado; Ibagué no tiene historia y queda sin ella.
INSERT INTO pred_pronostico (id_version, id_municipio, id_cultivo, anio, tipo, escenario, rendimiento_predicho, limite_inferior, limite_superior, shap_top, referencia_t_ha, referencia_anio)
SELECT v.id_version, s.muni, c.id_cultivo, a.anio, 'pronostico', e.escenario, s.yhat + e.ajuste, s.low + e.ajuste, s.high + e.ajuste,
       '[{"feature": "y_lag1", "shap": 0.2}, {"feature": "y_hist_mean", "shap": -0.1}]', ref.valor, ref.anio
FROM model_version v
CROSS JOIN (VALUES ('73268', 'maiz', 5.2, 4.2, 6.2), ('73671', 'maiz', 3.1, 2.1, 4.1), ('73001', 'maiz', 2.5, 1.5, 3.5),
                   ('63001', 'maiz', 3.2, 2.2, 4.2), ('05059', 'maiz', 2.2, 1.2, 3.2),
                   ('73268', 'arroz', 7.2, 6.2, 8.2), ('73671', 'arroz', 7.6, 6.6, 8.6), ('63001', 'cafe', 1.1, 0.8, 1.4),
                   ('63001', 'papa', 21.0, 18.0, 24.0), ('73268', 'papaya', 31.0, 25.0, 37.0)) AS s(muni, cultivo, yhat, low, high)
JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = s.cultivo
LEFT JOIN LATERAL (
    SELECT f.rendimiento_t_ha AS valor, t.anio FROM fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo)
    WHERE f.id_municipio = s.muni AND f.id_cultivo = c.id_cultivo AND f.rendimiento_t_ha IS NOT NULL
    ORDER BY t.anio DESC LIMIT 1) ref ON TRUE
CROSS JOIN generate_series(2026, 2028) AS a(anio)
CROSS JOIN (VALUES ('Neutral', 0.0), ('El Niño', -0.1), ('La Niña', 0.1)) AS e(escenario, ajuste);

-- Validación: el valor real cae dentro del rango salvo en 2025.
INSERT INTO pred_pronostico (id_version, id_municipio, id_cultivo, anio, tipo, escenario, rendimiento_predicho, limite_inferior, limite_superior, rendimiento_real)
SELECT v.id_version, f.id_municipio, f.id_cultivo, t.anio, 'backtest', 'Real', f.rendimiento_t_ha - 0.2,
       f.rendimiento_t_ha - 1, f.rendimiento_t_ha + CASE WHEN t.anio = 2025 THEN -0.1 ELSE 1 END, f.rendimiento_t_ha
FROM model_version v CROSS JOIN fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo)
WHERE t.anio >= 2022 AND f.rendimiento_t_ha IS NOT NULL;

-- Noviembre, La Niña, es de relleno.
INSERT INTO fact_alerta_enso (id_tiempo, id_region, fase_enso, indice_oni, fuente_origen, es_sintetico)
SELECT t.id_tiempo, r.id_region, CASE WHEN t.mes = 11 THEN 'La Niña' WHEN t.mes >= 7 THEN 'El Niño' ELSE 'Neutro' END, t.mes * 0.1 - 0.2,
       'SINTÉTICO', t.mes = 11
FROM dim_tiempo t CROSS JOIN dim_region_natural r WHERE t.anio = 2026 AND t.mes <= 11;

INSERT INTO fact_aptitud_suelo (id_municipio, id_cultivo, clase_aptitud, alcance, pct_alta, pct_media, pct_baja, pct_no_apta, pct_exclusion_legal)
SELECT s.muni, c.id_cultivo, s.clase, c.nombre_cultivo, s.alta, 10, 5, 80 - s.alta, 5
FROM (VALUES ('73268', 'maiz', 'alta', 70), ('73671', 'arroz', 'alta', 60), ('73268', 'papa', 'no_apta', 0)) AS s(muni, cultivo, clase, alta)
JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = s.cultivo;

INSERT INTO dim_estacion_ideam (id_estacion, nombre_estacion, tipo_estacion, id_municipio, latitud, longitud, altitud_msnm, estado_activa)
VALUES ('SINT-01', 'Estación sintética 1', 'Pluviométrica', '73268', 4.15, -74.88, 320, TRUE),
       ('SINT-02', 'Estación sintética 2', 'Pluviométrica', '73268', 4.16, -74.89, 320, TRUE);
INSERT INTO fact_clima_mensual (id_estacion, id_municipio, id_tiempo, precipitacion_mm, temperatura_media_c, temperatura_max_c,
                                temperatura_min_c, humedad_relativa_pct, brillo_solar_horas_dia, temperatura_estimada)
SELECT e.id, '73268', t.id_tiempo, t.mes * 10 + e.mas, 28, 34, 23, 70, 5.5, TRUE
FROM dim_tiempo t CROSS JOIN (VALUES ('SINT-01', 0), ('SINT-02', 20)) AS e(id, mas) WHERE t.anio = 2026 AND t.mes <= 11;

-- Clima mensual completo de cada municipio: 2026 es seco de mayo a agosto.
INSERT INTO fact_clima_municipio (id_municipio, id_tiempo, precipitacion_mm, precipitacion_normal_mm, spi_3, clase_spi, percentil_lluvia_3m,
                                  temperatura_media_c, temperatura_max_c, temperatura_min_c, anomalia_temperatura_c,
                                  humedad_relativa_pct, brillo_solar_horas_dia)
SELECT m.id_municipio, t.id_tiempo, CASE WHEN s.seco THEN 30 ELSE 100 END, 100, CASE WHEN s.seco THEN -2.1 ELSE 0 END,
       CASE WHEN s.seco THEN 'Sequía extrema' ELSE 'Normal' END, CASE WHEN s.seco THEN 1.8 ELSE 50 END,
       30 - m.altitud_msnm * 0.006, 35 - m.altitud_msnm * 0.006, 25 - m.altitud_msnm * 0.006, CASE WHEN s.seco THEN 2 ELSE 0 END, 75, 5
FROM dim_municipio m CROSS JOIN dim_tiempo t CROSS JOIN LATERAL (SELECT t.anio = 2026 AND t.mes BETWEEN 5 AND 8 AS seco) s
WHERE t.fecha <= DATE '2026-11-01';

INSERT INTO fact_censo_agropecuario (id_municipio, id_tiempo, anio_censo, area_total_ha, area_agropecuaria_ha, area_bosques_ha, area_no_agropecuaria_ha,
                                     area_otros_usos_ha, area_pastos_ha, area_rastrojo_ha, area_agricola_ha, area_infraestructura_ha,
                                     area_cultivos_ha, area_descanso_ha, area_barbecho_ha)
SELECT id_municipio, (SELECT MIN(id_tiempo) FROM dim_tiempo), 2014, 1000, 800, 100, 50, 50, 300, 50, 400, 50, 350, 30, 20 FROM dim_municipio;

-- Una fila marcada como sintética comprueba que /api/economia no publica ese tipo de datos.
INSERT INTO fact_precios_insumos (id_tiempo, tipo_insumo, nombre_insumo, precio_cop_unidad, unidad_medida, id_region, fuente_origen, es_sintetico)
SELECT t.id_tiempo, i.tipo, i.nombre, i.base + (t.anio - 2025) * 12 + t.mes, 'índice', r.id_region, 'SINTÉTICO', i.nombre = 'relleno'
FROM dim_tiempo t CROSS JOIN (VALUES ('fertilizante', 'urea_46', 100), ('fertilizante', 'dap_18_46', 120), ('agroquimico', 'glifosato', 80), ('agroquimico', 'relleno', 999)) AS i(tipo, nombre, base)
CROSS JOIN dim_region_natural r
WHERE t.anio IN (2025, 2026) AND t.fecha <= DATE '2026-10-01';

INSERT INTO dim_insumo (tipo_insumo, nombre_insumo, presentacion)
VALUES ('fertilizante', 'Urea sintética', 'bulto por 50 kilogramos'), ('jornal', 'Jornal agrícola, sin alimentación', 'No aplica');
INSERT INTO fact_precio_insumo_departamento (id_insumo, id_departamento, id_tiempo, precio_cop, numero_articulos)
SELECT i.id_insumo, '73', t.id_tiempo, i.id_insumo * 100000 + t.mes * 100, 1
FROM dim_insumo i CROSS JOIN dim_tiempo t WHERE t.anio = 2026 AND t.mes <= 11;

INSERT INTO dim_central_abastos (nombre_central, ciudad, id_municipio, id_departamento, nombre_departamento)
VALUES ('Central sintética', 'IBAGUÉ', '73001', '73', 'TOLIMA');
INSERT INTO dim_producto_mayorista (nombre_producto, id_cultivo)
SELECT v.producto, c.id_cultivo FROM (VALUES ('Maíz amarillo', 'maiz'), ('Papa parda', 'papa')) AS v(producto, cultivo)
JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = v.cultivo;
INSERT INTO fact_precios_mayoristas (id_central, id_producto, id_cultivo, id_tiempo, precio_min_cop_kg, precio_max_cop_kg, precio_promedio_cop_kg)
SELECT a.id_central, p.id_producto, p.id_cultivo, t.id_tiempo, 900, 1100, 1000 + p.id_cultivo
FROM dim_central_abastos a CROSS JOIN dim_producto_mayorista p JOIN dim_tiempo t ON t.fecha = DATE '2026-11-01';
INSERT INTO fact_abastecimiento (id_central, id_producto, id_tiempo, toneladas)
SELECT id_central, id_producto, id_tiempo, 120 FROM fact_precios_mayoristas;

-- Precio de cada día hábil de noviembre de 2026: sube 10 pesos diarios. El último de la papa viene del boletín, sin mínimo ni máximo.
INSERT INTO dim_producto_precio (nombre, nombre_normalizado, grupo, id_cultivo)
SELECT v.nombre, UPPER(v.nombre), v.grupo, c.id_cultivo
FROM (VALUES ('Papa parda', 'Tubérculos, raíces y plátanos', 'papa'), ('Manzana roja', 'Frutas', NULL)) AS v(nombre, grupo, cultivo)
LEFT JOIN dim_cultivo c ON LOWER(c.nombre_normalizado) = v.cultivo;
INSERT INTO fact_precio_diario (id_central, id_producto, fecha, precio_min_kg, precio_max_kg, precio_prom_kg, fuente)
SELECT a.id_central, p.id_producto, d, CASE WHEN x.boletin THEN NULL ELSE 900 END, CASE WHEN x.boletin THEN NULL ELSE 5000 END,
       CASE WHEN p.id_cultivo IS NULL THEN 4000 ELSE 1000 END + 10 * EXTRACT(DAY FROM d), CASE WHEN x.boletin THEN 'excel' ELSE 'soap' END
FROM dim_central_abastos a CROSS JOIN dim_producto_precio p CROSS JOIN generate_series(DATE '2026-11-02', DATE '2026-11-30', INTERVAL '1 day') d
CROSS JOIN LATERAL (SELECT p.id_cultivo IS NOT NULL AND d = DATE '2026-11-30' AS boletin) x
WHERE EXTRACT(ISODOW FROM d) < 6;

-- El modelo de precios solo supera a repetir el último precio en la papa.
INSERT INTO model_version (nombre_modelo, fecha_entrenamiento, activo, fecha_corte, fuentes, ejecucion, metricas_json)
SELECT 'xgboost_precio_diario', '2026-12-01T00:00:00Z', TRUE, '2026-11-30',
       '[{"nombre": "Datos sintéticos de prueba", "fecha_disponible": "2026-11-30", "referencia": "load/semilla_prueba.sql"}]', 'semilla_prueba',
       jsonb_build_object('entrenado_hasta', '2026-11-30', 'backtest', '{"n_test": 400, "mae_log_modelo": 0.075, "mae_log_naive": 0.08}'::jsonb,
           'por_producto', jsonb_object_agg(id_producto, CASE WHEN id_cultivo IS NULL
               THEN '{"n": 200, "mae_modelo": 0.07, "mae_naive": 0.06, "mejora": -0.167, "desde": null, "mejora_desde": null, "confianza": "baja"}'::jsonb
               ELSE '{"n": 200, "mae_modelo": 0.08, "mae_naive": 0.10, "mejora": 0.2, "desde": 1, "mejora_desde": 0.2, "confianza": "alta"}'::jsonb END))
FROM dim_producto_precio;
INSERT INTO pred_precio (id_central, id_producto, fecha_objetivo, horizonte_dias, fecha_base, precio_base_kg, precio_pred_kg, p10_kg, p90_kg, metodo, confianza, id_version)
SELECT f.id_central, f.id_producto, h.fecha, h.n, f.fecha, f.precio_prom_kg, x.precio, x.precio * 0.9, x.precio * 1.1,
       CASE WHEN x.mejora THEN 'xgboost' ELSE 'naive' END, CASE WHEN x.mejora THEN 'alta' ELSE 'baja' END, v.id_version
FROM fact_precio_diario f JOIN dim_producto_precio p USING (id_producto)
JOIN model_version v ON v.nombre_modelo = 'xgboost_precio_diario'
CROSS JOIN (SELECT d AS fecha, ROW_NUMBER() OVER (ORDER BY d) AS n FROM generate_series(DATE '2026-12-01', DATE '2026-12-14', INTERVAL '1 day') d
            WHERE EXTRACT(ISODOW FROM d) < 6) h
CROSS JOIN LATERAL (SELECT p.id_cultivo IS NOT NULL AS mejora, f.precio_prom_kg + CASE WHEN p.id_cultivo IS NULL THEN 0 ELSE 10 * h.n END AS precio) x
WHERE f.fecha = DATE '2026-11-30';
INSERT INTO informe_precio_diario (fecha, payload)
VALUES ('2026-11-30', '{"fecha": "2026-11-30", "fuente": "Datos sintéticos de prueba",
    "cobertura": {"series_activas": 2, "series_con_dato": 2, "mercados_activos": 1, "mercados_con_dato": 1},
    "mayores_subidas_dia": [], "mayores_bajadas_dia": [], "mayores_subidas_7d": [], "mayores_bajadas_7d": [], "brecha_entre_mercados": [],
    "por_departamento": [], "atipicos": []}');
INSERT INTO ingest_run (fuente, started_at, finished_at, status, filas_nuevas, fecha_dato_max, source_last_modified, source_ref)
VALUES ('sipsa_excel', '2026-11-30T17:30:00Z', '2026-11-30T17:31:00Z', 'ok', 1, '2026-11-30', '2026-11-30T16:50:00Z', '2026-11-30');

INSERT INTO fuente_dato (id_fuente, nombre, entidad, referencia, licencia, tabla, nivel, periodo, unidad, fecha_version, fecha_disponible, fecha_descarga,
                         filas_origen, sha256, es_sintetico, calidad)
VALUES ('uejq-wxrr', 'Datos sintéticos de prueba', 'Equipo del proyecto', 'load/semilla_prueba.sql', 'Sin licencia: datos de prueba',
        'fact_produccion_agricola', 'municipio', '2019-2025', 't/ha', '2026-08-28', '2026-08-28', '2026-12-01', 77, REPEAT('0', 64), FALSE,
        '{"completitud_pct": {"produccion_total_ton": 100, "rendimiento_t_ha": 98.7}, "duplicados": 0}'),
       ('relleno', 'Clima de relleno', 'Equipo del proyecto', 'load/semilla_prueba.sql', 'Sin licencia: datos de prueba',
        'fact_clima_mensual', 'estación', '2026', 'mm', '2026-12-01', '2026-12-01', '2026-12-01', 22, REPEAT('0', 64), TRUE,
        '{"completitud_pct": {"precipitacion_mm": 100}, "duplicados": 0}');
