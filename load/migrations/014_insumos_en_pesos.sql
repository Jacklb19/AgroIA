-- 014 · Precio en pesos de los insumos agrícolas, por departamento y mes (SIPSA-I, DANE).
-- fact_precios_insumos sigue siendo el índice nacional del IPIA: son dos fuentes y dos unidades.

CREATE TABLE IF NOT EXISTS dim_insumo (
    id_insumo     SERIAL PRIMARY KEY,
    tipo_insumo   VARCHAR(40)  NOT NULL,
    nombre_insumo VARCHAR(200) NOT NULL,
    presentacion  VARCHAR(80)  NOT NULL,
    UNIQUE (tipo_insumo, nombre_insumo, presentacion)
);
COMMENT ON TABLE  dim_insumo IS 'Insumos, jornales, arriendos y servicios con precio en pesos. Cada presentación es un insumo distinto';
COMMENT ON COLUMN dim_insumo.presentacion IS 'Lo que se compra por ese precio: bulto, litro. En arriendos, jornales y servicios lo dice el nombre';

CREATE TABLE IF NOT EXISTS fact_precio_insumo_departamento (
    id_insumo        INT      NOT NULL REFERENCES dim_insumo(id_insumo),
    id_departamento  CHAR(2)  NOT NULL,
    id_tiempo        INT      NOT NULL REFERENCES dim_tiempo(id_tiempo),
    precio_cop       DOUBLE PRECISION NOT NULL CHECK (precio_cop > 0),
    numero_articulos SMALLINT NOT NULL CHECK (numero_articulos > 0),
    PRIMARY KEY (id_insumo, id_departamento, id_tiempo)
);
COMMENT ON TABLE  fact_precio_insumo_departamento IS 'Precio al por menor de cada insumo por departamento y mes, en pesos corrientes (SIPSA-I, DANE)';
COMMENT ON COLUMN fact_precio_insumo_departamento.id_departamento IS 'Código DANE del departamento';
COMMENT ON COLUMN fact_precio_insumo_departamento.precio_cop IS 'Promedio simple de las marcas que el DANE encontró ese mes; si cambian las marcas, el promedio también';
COMMENT ON COLUMN fact_precio_insumo_departamento.numero_articulos IS 'Cuántas marcas entraron en el promedio';
