-- 010 · Los productos del SIPSA tienen su propia dimensión.
-- Hasta ahora cada producto ("Papa criolla", "Papa única") se guardaba en dim_cultivo como si fuera un cultivo, sin
-- ciclo ni grupo. Ahora cada producto apunta al cultivo de la EVA al que corresponde. Los precios ya cargados se
-- conservan, y id_cultivo sigue en la tabla para las consultas que lo usan.

CREATE TABLE IF NOT EXISTS dim_producto_mayorista (
    id_producto     SERIAL PRIMARY KEY,
    nombre_producto VARCHAR(100) NOT NULL UNIQUE,
    id_cultivo      INT NOT NULL REFERENCES dim_cultivo(id_cultivo)
);
CREATE INDEX IF NOT EXISTS idx_producto_mayorista_cultivo ON dim_producto_mayorista(id_cultivo);

INSERT INTO dim_producto_mayorista (nombre_producto, id_cultivo)
SELECT c.nombre_cultivo, c.id_cultivo
FROM dim_cultivo c
WHERE EXISTS (SELECT 1 FROM fact_precios_mayoristas f WHERE f.id_cultivo = c.id_cultivo)
ON CONFLICT (nombre_producto) DO NOTHING;

ALTER TABLE fact_precios_mayoristas ADD COLUMN IF NOT EXISTS id_producto INT REFERENCES dim_producto_mayorista(id_producto);
UPDATE fact_precios_mayoristas f SET id_producto = p.id_producto
FROM dim_cultivo c JOIN dim_producto_mayorista p ON p.nombre_producto = c.nombre_cultivo
WHERE c.id_cultivo = f.id_cultivo AND f.id_producto IS NULL;
ALTER TABLE fact_precios_mayoristas ALTER COLUMN id_producto SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fact_precios_id_producto ON fact_precios_mayoristas(id_producto);

-- Varios productos pueden ser del mismo cultivo: la clave pasa de cultivo a producto. Se busca por sus columnas
-- porque el nombre de la restricción cambia entre las bases existentes.
DO $$
DECLARE
    vieja TEXT;
BEGIN
    SELECT con.conname INTO vieja
    FROM pg_constraint con
    WHERE con.conrelid = 'fact_precios_mayoristas'::regclass AND con.contype = 'u'
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
           WHERE a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)) = ARRAY['id_central', 'id_cultivo', 'id_tiempo'];
    IF vieja IS NOT NULL THEN
        EXECUTE format('ALTER TABLE fact_precios_mayoristas DROP CONSTRAINT %I', vieja);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fact_precios_mayoristas_producto_key'
                   AND conrelid = 'fact_precios_mayoristas'::regclass) THEN
        ALTER TABLE fact_precios_mayoristas
            ADD CONSTRAINT fact_precios_mayoristas_producto_key UNIQUE (id_central, id_producto, id_tiempo);
    END IF;
END $$;

-- El abastecimiento se mide en otros mercados y con otros productos que los precios: va en su propia tabla.
CREATE TABLE IF NOT EXISTS fact_abastecimiento (
    id_central  INT NOT NULL REFERENCES dim_central_abastos(id_central),
    id_producto INT NOT NULL REFERENCES dim_producto_mayorista(id_producto),
    id_tiempo   INT NOT NULL REFERENCES dim_tiempo(id_tiempo),
    toneladas   DOUBLE PRECISION NOT NULL CHECK (toneladas >= 0),
    PRIMARY KEY (id_central, id_producto, id_tiempo)
);
CREATE INDEX IF NOT EXISTS idx_fact_abastecimiento_producto ON fact_abastecimiento(id_producto, id_tiempo);
CREATE INDEX IF NOT EXISTS idx_fact_abastecimiento_tiempo   ON fact_abastecimiento(id_tiempo);
COMMENT ON TABLE fact_abastecimiento IS 'Toneladas que llegaron a cada mercado en el mes (SIPSA, DANE)';

-- Ninguna carga llenó esta columna: guardaba vacíos o ceros. Solo se retira si es así.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fact_precios_mayoristas WHERE volumen_abastecimiento_ton > 0) THEN
        ALTER TABLE fact_precios_mayoristas DROP COLUMN volumen_abastecimiento_ton;
    END IF;
END $$;
