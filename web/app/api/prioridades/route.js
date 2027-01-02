import { CACHE_5_MIN, anioDe, codigoDepartamento, entero, opcion, parametros, quiereCsv, redondear, ruta } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { consultar } from "@/lib/db";
import { REVISAR, evidenciaCompleta, evidenciaDe, prioridadDe } from "@/lib/evidencia";
import { ANIO_PROXIMO, REFERENCIA, REFERENCIA_ANIO, ULTIMO_REAL, VERSION_ACTIVA, VERSION_JSON, titulo, ultimoReal } from "@/lib/modelo";
import { SPI_EXTREMA, SPI_SEQUIA, claseSequia } from "@/lib/sequia";

/* Última área cosechada de la fila `x`, por el índice. */
const AREA = (x, campos) => `(SELECT ${campos}
                  FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
                  WHERE f.id_municipio = ${x}.id_municipio AND f.id_cultivo = ${x}.id_cultivo AND f.area_cosechada_ha > 0
                  ORDER BY t.anio DESC LIMIT 1)`;

/* $1 = departamento, $2 = cultivo, $3 = año (null: todos), $4 = límite (null: todas, para el CSV, que no lleva el último
   rendimiento), $5 = área mínima en hectáreas (null: cualquiera). "revisar" es null si falta la referencia o el rango.
   `sequia` deja solo los municipios con sequía en el último mes y los ordena por su severidad y después por el área. */
const sql = (sequia) => `
  WITH ${sequia ? `pedido AS (SELECT COALESCE($3::int, ${ANIO_PROXIMO}) AS anio),
  secos AS (
    SELECT s.id_municipio, s.spi_3 FROM fact_clima_municipio s
    WHERE s.spi_3 <= ${SPI_SEQUIA} AND s.id_tiempo = (
      SELECT t.id_tiempo FROM dim_tiempo t WHERE EXISTS (SELECT 1 FROM fact_clima_municipio c WHERE c.id_tiempo = t.id_tiempo)
      ORDER BY t.fecha DESC LIMIT 1)
  )` : "pedido AS (SELECT $3::int AS anio)"},
  extensas AS (
    SELECT id_municipio, id_cultivo FROM (
      SELECT DISTINCT ON (f.id_municipio, f.id_cultivo) f.id_municipio, f.id_cultivo, f.area_cosechada_ha AS ha
      FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
      WHERE f.area_cosechada_ha > 0 AND $5::float8 IS NOT NULL
      ORDER BY f.id_municipio, f.id_cultivo, t.anio DESC) a
    WHERE ha >= $5
  ),
  regla AS (
    SELECT x.*, ${REVISAR("x.high", "x.referencia")} AS revisar
    FROM (
      SELECT p.id_municipio, p.id_cultivo, p.anio, p.rendimiento_predicho AS yhat, p.limite_inferior AS low, p.limite_superior AS high,
             ${REFERENCIA} AS referencia, ${REFERENCIA_ANIO} AS referencia_anio
             ${sequia ? `, s.spi_3, ${AREA("p", "f.area_cosechada_ha")} AS ha` : ""}
      FROM pred_pronostico p ${sequia ? "JOIN secos s ON s.id_municipio = p.id_municipio" : ""}
      WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico' AND p.escenario = 'Neutral'
        AND ($1::text IS NULL OR LEFT(p.id_municipio, 2) = $1)
        AND ($2::int IS NULL OR p.id_cultivo = $2)
        AND ((SELECT anio FROM pedido) IS NULL OR p.anio = (SELECT anio FROM pedido))
        AND ($5::float8 IS NULL OR (p.id_municipio, p.id_cultivo) IN (SELECT id_municipio, id_cultivo FROM extensas))
      OFFSET 0) x      -- OFFSET 0: el área se busca una sola vez por fila
  ),
  primeras AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY ${sequia ? `spi_3 > ${SPI_EXTREMA}, ha DESC NULLS LAST, spi_3` : "revisar DESC, yhat / NULLIF(referencia, 0)"},
                                    id_municipio, id_cultivo, anio) AS orden
    FROM regla WHERE revisar IS NOT NULL
    ORDER BY orden LIMIT $4
  ),
  lluvia AS MATERIALIZED (
    SELECT id_municipio, (SELECT json_build_object('spi_3', s.spi_3, 'clase', s.clase_spi, 'anio', t.anio, 'mes', t.mes)
                          FROM fact_clima_municipio s JOIN dim_tiempo t ON t.id_tiempo = s.id_tiempo
                          WHERE s.id_municipio = p.id_municipio ORDER BY t.fecha DESC LIMIT 1) AS sequia
    FROM (SELECT DISTINCT id_municipio FROM primeras) p
  )
  SELECT ${VERSION_JSON} AS version,
    (SELECT json_build_object('anio', t.anio, 'mes', t.mes) FROM dim_tiempo t
     WHERE EXISTS (SELECT 1 FROM fact_clima_municipio s WHERE s.id_tiempo = t.id_tiempo) ORDER BY t.fecha DESC LIMIT 1) AS lluvia_hasta,
    (SELECT json_build_object('revisar', COUNT(*) FILTER (WHERE revisar), 'monitorear', COUNT(*) FILTER (WHERE NOT revisar),
                              'sin_evidencia', COUNT(*) FILTER (WHERE revisar IS NULL), 'total', COUNT(*))
     FROM regla) AS conteo,
    (SELECT json_agg(
       json_build_object(
         'id_municipio', p.id_municipio, 'municipio', m.nombre_municipio, 'departamento', m.nombre_departamento,
         'id_cultivo', p.id_cultivo, 'cultivo', c.nombre_cultivo, 'ciclo', c.tipo_ciclo, 'anio', p.anio,
         'yhat', p.yhat, 'low', p.low, 'high', p.high, 'referencia', p.referencia, 'referencia_anio', p.referencia_anio,
         'ultimo_real', CASE WHEN $4::int IS NOT NULL THEN ${ULTIMO_REAL} END,
         'area', ${AREA("p", "json_build_object('ha', f.area_cosechada_ha, 'anio', t.anio)")},
         'sequia', l.sequia)
       ORDER BY p.orden)
     FROM primeras p
     JOIN lluvia l ON l.id_municipio = p.id_municipio
     JOIN dim_municipio m ON m.id_municipio = p.id_municipio
     JOIN dim_cultivo c ON c.id_cultivo = p.id_cultivo) AS filas`;

