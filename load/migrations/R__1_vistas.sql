-- Vistas para Power BI y para la web (repetible: se vuelve a aplicar cuando cambia este archivo o hay una migración nueva).
--
-- Ninguna columna sale vacía, salvo el valor real de un año que todavía no ocurre y el mínimo o el máximo de un precio que
-- el DANE no publicó. Las reglas para armar los tableros están en web/POWERBI_INTEGRATION.md, y validate/auditar_nulos.py
-- comprueba que esto se cumpla.
--
-- Las cuatro primeras conservan los nombres y columnas que ya usan los tableros conectados. DROP sin CASCADE a
-- propósito: si otro objeto dependiera de una vista, la migración falla y no cambia nada, en lugar de borrarlo.

DROP VIEW IF EXISTS v_dashboard_agro;
DROP VIEW IF EXISTS v_monitor_climatico;
DROP VIEW IF EXISTS v_predicciones_modelo;
DROP VIEW IF EXISTS v_metricas_modelo;
DROP VIEW IF EXISTS v_cobertura_modelo;
DROP VIEW IF EXISTS v_alertas_climaticas;
DROP VIEW IF EXISTS v_clima_municipal;
DROP VIEW IF EXISTS v_pronosticos;
DROP VIEW IF EXISTS v_precios_mayoristas;
DROP VIEW IF EXISTS v_abastecimiento;
DROP VIEW IF EXISTS v_precios_insumos;
DROP VIEW IF EXISTS v_precios_insumos_departamento;
DROP VIEW IF EXISTS v_aptitud_suelo;
DROP VIEW IF EXISTS v_censo_agropecuario;
DROP VIEW IF EXISTS v_precios_diarios;
DROP VIEW IF EXISTS v_pronostico_precios;
DROP VIEW IF EXISTS v_metricas_precios;
DROP VIEW IF EXISTS v_precio_actual;
DROP VIEW IF EXISTS v_ingest_run;
DROP VIEW IF EXISTS v_municipio;
DROP VIEW IF EXISTS v_enso_mensual;

-- Piezas comunes ─────────────────────────────────────────────────────────

CREATE VIEW v_municipio AS
SELECT m.id_municipio AS codigo_divipola,
       m.nombre_municipio,
       m.nombre_departamento,
       COALESCE(rn.nombre_region, 'Sin dato') AS nombre_region,
       m.latitud_centroide,
       m.longitud_centroide,
       m.altitud_msnm
FROM dim_municipio m
LEFT JOIN dim_region_natural rn ON rn.id_region = m.id_region;

-- El Niño de cada mes. La NOAA publica el índice con un mes de retraso: un mes reciente usa el último publicado, y
-- mes_indice dice de cuándo es. Más de tres meses sin índice es "Sin dato".
CREATE VIEW v_enso_mensual AS
SELECT t.id_tiempo,
       COALESCE(o.fase_enso, 'Sin dato') AS fase_enso,
       o.indice_oni,
       o.fecha AS mes_indice,
       t.fecha, t.anio, t.mes
FROM dim_tiempo t
LEFT JOIN LATERAL (
    SELECT f.fase_enso, f.indice_oni, tf.fecha
    FROM fact_alerta_enso f
    JOIN dim_tiempo tf ON tf.id_tiempo = f.id_tiempo
    WHERE NOT f.es_sintetico AND tf.fecha <= t.fecha AND tf.fecha > t.fecha - INTERVAL '3 months'
    ORDER BY tf.fecha DESC, f.id_region
    LIMIT 1
) o ON TRUE;

