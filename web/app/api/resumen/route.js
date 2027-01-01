import { CACHE_5_MIN, ruta } from "@/lib/api";
import { hayModelo } from "@/lib/asistente/clave";
import { consultar } from "@/lib/db";
import { VERSION_ACTIVA, titulo } from "@/lib/modelo";

/* Cifras de cobertura para el Inicio, calculadas sobre la base, y si el asistente ya puede responder. */
export const GET = ruta("resumen", async () => {
  const [cifras] = await consultar(`
    SELECT p.municipios, p.cultivos, p.combinaciones, f.anio_desde, f.anio_hasta, f.registros,
           s.municipios_sin_pronostico, s.departamentos_sin_pronostico
    FROM (
      SELECT COUNT(DISTINCT id_municipio)::int AS municipios, COUNT(DISTINCT id_cultivo)::int AS cultivos,
             COUNT(DISTINCT (id_municipio, id_cultivo))::int AS combinaciones
      FROM pred_pronostico WHERE id_version = ${VERSION_ACTIVA} AND tipo = 'pronostico'
    ) p
    CROSS JOIN (
      SELECT MIN(t.anio) AS anio_desde, MAX(t.anio) AS anio_hasta, COUNT(*)::int AS registros
      FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
    ) f
    CROSS JOIN (
      SELECT COALESCE(SUM(faltan), 0)::int AS municipios_sin_pronostico,
             COALESCE(json_agg(nombre_departamento ORDER BY nombre_departamento) FILTER (WHERE faltan = todos), '[]') AS departamentos_sin_pronostico
      FROM (
        SELECT nombre_departamento, COUNT(*) AS todos, COUNT(*) FILTER (WHERE NOT EXISTS (
                 SELECT 1 FROM pred_pronostico p
                 WHERE p.id_municipio = m.id_municipio AND p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico')) AS faltan
        FROM dim_municipio m GROUP BY nombre_departamento) d
    ) s
  `);
  return { fromDB: true, asistente: hayModelo(), ...cifras, departamentos_sin_pronostico: cifras.departamentos_sin_pronostico.map(titulo) };
}, { cache: CACHE_5_MIN });
