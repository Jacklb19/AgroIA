import { ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { VERSION_ACTIVA, titulo } from "@/lib/modelo";

/* Municipios con al menos un pronóstico en la versión activa del modelo. */
export const GET = ruta("municipios", async () => {
  const filas = await consultar(`
    SELECT m.id_municipio, m.nombre_municipio, m.nombre_departamento
    FROM dim_municipio m
    WHERE EXISTS (
      SELECT 1 FROM pred_pronostico p
      WHERE p.id_municipio = m.id_municipio AND p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico'
    )
  `);
  return filas
    .map((r) => ({
      id: r.id_municipio.trim(),
      nombre: titulo(r.nombre_municipio),
      departamento: titulo(r.nombre_departamento),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
});
