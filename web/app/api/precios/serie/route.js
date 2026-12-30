import { CACHE_5_MIN, entero, parametros, quiereCsv, redondear, ruta } from "@/lib/api";
import { recorte } from "@/lib/copia";
import { descargaCsv } from "@/lib/csv";
import { consultarSiExiste } from "@/lib/db";
import { ErrorEntrada } from "@/lib/errores";
import { HACE_UNA_SEMANA, HACE_UN_DIA, HACE_UN_MES, ULTIMO_BOLETIN, actualizacion, hoyEnColombia, pesos, precioDe } from "@/lib/precios";

/* $1 = producto, $2 = mercado, $3 = días de historia, contados desde el último precio. Las métricas son las del modelo de
   precios: errores en escala logarítmica, que en estos tamaños equivalen al error relativo. */
const SQL = `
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

const COLUMNAS = ["Producto", "Mercado", "Fecha", "Tipo", "Precio mayorista (COP/kg)", "Mínimo", "Máximo", "Fuente"];

/* Un producto en un mercado: último precio, historia de ?dias= (90 si falta) y pronóstico de los próximos días hábiles. */
export const GET = ruta("precios_serie", async (request) => {
  const q = parametros(request);
  const producto = entero(q.get("producto"), "producto"), mercado = entero(q.get("mercado"), "mercado");
  const dias = q.get("dias") ? entero(q.get("dias"), "dias", { min: 7, max: 4000 }) : 90;
  const enCsv = quiereCsv(q);

  const [r] = await consultarSiExiste(SQL, [producto, mercado, dias]);
  if (!r) {
    const motivo = "No hay precios de ese producto en ese mercado.";
    if (enCsv) throw new ErrorEntrada(motivo, 404);     // no hay archivo que entregar
    return { fromDB: true, sin_datos: true, motivo };
  }
  const ultimo = precioDe(r.ultimo);
  const serie = r.serie.map((s) => ({ fecha: s.fecha, precio: pesos(s.precio), minimo: pesos(s.minimo), maximo: pesos(s.maximo) }));
  const pronostico = pronosticoDe(r.pronostico, r.metricas);
  if (enCsv) {
    const quien = [ultimo.producto.nombre, ultimo.mercado.nombre];
    return descargaCsv(`alpa-precio-${producto}-${mercado}-${ultimo.fecha}`, COLUMNAS, [
      ...serie.map((s) => [...quien, s.fecha, "Observado", s.precio, s.minimo, s.maximo, "SIPSA, DANE"]),
      ...(pronostico?.dias ?? []).map((d) => [...quien, d.fecha, d.sin_cambio ? "Repite el último precio" : "Pronóstico", d.precio, d.low, d.high, "Alpa"]),
    ]);
  }
  return {
    fromDB: true, ultimo, actualizacion: actualizacion(r.boletin), dias_sin_reportar: r.dias_sin_reportar, desde: r.desde,
    recorte_meses: recorte("precios"), serie, pronostico,
  };
}, { cache: CACHE_5_MIN });
