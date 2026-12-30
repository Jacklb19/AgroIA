import { CACHE_5_MIN, anioDe, parametros, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { ANIO_PROXIMO, CAMBIO_ESTABLE_PCT, REFERENCIA, VERSION_ACTIVA, titulo } from "@/lib/modelo";

/* Cambio mediano esperado por municipio en ?anio= (por defecto, el próximo sin dato oficial) frente al último rendimiento
   que el modelo aceptó, sobre todos los cultivos del municipio. */
export const GET = ruta("mapa", async (request) => {
  const valor = parametros(request).get("anio");
  const [{ anio, filas }] = await consultar(`
    WITH pedido AS (SELECT COALESCE($1::int, ${ANIO_PROXIMO}) AS anio)
    SELECT pedido.anio, (
      SELECT json_agg(x) FROM (
        SELECT m.nombre_municipio, m.nombre_departamento, m.latitud_centroide AS lat, m.longitud_centroide AS lon,
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY p.rendimiento_predicho / ${REFERENCIA} - 1) AS cambio,
               COUNT(*) AS cultivos
        FROM pred_pronostico p JOIN dim_municipio m ON m.id_municipio = p.id_municipio
        WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico' AND p.escenario = 'Neutral' AND p.anio = pedido.anio
          AND ${REFERENCIA} > 0 AND m.latitud_centroide IS NOT NULL AND m.longitud_centroide IS NOT NULL
        GROUP BY m.id_municipio) x) AS filas
    FROM pedido
  `, [valor ? anioDe(valor) : null]);

  const puntos = (filas || []).map((r) => {
    const cambio = redondear(r.cambio * 100, 1);
    return {
      municipio: titulo(r.nombre_municipio),
      departamento: titulo(r.nombre_departamento),
      lat: r.lat,
      lon: r.lon,
      cambio,
      cultivos: r.cultivos,
      tendencia: cambio > CAMBIO_ESTABLE_PCT ? "sube" : cambio < -CAMBIO_ESTABLE_PCT ? "baja" : "estable",
    };
  });
  const cuenta = (t) => puntos.filter((p) => p.tendencia === t).length;
  return {
    fromDB: true, anio, puntos,
    resumen: { sube: cuenta("sube"), estable: cuenta("estable"), baja: cuenta("baja"), total: puntos.length },
  };
}, { cache: CACHE_5_MIN });