-- 1 · Producción anual por municipio y cultivo, con el clima de ese año ───
-- rendimiento_t_ha es 0 cuando no hubo cosecha, como lo publica la EVA; estado_cosecha lo distingue. Para agrupar no se
-- promedia el rendimiento: es la suma de la producción entre la suma del área cosechada.
CREATE VIEW v_dashboard_agro AS
WITH produccion_anual AS (
    SELECT DISTINCT ON (fp.id_municipio, fp.id_cultivo, t.anio) fp.*, t.anio
    FROM fact_produccion_agricola fp
    JOIN dim_tiempo t ON t.id_tiempo = fp.id_tiempo
    ORDER BY fp.id_municipio, fp.id_cultivo, t.anio, t.es_cierre_anual DESC, fp.id_tiempo DESC
),
clima_anual AS (
    SELECT fc.id_municipio, t.anio,
           MAX(t.mes)                     AS ultimo_mes,
           AVG(fc.precipitacion_mm)       AS precipitacion_mm_prom,
           SUM(fc.precipitacion_mm)       AS precipitacion_mm_total,
           AVG(fc.temperatura_media_c)    AS temperatura_media_c,
           AVG(fc.temperatura_max_c)      AS temperatura_max_c,
           AVG(fc.temperatura_min_c)      AS temperatura_min_c,
           AVG(fc.humedad_relativa_pct)   AS humedad_relativa_pct,
           AVG(fc.brillo_solar_horas_dia) AS brillo_solar_horas_dia,
           MIN(fc.spi_3)                  AS spi_3_minimo
    FROM fact_clima_municipio fc
    JOIN dim_tiempo t ON t.id_tiempo = fc.id_tiempo
    GROUP BY fc.id_municipio, t.anio
)
SELECT m.codigo_divipola,
       m.nombre_municipio,
       m.nombre_departamento,
       m.nombre_region,
       m.latitud_centroide,
       m.longitud_centroide,
       c.nombre_cultivo,
       COALESCE(c.tipo_ciclo, 'sin dato') AS tipo_ciclo,
       p.anio,
       p.area_sembrada_ha,
       p.area_cosechada_ha,
       p.produccion_total_ton,
       COALESCE(p.rendimiento_t_ha, 0) AS rendimiento_t_ha,
       ca.precipitacion_mm_prom,
       ca.precipitacion_mm_total,
       ca.temperatura_media_c,
       ca.temperatura_max_c,
       ca.temperatura_min_c,
       ca.anio                AS clima_fuente_anio,
       ca.ultimo_mes          AS clima_fuente_mes,
       ca.humedad_relativa_pct,
       ca.brillo_solar_horas_dia,
       COALESCE(c.familia_botanica, 'Sin dato') AS grupo_cultivo,
       CASE WHEN p.area_cosechada_ha > 0 THEN 'Cosechado' ELSE 'Sin cosecha' END AS estado_cosecha,
       ca.spi_3_minimo
FROM produccion_anual p
JOIN v_municipio m ON m.codigo_divipola = p.id_municipio
JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo
LEFT JOIN clima_anual ca ON ca.id_municipio = p.id_municipio AND ca.anio = p.anio;

-- 2 · Lluvia medida en cada estación del IDEAM ───────────────────────────
-- La temperatura, la humedad y el brillo solar son estimados para el punto de la estación. Para mapas y series
-- completas se usa v_clima_municipal.
CREATE VIEW v_monitor_climatico AS
SELECT m.codigo_divipola,
       m.nombre_municipio,
       m.nombre_departamento,
       m.nombre_region,
       m.latitud_centroide,
       m.longitud_centroide,
       e.nombre_estacion,
       t.anio,
       t.mes,
       t.nombre_mes,
       t.trimestre,
       fc.precipitacion_mm,
       fc.temperatura_media_c,
       GREATEST(fc.temperatura_max_c, fc.temperatura_min_c) AS temperatura_max_c,
       LEAST(fc.temperatura_max_c, fc.temperatura_min_c)    AS temperatura_min_c,
       n.fase_enso,
       n.indice_oni,
       t.es_anio_nino,
       fc.humedad_relativa_pct,
       fc.brillo_solar_horas_dia,
       t.fecha
FROM fact_clima_mensual fc
JOIN dim_estacion_ideam e ON e.id_estacion = fc.id_estacion
JOIN v_municipio m ON m.codigo_divipola = fc.id_municipio
JOIN dim_tiempo t ON t.id_tiempo = fc.id_tiempo
JOIN v_enso_mensual n ON n.id_tiempo = fc.id_tiempo;

