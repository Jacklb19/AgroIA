/* Precio en pesos de insumos, jornales, arriendos y servicios, por departamento y mes (SIPSA-I, DANE): tablas dim_insumo y
   fact_precio_insumo_departamento. El índice de la UPRA (/api/economia) es otra fuente y no está en pesos. */
import { redondear } from "./api.js";
import { titulo } from "./modelo.js";

/* Muchos insumos se reportan cada tres meses o más: en un año salen todos los que siguen vigentes. */
export const MESES_ACTIVO = 12;

/* Meses con precios en el último año, para empezar una consulta: WITH ${MESES}. La tabla no tiene un índice por mes, así
   que se lee entera una sola vez. */
export const MESES = `
  con_precio AS MATERIALIZED (SELECT id_tiempo FROM fact_precio_insumo_departamento GROUP BY id_tiempo),
  meses AS MATERIALIZED (
    SELECT t.id_tiempo, t.fecha, u.ultimo
    FROM con_precio JOIN dim_tiempo t USING (id_tiempo)
    CROSS JOIN (SELECT MAX(fecha) AS ultimo FROM con_precio JOIN dim_tiempo USING (id_tiempo)) u
    WHERE t.fecha > u.ultimo - INTERVAL '${MESES_ACTIVO} months'
  )`;

export const DEPARTAMENTOS = "(SELECT DISTINCT id_departamento, nombre_departamento FROM dim_municipio)";

export const nombreTipo = (tipo) => tipo.charAt(0).toUpperCase() + tipo.slice(1);

/* Las siglas de la presentación de un agroquímico van en mayúsculas: «Panzer 480 Sl» es «Panzer 480 SL». */
const conSiglas = (nombre) => nombre.replace(/ (?:Cs|Dc|Dp|Ec|Eo|Ew|Gb|Gr|Me|Od|Sb|Sc|Sg|Sl|Sp|Wg|Wp)(?!\p{L})/gu, (sigla) => sigla.toUpperCase());

/* En arriendos, jornales y servicios la unidad está en el nombre, y el DANE escribe «No aplica» en la presentación. */
export const insumoDe = (f) => ({
  id: f.id_insumo, nombre: conSiglas(f.nombre_insumo), presentacion: f.presentacion === "No aplica" ? null : f.presentacion, tipo: nombreTipo(f.tipo_insumo),
});

export const departamentoDe = (f) => ({ id: f.id_departamento, nombre: titulo(f.nombre_departamento) });

/* Frente al mismo mes del año anterior. `antes` es { precio, mes }; sin él no hay con qué comparar. */
export const cambioAnual = (precio, antes) => (antes ? { pct: redondear((precio / antes.precio - 1) * 100, 1), mes: antes.mes } : null);