const COLUMNAS = ["Orden", "Prioridad", "Código DIVIPOLA (cinco dígitos)", "Municipio", "Departamento", "Cultivo", "Año", "Rendimiento esperado (t/ha)",
  "Límite bajo (t/ha)", "Límite alto (t/ha)", "Referencia (t/ha)", "Año de la referencia", "Cambio esperado (%)", "Área cosechada (ha)",
  "Año del área", "Lluvia reciente (SPI-3)", "Mes de la lluvia", "Fuente"];
const NIVELES = { revisar: "Priorizar revisión", monitorear: "Monitorear" };
const filaCsv = (f, i) => [
  i + 1, NIVELES[f.prioridad_revision.nivel], f.municipio.id, f.municipio.nombre, f.municipio.departamento, f.cultivo.nombre, f.anio, f.yhat, f.low, f.high,
  f.prioridad_revision.referencia_t_ha, f.prioridad_revision.referencia_anio, f.cambio_pct, f.area?.ha, f.area?.anio, f.sequia?.spi_3,
  f.sequia && `${f.sequia.anio}-${String(f.sequia.mes).padStart(2, "0")}`, "UPRA y Alpa",
];

/* Qué pronósticos revisar primero, con ?departamento= (dos dígitos), ?cultivo=, ?anio=, ?area_min= (hectáreas) y ?limite=
   opcionales. Es un orden, no un puntaje: primero los que cumplen la regla de prioridadDe() y después los de mayor caída
   esperada. Con ?lista=sequia, los cultivos de los municipios con sequía: primero la extrema y, dentro de cada nivel, los de más
   área; sin ?anio= usa el próximo, para no repetir cada cultivo. Con ?formato=csv descarga todos los que cumplen el filtro. */
export const GET = ruta("prioridades", async (request) => {
  const q = parametros(request);
  const departamento = codigoDepartamento(q.get("departamento"));
  const cultivo = q.get("cultivo") ? entero(q.get("cultivo"), "cultivo") : null;
  const anio = q.get("anio") ? anioDe(q.get("anio")) : null;
  const limite = q.get("limite") ? entero(q.get("limite"), "limite", { max: 100 }) : 20;
  const areaMin = q.get("area_min") ? entero(q.get("area_min"), "area_min", { max: 1_000_000 }) : null;
  const sequia = opcion(q.get("lista"), "lista", ["prioridad", "sequia"]) === "sequia";
  const enCsv = quiereCsv(q);

  const [{ version, conteo, filas, lluvia_hasta }] = await consultar(sql(sequia), [departamento, cultivo, anio, enCsv ? null : limite, areaMin]);
  const evidencia = evidenciaDe(version);
  const completa = evidenciaCompleta(evidencia);
  const lista = completa ? (filas ?? []).map((f) => ({
    municipio: { id: f.id_municipio, nombre: titulo(f.municipio), departamento: titulo(f.departamento) },
    cultivo: { id: f.id_cultivo, nombre: f.cultivo, ciclo: f.ciclo },
    anio: f.anio,
    yhat: redondear(f.yhat),
    low: redondear(f.low),
    high: redondear(f.high),
    cambio_pct: f.referencia ? redondear((f.yhat / f.referencia - 1) * 100, 1) : null,
    ultimo_real: ultimoReal(f.ultimo_real),
    area: f.area && { ha: redondear(f.area.ha), anio: f.area.anio },
    sequia: f.sequia && { ...f.sequia, spi_3: redondear(f.sequia.spi_3), clase: claseSequia(f.sequia.spi_3, f.sequia.clase) },
    prioridad_revision: prioridadDe({
      evidencia, high: redondear(f.high), referencia: { valor: redondear(f.referencia), anio: f.referencia_anio },
    }),
  })) : [];
  if (enCsv) return descargaCsv([sequia ? "alpa-cultivos-en-sequia" : "alpa-prioridades", departamento, cultivo && `cultivo-${cultivo}`, anio, areaMin && `desde-${areaMin}-ha`].filter(Boolean).join("-"), COLUMNAS, lista.map(filaCsv));
  return {
    fromDB: true,
    conteo: completa ? conteo : { revisar: 0, monitorear: 0, sin_evidencia: conteo.total, total: conteo.total },
    lluvia_hasta,
    filas: lista,
  };
}, { cache: CACHE_5_MIN });