-- 3 · Real vs. predicho de la versión activa del pronóstico ──────────────
-- Backtest: predicción hecha sin conocer ese año, con su valor real. Años siguientes: escenario neutral, y el real
-- queda vacío porque todavía no ocurre. metricas_json trae solo el error del último año: completo se repetía en cada fila y
-- la vista pesaba 290 MB. El detalle está en v_metricas_modelo y v_cobertura_modelo.
CREATE VIEW v_predicciones_modelo AS
SELECT m.codigo_divipola,
       m.nombre_municipio,
       m.nombre_departamento,
       m.nombre_region,
       m.latitud_centroide,
       m.longitud_centroide,
       c.nombre_cultivo,
       p.anio,
       p.rendimiento_real,
       GREATEST(p.rendimiento_predicho, 0::double precision) AS rendimiento_predicho,
       ABS(p.rendimiento_real - GREATEST(p.rendimiento_predicho, 0::double precision)) AS error_absoluto,
       GREATEST(p.limite_inferior, 0::double precision) AS intervalo_confianza_inferior,
       GREATEST(p.limite_superior, 0::double precision) AS intervalo_confianza_superior,
       mv.nombre_modelo,
       jsonb_build_object('n', mv.metricas_json->'modelo'->'n', 'mae', mv.metricas_json->'modelo'->'mae',
                          'rmse', mv.metricas_json->'modelo'->'rmse', 'r2', mv.metricas_json->'modelo'->'r2') AS metricas_json,
       mv.fecha_entrenamiento,
       p.tipo,
       mv.id_version,
       mv.fecha_corte
FROM pred_pronostico p
JOIN model_version mv ON mv.id_version = p.id_version AND mv.activo AND mv.nombre_modelo = 'xgboost_pronostico'
JOIN v_municipio m ON m.codigo_divipola = p.id_municipio
JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo
WHERE p.tipo = 'backtest' OR p.escenario = 'Neutral';

-- Error del modelo y de dos métodos sencillos, medido en los mismos casos del último año con dato.
CREATE VIEW v_metricas_modelo AS
SELECT v.id_version,
       (v.metricas_json->'anios_datos'->>1)::int AS anio_evaluado,
       b.anios_adelante,
       b.casos_evaluados,
       x.metodo,
       (x.m->>'n')::int                AS numero_casos,
       (x.m->>'mae')::double precision  AS mae_t_ha,
       (x.m->>'rmse')::double precision AS rmse_t_ha,
       (x.m->>'r2')::double precision   AS r2
FROM model_version v
CROSS JOIN LATERAL (VALUES
    (1, 'Todas las cifras', v.metricas_json->'referencias' || jsonb_build_object('modelo', v.metricas_json->'modelo')),
    (1, 'Solo las que cambiaron', v.metricas_json->'actualizadas'),
    (1, 'Con las descartadas por la limpieza', v.metricas_json->'con_descartadas'),
    (2, 'Todas las cifras', v.metricas_json->'a_dos_anios')) AS b(anios_adelante, casos_evaluados, medidas)
CROSS JOIN LATERAL (VALUES
    ('Modelo Alpa', b.medidas->'modelo'),
    ('Repetir la última cifra', b.medidas->'anio_anterior'),
    ('Mediana histórica', b.medidas->'mediana_historica')) AS x(metodo, m)
WHERE v.activo AND v.nombre_modelo = 'xgboost_pronostico' AND x.m->>'n' IS NOT NULL;

-- Cuántas veces el valor real cayó dentro del rango del 90 %, en cada año de validación.
CREATE VIEW v_cobertura_modelo AS
SELECT v.id_version,
       (c->>'horizonte')::int                          AS anios_adelante,
       (c->>'anio')::int                               AS anio,
       (c->>'n')::int                                  AS numero_casos,
       (c->>'cobertura')::double precision              AS cobertura,
       (c->>'cobertura_actualizadas')::double precision AS cobertura_solo_las_que_cambiaron
FROM model_version v
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(v.metricas_json->'cobertura_por_anio', '[]')) AS c
WHERE v.activo AND v.nombre_modelo = 'xgboost_pronostico';

