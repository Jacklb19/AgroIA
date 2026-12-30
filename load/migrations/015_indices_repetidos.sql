-- 015 · Retira índices que no aportan: sus columnas son las primeras de otro índice de la misma tabla, que PostgreSQL usa igual.
-- Ocupaban 8,5 MB, y los planes gratuitos de Neon y Supabase dan 500 MB.

DROP INDEX IF EXISTS idx_pred_pronostico_consulta;      -- la restricción UNIQUE empieza por las mismas cuatro columnas
DROP INDEX IF EXISTS idx_fact_precios_id_central;       -- fact_precios_mayoristas_producto_key
DROP INDEX IF EXISTS idx_fact_prod_id_municipio;        -- la restricción UNIQUE de fact_produccion_agricola
DROP INDEX IF EXISTS idx_fact_clima_id_municipio;       -- idx_fact_clima_mun_tiempo
