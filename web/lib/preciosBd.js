/* Las consultas de precios de cada día. Las usan /api/precios, /api/precios/serie y el asistente, para que digan lo mismo. */
import { redondear } from "./api.js";
import { recorte } from "./copia.js";
import { consultarSiExiste } from "./db.js";
import {
  DIAS_ACTIVA, HACE_UNA_SEMANA, HACE_UN_DIA, HACE_UN_MES, SIN_TILDES, ULTIMO_BOLETIN, actualizacion, hoyEnColombia, pesos, precioDe, sinTildes,
} from "./precios.js";

const POR_NOMBRE = `${SIN_TILDES("producto")}, ${SIN_TILDES("mercado")}, id_central`;
const VARIACION = "precio / (semana->>'precio')::float8";
export const ORDENES = {
  producto: POR_NOMBRE,
  sube: `${VARIACION} DESC NULLS LAST, ${POR_NOMBRE}`,
  baja: `${VARIACION} NULLS LAST, ${POR_NOMBRE}`,
  precio: `precio, ${POR_NOMBRE}`,
};

/* $1 = palabras buscadas en el nombre, $2 = grupo, $3 = departamento, $4 = mercado, $5 = producto (null: todos), $6 = límite.
   El último precio de cada producto en cada mercado se busca solo en los días recientes: leer toda la historia tardaría. */
const sql = (orden) => `
  WITH ultimo AS (
    SELECT DISTINCT ON (f.id_producto, f.id_central) f.*
    FROM fact_precio_diario f
    WHERE f.fecha > ${ULTIMO_BOLETIN} - ${DIAS_ACTIVA}
    ORDER BY f.id_producto, f.id_central, f.fecha DESC
  ),
  elegidos AS (
    SELECT u.id_producto, u.id_central, u.fecha, u.precio_prom_kg AS precio, u.precio_min_kg AS minimo, u.precio_max_kg AS maximo,
           p.nombre AS producto, p.grupo, c.nombre_central AS mercado, c.nombre_departamento AS departamento,
           ${HACE_UNA_SEMANA} AS semana
    FROM ultimo u
    JOIN dim_producto_precio p ON p.id_producto = u.id_producto
    JOIN dim_central_abastos c ON c.id_central = u.id_central
    WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) palabra WHERE strpos(${SIN_TILDES("p.nombre")}, palabra) = 0)
      AND ($2::text IS NULL OR p.grupo = $2)
      AND ($3::text IS NULL OR c.id_departamento = $3)
      AND ($4::int IS NULL OR c.id_central = $4)
      AND ($5::int IS NULL OR p.id_producto = $5)
  ),
  primeros AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY ${ORDENES[orden]}) AS orden FROM elegidos ORDER BY orden LIMIT $6
  )
  SELECT ${ULTIMO_BOLETIN}::text AS boletin,
    (SELECT json_build_object('precios', COUNT(*), 'productos', COUNT(DISTINCT id_producto), 'mercados', COUNT(DISTINCT id_central)) FROM elegidos) AS conteo,
    (SELECT json_agg(to_jsonb(u) || jsonb_build_object('dia', ${HACE_UN_DIA}, 'mes', ${HACE_UN_MES}) ORDER BY u.orden) FROM primeros u) AS filas`;

/* Último precio de cada producto en cada mercado que cumple el filtro. Sin `limite` los trae todos. */
export async function listaPrecios({ buscar = "", grupo = null, departamento = null, mercado = null, producto = null, orden = "producto", limite = null }) {
  const [r] = await consultarSiExiste(sql(orden), [
    sinTildes(buscar).split(/\s+/).filter(Boolean), grupo || null, departamento, mercado, producto, limite,
  ]);
  return { boletin: r?.boletin ?? null, conteo: r?.conteo ?? { precios: 0, productos: 0, mercados: 0 }, filas: (r?.filas ?? []).map(precioDe) };
}

/* $1 = producto, $2 = mercado, $3 = días de historia, contados desde el último precio. Las métricas son las del modelo de
   precios: errores en escala logarítmica, que en estos tamaños equivalen al error relativo. */