-- 4 · Sequía y exceso de lluvia, mes a mes ───────────────────────────────
-- Sale del Índice Estandarizado de Precipitación (OMM), no de un modelo: compara los últimos tres meses con lo que llovió
-- en esa época entre 1991 y 2020. score_probabilidad dice qué tan raro es (0,95: solo 5 de cada 100 años son más extremos).
CREATE VIEW v_alertas_climaticas AS
SELECT m.codigo_divipola,
       m.nombre_municipio,
       m.nombre_departamento,
       m.nombre_region,
       m.latitud_centroide,
       m.longitud_centroide,
       t.anio,
       t.mes,
       t.nombre_mes,
       CASE WHEN ABS(fc.spi_3) >= 1.5 THEN 'ALTO' WHEN ABS(fc.spi_3) >= 1 THEN 'MEDIO' ELSE 'BAJO' END AS nivel_riesgo,
       CASE WHEN fc.spi_3 <= -1 THEN 'SEQUIA' WHEN fc.spi_3 >= 1 THEN 'EXCESO_LLUVIA' ELSE 'NORMAL' END AS tipo_evento,
       ABS(2 * fc.percentil_lluvia_3m / 100 - 1) AS score_probabilidad,
       fc.clase_spi || ': de cada 100 años, en ' || ROUND(fc.percentil_lluvia_3m)
           || ' llueve eso o menos en los mismos tres meses' AS descripcion_generada,
       'Índice Estandarizado de Precipitación (SPI-3)'::text AS nombre_modelo,
       fc.spi_3,
       t.fecha
FROM fact_clima_municipio fc
JOIN v_municipio m ON m.codigo_divipola = fc.id_municipio
JOIN dim_tiempo t ON t.id_tiempo = fc.id_tiempo;

-- 5 · Clima mensual completo de los 1.122 municipios ─────────────────────
CREATE VIEW v_clima_municipal AS
SELECT m.*,
       t.fecha,
       t.anio,
       t.mes,
       t.nombre_mes,
       fc.precipitacion_mm,
       fc.precipitacion_normal_mm,
       fc.precipitacion_mm - fc.precipitacion_normal_mm AS diferencia_con_lo_normal_mm,
       fc.spi_3,
       fc.clase_spi,
       fc.percentil_lluvia_3m,
       fc.temperatura_media_c,
       fc.temperatura_max_c,
       fc.temperatura_min_c,
       fc.anomalia_temperatura_c,
       fc.humedad_relativa_pct,
       fc.brillo_solar_horas_dia,
       n.fase_enso,
       n.indice_oni,
       n.mes_indice
FROM fact_clima_municipio fc
JOIN v_municipio m ON m.codigo_divipola = fc.id_municipio
JOIN dim_tiempo t ON t.id_tiempo = fc.id_tiempo
JOIN v_enso_mensual n ON n.id_tiempo = fc.id_tiempo;

-- 6 · Pronóstico de los próximos años, con sus escenarios ────────────────
CREATE VIEW v_pronosticos AS
SELECT m.*,
       c.nombre_cultivo,
       p.anio,
       p.escenario,
       p.rendimiento_predicho,
       p.limite_inferior,
       p.limite_superior,
       p.referencia_t_ha,
       p.referencia_anio,
       CASE WHEN p.limite_superior < p.referencia_t_ha THEN 'Revisar' ELSE 'Monitorear' END AS prioridad_revision,
       mv.id_version,
       mv.fecha_corte
FROM pred_pronostico p
JOIN model_version mv ON mv.id_version = p.id_version AND mv.activo AND mv.nombre_modelo = 'xgboost_pronostico'
JOIN v_municipio m ON m.codigo_divipola = p.id_municipio
JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo
WHERE p.tipo = 'pronostico' AND p.referencia_t_ha IS NOT NULL;

-- 7 · Mercado, insumos, suelo y censo ────────────────────────────────────
CREATE VIEW v_precios_mayoristas AS
SELECT m.*,
       ca.nombre_central,
       pr.nombre_producto,
       c.nombre_cultivo,
       t.fecha,
       t.anio,
       t.mes,
       f.precio_min_cop_kg,
       f.precio_max_cop_kg,
       f.precio_promedio_cop_kg
FROM fact_precios_mayoristas f
JOIN dim_central_abastos ca ON ca.id_central = f.id_central
JOIN v_municipio m ON m.codigo_divipola = ca.id_municipio
JOIN dim_producto_mayorista pr ON pr.id_producto = f.id_producto
JOIN dim_cultivo c ON c.id_cultivo = pr.id_cultivo
JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo;

CREATE VIEW v_abastecimiento AS
SELECT m.*,
       ca.nombre_central,
       pr.nombre_producto,
       c.nombre_cultivo,
       t.fecha,
       t.anio,
       t.mes,
       f.toneladas
