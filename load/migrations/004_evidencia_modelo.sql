-- 004 · Procedencia de cada versión del modelo: es lo que la ficha municipal muestra como evidencia.
-- Las versiones anteriores quedan sin estos datos y la API responde "sin evidencia" para ellas.

ALTER TABLE model_version
    ADD COLUMN IF NOT EXISTS fecha_corte   DATE,
    ADD COLUMN IF NOT EXISTS fuentes       JSONB,
    ADD COLUMN IF NOT EXISTS commit_codigo VARCHAR(40),
    ADD COLUMN IF NOT EXISTS ejecucion     VARCHAR(200);

COMMENT ON COLUMN model_version.fecha_corte   IS 'Fecha de la información más reciente usada por el modelo; no es el año pronosticado';
COMMENT ON COLUMN model_version.fuentes       IS 'Lista de {nombre, fecha_disponible (AAAA-MM-DD), referencia}';
COMMENT ON COLUMN model_version.commit_codigo IS 'Commit del código que entrenó la versión';
COMMENT ON COLUMN model_version.ejecucion     IS 'Dónde se entrenó: "local" o el identificador del trabajo de ModelArts';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'model_version_fuentes_validas') THEN
        ALTER TABLE model_version ADD CONSTRAINT model_version_fuentes_validas CHECK (
            fuentes IS NULL OR (
                jsonb_typeof(fuentes) = 'array'
                AND jsonb_array_length(fuentes) > 0
                AND jsonb_array_length(fuentes) = jsonb_array_length(jsonb_path_query_array(fuentes,
                    '$[*] ? (@.nombre like_regex "[^ ]" && @.referencia like_regex "[^ ]" && @.fecha_disponible like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}$")'))
            )
        );
    END IF;
END $$;
