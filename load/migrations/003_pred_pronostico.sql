-- 003 · Versiona pred_pronostico, que hasta ahora creaba models/train_pronostico.py al guardar.
-- En una base que ya la tiene no cambia la tabla: solo agrega un índice y la regla de versión única.

CREATE TABLE IF NOT EXISTS pred_pronostico (
    id                   BIGSERIAL PRIMARY KEY,
    id_version           INT NOT NULL REFERENCES model_version(id_version),
    id_municipio         CHAR(5) NOT NULL REFERENCES dim_municipio(id_municipio),
    id_cultivo           INT NOT NULL REFERENCES dim_cultivo(id_cultivo),
    anio                 SMALLINT NOT NULL,
    tipo                 VARCHAR(12) NOT NULL CHECK (tipo IN ('backtest', 'pronostico')),
    escenario            VARCHAR(10) NOT NULL,
    rendimiento_predicho DOUBLE PRECISION NOT NULL,
    limite_inferior      DOUBLE PRECISION,
    limite_superior      DOUBLE PRECISION,
    rendimiento_real     DOUBLE PRECISION,
    shap_top             JSONB,
    UNIQUE (id_version, id_municipio, id_cultivo, anio, escenario)
);

CREATE INDEX IF NOT EXISTS idx_pred_pronostico_consulta
    ON pred_pronostico (id_version, id_municipio, id_cultivo, anio);

-- Precisión por cultivo y rankings: filtran por versión y cultivo, sin municipio.
CREATE INDEX IF NOT EXISTS idx_pred_pronostico_cultivo
    ON pred_pronostico (id_version, id_cultivo, tipo, anio);

-- Una sola versión activa por modelo. Si hubiera varias queda la más reciente, que es la que ya leía la web.
UPDATE model_version v SET activo = FALSE
WHERE v.activo AND EXISTS (
    SELECT 1 FROM model_version n
    WHERE n.nombre_modelo = v.nombre_modelo AND n.activo AND n.id_version > v.id_version
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_model_version_activa ON model_version (nombre_modelo) WHERE activo;