const SERIE = `
  WITH propios AS (SELECT * FROM fact_precio_diario WHERE id_producto = $1 AND id_central = $2),
  u AS (SELECT * FROM propios ORDER BY fecha DESC LIMIT 1)
  SELECT
    json_build_object('id_producto', p.id_producto, 'producto', p.nombre, 'grupo', p.grupo,
      'id_central', c.id_central, 'mercado', c.nombre_central, 'departamento', c.nombre_departamento, 'fecha', u.fecha,
      'precio', u.precio_prom_kg, 'minimo', u.precio_min_kg, 'maximo', u.precio_max_kg,
      'dia', ${HACE_UN_DIA}, 'semana', ${HACE_UNA_SEMANA}, 'mes', ${HACE_UN_MES}) AS ultimo,
    ${ULTIMO_BOLETIN}::text AS boletin, ${ULTIMO_BOLETIN} - u.fecha AS dias_sin_reportar,
    (SELECT MIN(fecha) FROM propios)::text AS desde,
    (SELECT json_agg(json_build_object('fecha', s.fecha, 'precio', s.precio_prom_kg, 'minimo', s.precio_min_kg, 'maximo', s.precio_max_kg) ORDER BY s.fecha)
     FROM propios s WHERE s.fecha > u.fecha - $3::int) AS serie,
    (SELECT json_agg(json_build_object('fecha', d.fecha_objetivo, 'dia_habil', d.horizonte_dias, 'precio', d.precio_pred_kg, 'bajo', d.p10_kg, 'alto', d.p90_kg,
                                       'metodo', d.metodo, 'confianza', d.confianza) ORDER BY d.fecha_objetivo)
     FROM pred_precio d WHERE d.id_producto = $1 AND d.id_central = $2 AND d.fecha_objetivo > u.fecha) AS pronostico,
    (SELECT json_build_object('producto', mv.metricas_json->'por_producto'->($1::int)::text, 'publicado', mv.metricas_json->'publicado') FROM model_version mv
     WHERE mv.nombre_modelo = 'xgboost_precio_diario' AND mv.activo ORDER BY mv.id_version DESC LIMIT 1) AS metricas
  FROM u JOIN dim_producto_precio p ON p.id_producto = u.id_producto JOIN dim_central_abastos c ON c.id_central = u.id_central`;

/* El pronóstico vigente: los días que aún no pasan. Con una copia vieja puede haber vencido entero, y eso se dice. */
function pronosticoDe(dias, metricas) {
  if (!dias?.length) return null;
  const hoy = hoyEnColombia();
  const pct = (v, decimales = 1) => (v == null ? null : redondear(v * 100, decimales));
  const { producto, publicado } = metricas ?? {};
  return {
    vence: dias.at(-1).fecha,
    modelo_desde: producto?.desde ?? null,
    error: producto?.mae_modelo == null || producto.mae_naive == null ? null
      : { modelo_pct: pct(producto.mae_modelo), sin_cambio_pct: pct(producto.mae_naive), n: producto.n },
    prueba: publicado?.mae_log_publicado == null || publicado.mae_log_naive == null ? null : {
      error_pct: pct(publicado.mae_log_publicado, 2), sin_cambio_pct: pct(publicado.mae_log_naive, 2), mejora_pct: pct(publicado.mejora),
      dentro_del_rango_pct: pct(publicado.cobertura_p10_p90), n: publicado.n,
    },
    dias: dias.filter((d) => d.fecha >= hoy).map((d) => ({
      fecha: d.fecha, dia_habil: d.dia_habil, precio: pesos(d.precio), low: pesos(d.bajo), high: pesos(d.alto), confianza: d.confianza,
      sin_cambio: d.metodo !== "xgboost",     // ahí el modelo no le ganó a repetir el último precio, y eso es lo que se publica
    })),
  };
}

/* Un producto en un mercado: último precio, historia de `dias` y pronóstico; null si ese mercado no lo reporta. */
export async function seriePrecio(producto, mercado, dias = 90) {
  const [r] = await consultarSiExiste(SERIE, [producto, mercado, dias]);
  if (!r) return null;
  return {
    ultimo: precioDe(r.ultimo), actualizacion: actualizacion(r.boletin), dias_sin_reportar: r.dias_sin_reportar, desde: r.desde,
    recorte_meses: recorte("precios"),
    serie: r.serie.map((s) => ({ fecha: s.fecha, precio: pesos(s.precio), minimo: pesos(s.minimo), maximo: pesos(s.maximo) })),
    pronostico: pronosticoDe(r.pronostico, r.metricas),
  };
}
