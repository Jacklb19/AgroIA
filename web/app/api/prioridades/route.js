import { CACHE_5_MIN, anioDe, entero, parametros, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { ErrorEntrada } from "@/lib/errores";
import { REVISAR, evidenciaCompleta, evidenciaDe, prioridadDe } from "@/lib/evidencia";
import { REFERENCIA, REFERENCIA_ANIO, ULTIMO_REAL, VERSION_ACTIVA, VERSION_JSON, titulo, ultimoReal } from "@/lib/modelo";

/* $1 = departamento, $2 = cultivo, $3 = año (null: todos), $4 = límite. "revisar" es null si falta la referencia o el rango.
   El área y la lluvia reciente se buscan solo para las filas que se devuelven. */
const SQL = `
  WITH regla AS (
    SELECT x.*, ${REVISAR("x.high", "x.referencia")} AS revisar
    FROM (
      SELECT p.id_municipio, p.id_cultivo, p.anio, p.rendimiento_predicho AS yhat, p.limite_inferior AS low, p.limite_superior AS high,
             ${REFERENCIA} AS referencia, ${REFERENCIA_ANIO} AS referencia_anio
      FROM pred_pronostico p
      WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico' AND p.escenario = 'Neutral'
        AND ($1::text IS NULL OR LEFT(p.id_municipio, 2) = $1)
        AND ($2::int IS NULL OR p.id_cultivo = $2)
        AND ($3::int IS NULL OR p.anio = $3)) x
  ),
  primeras AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY revisar DESC, yhat / NULLIF(referencia, 0), id_municipio, id_cultivo, anio) AS orden
    FROM regla WHERE revisar IS NOT NULL
    ORDER BY orden LIMIT $4
  )
  SELECT ${VERSION_JSON} AS version,
    (SELECT json_build_object('revisar', COUNT(*) FILTER (WHERE revisar), 'monitorear', COUNT(*) FILTER (WHERE NOT revisar),
                              'sin_evidencia', COUNT(*) FILTER (WHERE revisar IS NULL), 'total', COUNT(*))
     FROM regla) AS conteo,
    (SELECT json_agg(
       json_build_object(
         'id_municipio', p.id_municipio, 'municipio', m.nombre_municipio, 'departamento', m.nombre_departamento,
         'id_cultivo', p.id_cultivo, 'cultivo', c.nombre_cultivo, 'ciclo', c.tipo_ciclo, 'anio', p.anio,
         'yhat', p.yhat, 'low', p.low, 'high', p.high, 'referencia', p.referencia, 'referencia_anio', p.referencia_anio,
         'ultimo_real', ${ULTIMO_REAL},
         'area', (SELECT json_build_object('ha', f.area_cosechada_ha, 'anio', t.anio)
                  FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
                  WHERE f.id_municipio = p.id_municipio AND f.id_cultivo = p.id_cultivo AND f.area_cosechada_ha > 0
                  ORDER BY t.anio DESC LIMIT 1),
         'sequia', (SELECT json_build_object('spi_3', s.spi_3, 'clase', s.clase_spi, 'anio', t.anio, 'mes', t.mes)
                    FROM fact_clima_municipio s JOIN dim_tiempo t ON t.id_tiempo = s.id_tiempo
                    WHERE s.id_municipio = p.id_municipio ORDER BY t.fecha DESC LIMIT 1))
       ORDER BY p.orden)
     FROM primeras p
     JOIN dim_municipio m ON m.id_municipio = p.id_municipio
     JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo) AS filas`;

/* Qué pronósticos revisar primero, con ?departamento= (dos dígitos), ?cultivo=, ?anio= y ?limite= opcionales. Es un orden,
   no un puntaje: primero los que cumplen la regla de prioridadDe() y después los de mayor caída esperada. */
export const GET = ruta("prioridades", async (request) => {
  const q = parametros(request);
  const departamento = q.get("departamento") || null;
  if (departamento && !/^\d{2}$/.test(departamento)) {
    throw new ErrorEntrada("departamento debe ser el código DIVIPOLA de dos dígitos, enviado como texto.");
  }
  const cultivo = q.get("cultivo") ? entero(q.get("cultivo"), "cultivo") : null;
  const anio = q.get("anio") ? anioDe(q.get("anio")) : null;
  const limite = q.get("limite") ? entero(q.get("limite"), "limite", { max: 100 }) : 20;

  const [{ version, conteo, filas }] = await consultar(SQL, [departamento, cultivo, anio, limite]);
  const evidencia = evidenciaDe(version);
  if (!evidenciaCompleta(evidencia)) {
    return { fromDB: true, conteo: { revisar: 0, monitorear: 0, sin_evidencia: conteo.total, total: conteo.total }, filas: [] };
  }
  return {
    fromDB: true,
    conteo,
    filas: (filas || []).map((f) => ({
      municipio: { id: f.id_municipio, nombre: titulo(f.municipio), departamento: titulo(f.departamento) },
      cultivo: { id: f.id_cultivo, nombre: f.cultivo, ciclo: f.ciclo },
      anio: f.anio,
      yhat: redondear(f.yhat),
      low: redondear(f.low),
      high: redondear(f.high),
      cambio_pct: f.referencia ? redondear((f.yhat / f.referencia - 1) * 100, 1) : null,
      ultimo_real: ultimoReal(f.ultimo_real),
      area: f.area && { ha: redondear(f.area.ha), anio: f.area.anio },
      sequia: f.sequia && { ...f.sequia, spi_3: redondear(f.sequia.spi_3) },
      prioridad_revision: prioridadDe({
        evidencia, high: redondear(f.high), referencia: { valor: redondear(f.referencia), anio: f.referencia_anio },
      }),
    })),
  };
}, { cache: CACHE_5_MIN });