FROM fact_abastecimiento f
JOIN dim_central_abastos ca ON ca.id_central = f.id_central
JOIN v_municipio m ON m.codigo_divipola = ca.id_municipio
JOIN dim_producto_mayorista pr ON pr.id_producto = f.id_producto
JOIN dim_cultivo c ON c.id_cultivo = pr.id_cultivo
JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo;

-- El índice es nacional y la tabla lo repite por región: aquí sale una sola vez.
CREATE VIEW v_precios_insumos AS
SELECT DISTINCT
       t.fecha,
       t.anio,
       t.mes,
       f.tipo_insumo,
       f.nombre_insumo,
       f.precio_cop_unidad AS indice,
       f.unidad_medida
FROM fact_precios_insumos f
JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
WHERE NOT f.es_sintetico;

-- Precio en pesos de una presentación. No se promedian insumos ni presentaciones distintas: un litro no es un bulto.
CREATE VIEW v_precios_insumos_departamento AS
SELECT t.fecha,
       t.anio,
       t.mes,
       f.id_departamento AS codigo_departamento,
       d.nombre_departamento,
       i.tipo_insumo,
       i.nombre_insumo,
       i.presentacion,
       f.precio_cop,
       f.numero_articulos
FROM fact_precio_insumo_departamento f
JOIN dim_insumo i ON i.id_insumo = f.id_insumo
JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
JOIN (SELECT DISTINCT id_departamento, nombre_departamento FROM dim_municipio) d ON d.id_departamento = f.id_departamento;

CREATE VIEW v_aptitud_suelo AS
SELECT m.*,
       c.nombre_cultivo,
       f.alcance,
       f.clase_aptitud,
       f.pct_alta,
       f.pct_media,
       f.pct_baja,
       f.pct_no_apta,
       f.pct_exclusion_legal
FROM fact_aptitud_suelo f
JOIN v_municipio m ON m.codigo_divipola = f.id_municipio
JOIN dim_cultivo c ON c.id_cultivo = f.id_cultivo;

CREATE VIEW v_censo_agropecuario AS
SELECT m.*,
       f.anio_censo,
       f.area_total_ha,
       f.area_agropecuaria_ha,
       f.area_bosques_ha,
       f.area_no_agropecuaria_ha,
       f.area_otros_usos_ha,
       f.area_pastos_ha,
       f.area_rastrojo_ha,
       f.area_agricola_ha,
       f.area_infraestructura_ha,
       f.area_cultivos_ha,
       f.area_descanso_ha,
       f.area_barbecho_ha
FROM fact_censo_agropecuario f
JOIN v_municipio m ON m.codigo_divipola = f.id_municipio;

-- 8 · Precios mayoristas de cada día y su pronóstico ─────────────────────
CREATE VIEW v_precios_diarios AS
SELECT m.*,
       ca.nombre_central,
       p.nombre AS nombre_producto,
       p.grupo  AS grupo_producto,
       COALESCE(c.nombre_cultivo, 'Sin cultivo en la EVA') AS nombre_cultivo,
       f.fecha,
       f.precio_min_kg  AS precio_min_cop_kg,
       f.precio_max_kg  AS precio_max_cop_kg,
       f.precio_prom_kg AS precio_promedio_cop_kg,
       CASE WHEN f.precio_min_kg IS NOT NULL AND f.precio_max_kg IS NOT NULL THEN 'Mínimo y máximo'
            WHEN f.precio_max_kg IS NOT NULL THEN 'Solo máximo'
            WHEN f.precio_min_kg IS NOT NULL THEN 'Solo mínimo'
            ELSE 'Solo promedio' END AS rango_publicado
FROM fact_precio_diario f
JOIN dim_central_abastos ca ON ca.id_central = f.id_central
JOIN v_municipio m ON m.codigo_divipola = ca.id_municipio
JOIN dim_producto_precio p ON p.id_producto = f.id_producto
LEFT JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo;

