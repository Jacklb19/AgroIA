-- 005 · El índice de NOAA se llama indice_oni.
-- schema.sql de main lo guardaba como indice_spi (que es otro índice) y la base desplegada como indice_oni;
-- la web y el pronóstico ya leen indice_oni.

DO $$
DECLARE
    tiene_oni BOOLEAN := EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'fact_alerta_enso' AND column_name = 'indice_oni');
    tiene_spi BOOLEAN := EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'fact_alerta_enso' AND column_name = 'indice_spi');
BEGIN
    IF tiene_spi THEN
        -- La vista depende de la columna; R__1_vistas.sql la vuelve a crear en esta misma transacción.
        DROP VIEW IF EXISTS v_monitor_climatico;
        IF tiene_oni THEN
            UPDATE fact_alerta_enso SET indice_oni = COALESCE(indice_oni, indice_spi);
            ALTER TABLE fact_alerta_enso DROP COLUMN indice_spi;
        ELSE
            ALTER TABLE fact_alerta_enso RENAME COLUMN indice_spi TO indice_oni;
        END IF;
    ELSIF NOT tiene_oni THEN
        ALTER TABLE fact_alerta_enso ADD COLUMN indice_oni DOUBLE PRECISION;
    END IF;
END $$;

-- Columnas que ninguna fuente llenó nunca. Solo se retiran si están vacías.
DO $$
DECLARE
    col TEXT;
    con_datos BOOLEAN;
BEGIN
    FOREACH col IN ARRAY ARRAY['anomalia_precipitacion_pct', 'probabilidad_deficit_hidrico', 'probabilidad_exceso_hidrico'] LOOP
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = 'fact_alerta_enso' AND column_name = col) THEN
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM fact_alerta_enso WHERE %I IS NOT NULL)', col) INTO con_datos;
            IF NOT con_datos THEN
                EXECUTE format('ALTER TABLE fact_alerta_enso DROP COLUMN %I', col);
            END IF;
        END IF;
    END LOOP;
END $$;
