import { divipola, parametros, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { VERSION_ACTIVA } from "@/lib/modelo";

/* Cultivos con pronóstico. Con ?muni=<código DIVIPOLA> devuelve solo los de ese municipio, para no ofrecer
   combinaciones sin datos. */
export const GET = ruta("cultivos", async (request) => {
  const valor = parametros(request).get("muni");
  const muni = valor === null ? null : divipola(valor, "muni");
  const filas = await consultar(`
    SELECT c.id_cultivo AS id, c.nombre_cultivo AS nombre, c.tipo_ciclo AS ciclo
    FROM dim_cultivo c
    WHERE EXISTS (
      SELECT 1 FROM pred_pronostico p
      WHERE p.id_cultivo = c.id_cultivo AND p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico'
        AND ($1::text IS NULL OR p.id_municipio = $1)
    )
  `, [muni]);
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
});
