import { CACHE_5_MIN, anioDe, parametros, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { ANIO_PROXIMO, CAMBIO_ESTABLE_PCT, REFERENCIA, VERSION_ACTIVA, titulo } from "@/lib/modelo";
import { nivelSequia } from "@/lib/sequia";

const CAMBIO = `p.rendimiento_predicho / ${REFERENCIA} - 1`, ESTABLE = CAMBIO_ESTABLE_PCT / 100;

/* Cambio mediano esperado por municipio en ?anio= (por defecto, el próximo sin dato oficial) frente al último rendimiento
   que el modelo aceptó, sobre todos los cultivos del municipio, y cuántos de ellos bajan o suben más de CAMBIO_ESTABLE_PCT.
   Aparte, en `sequia`, la lluvia del último mes con datos en todos los municipios, tengan pronóstico o no. */
export const GET = ruta("mapa", async (request) => {
  const valor = parametros(request).get("anio");
  const [{ anio, filas, lluvia }] = await consultar(`
    WITH pedido AS (SELECT COALESCE($1::int, ${ANIO_PROXIMO}) AS anio)
    SELECT pedido.anio, (
      SELECT json_agg(x) FROM (
        SELECT m.id_municipio, m.nombre_municipio, m.nombre_departamento, m.latitud_centroide AS lat, m.longitud_centroide AS lon,
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${CAMBIO}) AS cambio, COUNT(*) AS cultivos,
               COUNT(*) FILTER (WHERE ${CAMBIO} < -${ESTABLE}) AS bajan, COUNT(*) FILTER (WHERE ${CAMBIO} > ${ESTABLE}) AS suben
        FROM pred_pronostico p JOIN dim_municipio m ON m.id_municipio = p.id_municipio
        WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico' AND p.escenario = 'Neutral' AND p.anio = pedido.anio
          AND ${REFERENCIA} > 0 AND m.latitud_centroide IS NOT NULL AND m.longitud_centroide IS NOT NULL
        GROUP BY m.id_municipio) x) AS filas, (
      SELECT json_build_object('anio', u.anio, 'mes', u.mes, 'filas', (
        SELECT json_agg(json_build_object('id_municipio', m.id_municipio, 'nombre_municipio', m.nombre_municipio, 'nombre_departamento', m.nombre_departamento,
                          'lat', m.latitud_centroide, 'lon', m.longitud_centroide, 'spi_3', s.spi_3) ORDER BY m.id_municipio)
        FROM fact_clima_municipio s JOIN dim_municipio m ON m.id_municipio = s.id_municipio
        WHERE s.id_tiempo = u.id_tiempo AND m.latitud_centroide IS NOT NULL AND m.longitud_centroide IS NOT NULL))
      FROM (SELECT t.id_tiempo, t.anio, t.mes FROM dim_tiempo t
            WHERE EXISTS (SELECT 1 FROM fact_clima_municipio s WHERE s.id_tiempo = t.id_tiempo)
            ORDER BY t.fecha DESC LIMIT 1) u) AS lluvia
    FROM pedido
  `, [valor ? anioDe(valor) : null]);

  const puntos = (filas || []).map((r) => {
    const cambio = redondear(r.cambio * 100, 1);
    return {
      id: r.id_municipio.trim(),
      municipio: titulo(r.nombre_municipio),
      departamento: titulo(r.nombre_departamento),
      lat: r.lat,
      lon: r.lon,
      cambio,
      cultivos: r.cultivos,
      bajan: r.bajan,
      suben: r.suben,
      tendencia: cambio > CAMBIO_ESTABLE_PCT ? "sube" : cambio < -CAMBIO_ESTABLE_PCT ? "baja" : "estable",
    };
  });
  const cuenta = (t) => puntos.filter((p) => p.tendencia === t).length;
  /* El nivel sale del valor guardado, para contar igual que Power BI. */
  const lugares = (lluvia?.filas || []).map((r) => ({
    id: r.id_municipio.trim(), municipio: titulo(r.nombre_municipio), departamento: titulo(r.nombre_departamento), lat: r.lat, lon: r.lon,
    spi_3: redondear(r.spi_3), nivel: nivelSequia(r.spi_3),
  }));
  const deNivel = (n) => lugares.filter((p) => p.nivel === n).length;
  return {
    fromDB: true, anio, puntos,
    resumen: { sube: cuenta("sube"), estable: cuenta("estable"), baja: cuenta("baja"), total: puntos.length },
    sequia: lugares.length ? {
      anio: lluvia.anio, mes: lluvia.mes, puntos: lugares,
      resumen: { extrema: deNivel("extrema"), sequia: deNivel("sequia"), normal: deNivel("normal"), lluvia: deNivel("lluvia"), total: lugares.length },
    } : null,
  };
}, { cache: CACHE_5_MIN });