-- Los dos límites buscan contener el precio 8 de cada 10 veces; en la prueba lo lograron unas 7 (docs/alpa/precios.md). Donde
-- el modelo no supera a repetir el último precio, se publica ese precio y metodo lo dice.
CREATE VIEW v_pronostico_precios AS
SELECT m.*,
       ca.nombre_central,
       p.nombre AS nombre_producto,
       p.grupo  AS grupo_producto,
       COALESCE(c.nombre_cultivo, 'Sin cultivo en la EVA') AS nombre_cultivo,
       f.fecha_base     AS fecha_ultimo_precio,
       f.precio_base_kg AS ultimo_precio_cop_kg,
       f.fecha_objetivo AS fecha,
       f.horizonte_dias AS dias_habiles_adelante,
       f.precio_pred_kg AS precio_pronosticado_cop_kg,
       f.p10_kg         AS limite_inferior_cop_kg,
       f.p90_kg         AS limite_superior_cop_kg,
       CASE f.metodo WHEN 'naive' THEN 'Repetir el último precio' ELSE 'Modelo Alpa' END AS metodo,
       f.confianza,
       f.id_version
FROM pred_precio f
JOIN dim_central_abastos ca ON ca.id_central = f.id_central
JOIN v_municipio m ON m.codigo_divipola = ca.id_municipio
JOIN dim_producto_precio p ON p.id_producto = f.id_producto
LEFT JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo;

-- Error de cada producto en la validación. Con mejora_pct negativa, el modelo falla más que repetir el último precio.
CREATE VIEW v_metricas_precios AS
SELECT v.id_version,
       p.nombre AS nombre_producto,
       (x.m->>'n')::int AS numero_casos,
       (x.m->>'mae_modelo')::double precision * 100 AS error_modelo_pct,
       (x.m->>'mae_naive')::double precision * 100  AS error_ultimo_precio_pct,
       (x.m->>'mejora')::double precision * 100     AS mejora_pct
FROM model_version v
CROSS JOIN LATERAL jsonb_each(v.metricas_json->'por_producto') AS x(id_producto, m)
JOIN dim_producto_precio p ON p.id_producto = x.id_producto::int
WHERE v.activo AND v.nombre_modelo = 'xgboost_precio_diario';

-- Último precio de cada producto en cada mercado, con su cambio frente al anterior y al de siete días antes. La usa la web.
CREATE VIEW v_precio_actual AS
SELECT ca.id_central,
       ca.nombre_central      AS mercado,
       ca.ciudad,
       ca.id_municipio,
       ca.id_departamento,
       ca.nombre_departamento AS departamento,
       p.id_producto,
       p.nombre               AS producto,
       p.grupo,
       u.fecha,
       u.precio_prom_kg,
       u.precio_min_kg,
       u.precio_max_kg,
       a.precio_prom_kg       AS precio_anterior,
       a.fecha                AS fecha_anterior,
       (u.precio_prom_kg - a.precio_prom_kg) / a.precio_prom_kg * 100 AS var_dia_pct,
       s.precio_prom_kg       AS precio_7d,
       (u.precio_prom_kg - s.precio_prom_kg) / s.precio_prom_kg * 100 AS var_7d_pct,
       (now() AT TIME ZONE 'America/Bogota')::date - u.fecha AS dias_atraso
FROM dim_central_abastos ca
CROSS JOIN dim_producto_precio p
CROSS JOIN LATERAL (
    SELECT f.fecha, f.precio_prom_kg, f.precio_min_kg, f.precio_max_kg FROM fact_precio_diario f
    WHERE f.id_producto = p.id_producto AND f.id_central = ca.id_central
    ORDER BY f.fecha DESC LIMIT 1
) u
LEFT JOIN LATERAL (
    SELECT f.fecha, f.precio_prom_kg FROM fact_precio_diario f
    WHERE f.id_producto = p.id_producto AND f.id_central = ca.id_central AND f.fecha < u.fecha
    ORDER BY f.fecha DESC LIMIT 1
) a ON TRUE
LEFT JOIN LATERAL (
    SELECT f.precio_prom_kg FROM fact_precio_diario f
    WHERE f.id_producto = p.id_producto AND f.id_central = ca.id_central AND f.fecha <= u.fecha - 7
    ORDER BY f.fecha DESC LIMIT 1
) s ON TRUE;

-- Bitácora de las cargas de precios sin los textos de error, que son internos.
CREATE VIEW v_ingest_run AS
SELECT id, fuente, started_at, finished_at, status, filas_nuevas, fecha_dato_max, source_last_modified
FROM ingest_run
WHERE fuente NOT LIKE 'alerta:%';
