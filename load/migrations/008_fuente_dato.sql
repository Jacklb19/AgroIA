-- 008 · Manifiesto de fuentes: qué se descargó, de dónde, cuándo y con qué licencia.
-- La llena el ETL en cada carga. La leen /api/catalogo y /api/calidad, y de aquí sale la procedencia de cada
-- versión del modelo (model_version.fuentes).

CREATE TABLE IF NOT EXISTS fuente_dato (
    id_fuente        VARCHAR(40) PRIMARY KEY,
    nombre           TEXT NOT NULL,
    entidad          TEXT NOT NULL,
    referencia       TEXT NOT NULL,
    licencia         TEXT,
    tabla            VARCHAR(63),
    nivel            TEXT,
    periodo          TEXT,
    unidad           TEXT,
    fecha_version    DATE,
    fecha_disponible DATE,
    fecha_descarga   DATE NOT NULL,
    filas_origen     BIGINT CHECK (filas_origen >= 0),
    sha256           CHAR(64),
    es_sintetico     BOOLEAN NOT NULL DEFAULT FALSE,
    calidad          JSONB
);

COMMENT ON TABLE  fuente_dato IS 'Una fila por fuente con los datos de su última carga';
COMMENT ON COLUMN fuente_dato.id_fuente        IS 'Identificador en datos.gov.co o nombre corto (ONI, SIPSA, SIPRA)';
COMMENT ON COLUMN fuente_dato.referencia       IS 'Página pública o archivo de donde se descargó';
COMMENT ON COLUMN fuente_dato.nivel            IS 'Detalle geográfico: municipio, estación, central de abastos, país';
COMMENT ON COLUMN fuente_dato.periodo          IS 'Periodo que cubren los datos, por ejemplo 2019-2025';
COMMENT ON COLUMN fuente_dato.fecha_version    IS 'Última actualización que declara la fuente';
COMMENT ON COLUMN fuente_dato.fecha_disponible IS 'Fecha desde la que esa versión estaba disponible; respalda la fecha de corte del modelo';
COMMENT ON COLUMN fuente_dato.sha256           IS 'Huella del archivo descargado, para repetir la carga con los mismos datos';
COMMENT ON COLUMN fuente_dato.calidad          IS '{completitud_pct: {columna: %}, duplicados: n}';
