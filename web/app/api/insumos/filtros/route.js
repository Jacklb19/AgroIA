import { CACHE_5_MIN, ruta } from "@/lib/api";
import { consultarSiExiste } from "@/lib/db";
import { DEPARTAMENTOS, MESES, departamentoDe, nombreTipo } from "@/lib/insumos";
import { SIN_TILDES } from "@/lib/precios";

const SQL = `
  WITH ${MESES},
  activos AS (SELECT DISTINCT id_insumo, id_departamento FROM fact_precio_insumo_departamento JOIN meses USING (id_tiempo))
  SELECT
    (SELECT json_agg(tipo_insumo ORDER BY ${SIN_TILDES("tipo_insumo")})
     FROM (SELECT DISTINCT tipo_insumo FROM dim_insumo WHERE id_insumo IN (SELECT id_insumo FROM activos)) x) AS tipos,
    (SELECT json_agg(d ORDER BY ${SIN_TILDES("d.nombre_departamento")})
     FROM ${DEPARTAMENTOS} d WHERE d.id_departamento IN (SELECT id_departamento FROM activos)) AS departamentos`;

/* Lo que se puede elegir en los filtros de insumos: solo lo que tiene precios en el último año. */
export const GET = ruta("insumos_filtros", async () => {
  const [r] = await consultarSiExiste(SQL);
  return { fromDB: true, tipos: (r?.tipos ?? []).map(nombreTipo), departamentos: (r?.departamentos ?? []).map(departamentoDe) };
}, { cache: CACHE_5_MIN });
