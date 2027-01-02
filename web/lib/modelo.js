import { redondear } from "./api.js";

/* Fragmentos de SQL y utilidades que comparten las rutas que leen el pronóstico
   (models/train_pronostico.py → tablas model_version y pred_pronostico).

   Cada una hace una sola consulta: ocupa una conexión, evita viajes de ida y vuelta y no mezcla dos versiones del
   modelo si una nueva se activa en ese instante. */

export const MODELO = "xgboost_pronostico";

const ACTIVA = `FROM model_version mv WHERE mv.nombre_modelo = '${MODELO}' AND mv.activo ORDER BY mv.id_version DESC LIMIT 1`;

/* id de la versión activa, para usar como subconsulta. */
export const VERSION_ACTIVA = `(SELECT mv.id_version ${ACTIVA})`;

/* Versión activa como objeto. La procedencia se lee a través de to_jsonb() para que una base sin la migración 004
   responda null en esos campos en lugar de fallar. */
export const VERSION_JSON = `(
  SELECT json_build_object(
    'id', mv.id_version, 'fecha', mv.fecha_entrenamiento, 'metricas', mv.metricas_json,
    'fecha_corte', to_jsonb(mv)->>'fecha_corte', 'fuentes', to_jsonb(mv)->'fuentes')
  ${ACTIVA}
)`;

/* Rendimiento real: producción ÷ área cosechada. La columna rendimiento_t_ha de datos cargados antes de la
   corrección está inflada, así que siempre se calcula. */
export const RENDIMIENTO_REAL = `CASE WHEN f.area_cosechada_ha > 0 AND f.produccion_total_ton > 0
  THEN f.produccion_total_ton / f.area_cosechada_ha END`;

/* Con qué se compara el pronóstico `p`: el último rendimiento que el modelo aceptó y su año. No es siempre el último de la
   EVA, porque el entrenador descarta los años en que el rendimiento o el área parecen errores de reporte. Con to_jsonb(), una base sin la migración 009
   da null en lugar de fallar. */
export const REFERENCIA      = "(to_jsonb(p)->>'referencia_t_ha')::float8";
export const REFERENCIA_ANIO = "(to_jsonb(p)->>'referencia_anio')::int";

/* Último rendimiento publicado en la EVA para el pronóstico `p`, aunque el modelo lo haya descartado. */
export const ULTIMO_REAL = `(
  SELECT json_build_object('anio', t.anio, 'valor', ${RENDIMIENTO_REAL})
  FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
  WHERE f.id_municipio = p.id_municipio AND f.id_cultivo = p.id_cultivo AND ${RENDIMIENTO_REAL} IS NOT NULL
  ORDER BY t.anio DESC LIMIT 1)`;
export const ultimoReal = (u) => u && { anio: u.anio, valor: redondear(u.valor) };

/* Último año con cifras oficiales y año que se muestra si no se pide otro: el que está en curso o, si no tiene pronóstico, el más cercano
   que quede sin cifras oficiales. */
export const ANIO_OFICIAL = "(SELECT MAX(t.anio) FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo)";
const ANIO_EN_CURSO = "EXTRACT(YEAR FROM NOW() AT TIME ZONE 'America/Bogota')::int";
export const ANIO_PROXIMO = `(
  SELECT COALESCE(MIN(p.anio) FILTER (WHERE p.anio > ${ANIO_OFICIAL} AND p.anio >= ${ANIO_EN_CURSO}), MAX(p.anio))
  FROM pred_pronostico p WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico')`;

/* Rendimiento máximo creíble de un cultivo: el doble del percentil 90 de lo registrado. Lo que lo supera suele venir de
   errores de reporte y se deja fuera de los rankings. */
export const TECHO_CREIBLE = (valor) => `2 * PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY ${valor})`;

const MINUSCULAS = new Set(["de", "del", "la", "las", "los", "el", "y", "e", "en"]);

/* "SAN JOSÉ DE CÚCUTA" → "San José de Cúcuta"; "BOGOTÁ, D.C." → "Bogotá, D.C." El archipiélago va con el nombre que se usa a diario:
   el completo no cabe en una lista ni en un rótulo. */
export function titulo(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("")
    .replace(/\bD\.c\./, "D.C.")
    .replace("Archipiélago de San Andrés, Providencia y Santa Catalina", "San Andrés y Providencia");
}

/* Un cambio de hasta este porcentaje frente al último rendimiento se cuenta como estable. */
export const CAMBIO_ESTABLE_PCT = 3;

/* Variabilidad histórica del rendimiento (coeficiente de variación) → nivel legible. */
export function variabilidad(valores) {
  const v = valores.filter((x) => x != null && Number.isFinite(x));
  if (v.length < 3) return null;
  const media = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - media) ** 2, 0) / (v.length - 1));
  const cv = media > 0 ? sd / media : 0;
  const nivel = cv < 0.15 ? "BAJO" : cv < 0.35 ? "MEDIO" : "ALTO";
  return { nivel, cv: +(cv * 100).toFixed(0), anios: v.length };
}
