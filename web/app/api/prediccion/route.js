import { anioDe, divipola, entero, leerJson, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { evidenciaDe, prioridadDe } from "@/lib/evidencia";
import { REFERENCIA, REFERENCIA_ANIO, RENDIMIENTO_REAL, VERSION_ACTIVA, VERSION_JSON, titulo, variabilidad } from "@/lib/modelo";

/* Diferencia, en logaritmo, desde la que una cifra de la EVA no repite la anterior. Es la del entrenador. */
const CAMBIO_MINIMO = 0.001;

const SQL = `
  SELECT
    (SELECT json_build_object('nombre', m.nombre_municipio, 'departamento', m.nombre_departamento)
     FROM dim_municipio m WHERE m.id_municipio = $1) AS municipio,
    (SELECT json_build_object('nombre', c.nombre_cultivo, 'ciclo', c.tipo_ciclo)
     FROM dim_cultivo c WHERE c.id_cultivo = $2) AS cultivo,
    ${VERSION_JSON} AS version,
    (SELECT json_agg(
              json_build_object('escenario', p.escenario, 'yhat', p.rendimiento_predicho, 'low', p.limite_inferior,
                                'high', p.limite_superior, 'shap', p.shap_top,
                                'referencia_t_ha', ${REFERENCIA}, 'referencia_anio', ${REFERENCIA_ANIO})
              ORDER BY array_position(ARRAY['Neutral', 'El Niño', 'La Niña'], p.escenario::text))
     FROM pred_pronostico p
     WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico'
       AND p.id_municipio = $1 AND p.id_cultivo = $2 AND p.anio = $3) AS pronostico,
    (SELECT json_agg(
              json_build_object('anio', t.anio, 'real', ${RENDIMIENTO_REAL}, 'backtest', b.rendimiento_predicho)
              ORDER BY t.anio)
     FROM fact_produccion_agricola f
     JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
     LEFT JOIN pred_pronostico b
       ON b.id_version = ${VERSION_ACTIVA} AND b.tipo = 'backtest'
      AND b.id_municipio = f.id_municipio AND b.id_cultivo = f.id_cultivo AND b.anio = t.anio
     WHERE f.id_municipio = $1 AND f.id_cultivo = $2) AS historia,
    (SELECT json_build_object(
              'error', PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY ABS(b.rendimiento_real - b.rendimiento_predicho) / NULLIF(b.rendimiento_real, 0)),
              'cobertura', AVG(CASE WHEN b.rendimiento_real BETWEEN b.limite_inferior AND b.limite_superior THEN 1.0 ELSE 0 END),
              'n', COUNT(*))
     FROM (SELECT c.id_municipio, c.anio, c.valor, LAG(c.valor) OVER (PARTITION BY c.id_municipio ORDER BY c.anio) AS anterior
           FROM (SELECT f.id_municipio, t.anio, ${RENDIMIENTO_REAL} AS valor
                 FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
                 WHERE f.id_cultivo = $2) c
           WHERE c.valor IS NOT NULL) r
     JOIN pred_pronostico b
       ON b.id_version = ${VERSION_ACTIVA} AND b.tipo = 'backtest'
      AND b.id_cultivo = $2 AND b.id_municipio = r.id_municipio AND b.anio = r.anio
     WHERE ABS(LN(r.valor / r.anterior)) > ${CAMBIO_MINIMO}) AS precision`;

/* Pronóstico de rendimiento para municipio × cultivo × año. Cuerpo: { id_municipio, id_cultivo, anio }.
   Una combinación válida sin pronóstico responde 200 con sin_datos: nunca se inventa un valor. */
export const POST = ruta("prediccion", async (request) => {
  const cuerpo = await leerJson(request);
  const idMunicipio = divipola(cuerpo.id_municipio);
  const idCultivo = entero(cuerpo.id_cultivo, "id_cultivo");
  const anio = anioDe(cuerpo.anio);

  const [r] = await consultar(SQL, [idMunicipio, idCultivo, anio]);
  if (!r.municipio || !r.cultivo) {
    return { fromDB: true, sin_datos: true, motivo: "Municipio o cultivo no encontrado." };
  }
  const base = {
    fromDB: true,
    municipio: { id: idMunicipio, nombre: titulo(r.municipio.nombre), departamento: titulo(r.municipio.departamento) },
    cultivo: { id: idCultivo, nombre: r.cultivo.nombre, ciclo: r.cultivo.ciclo },
    anio,
  };
  if (!r.pronostico) {
    return { ...base, sin_datos: true, motivo: "No hay pronóstico para esta combinación y año." };
  }

  const escenarios = r.pronostico.map(({ escenario, yhat, low, high }) => ({
    escenario, yhat: redondear(yhat), low: redondear(low), high: redondear(high),
  }));
  const central = escenarios.find((e) => e.escenario === "Neutral") || escenarios[0];
  const guardado = r.pronostico.find((p) => p.escenario === central.escenario);
  const historia = (r.historia || []).map((h) => ({ anio: h.anio, real: redondear(h.real), backtest: redondear(h.backtest) }));
  const ultimo = historia.findLast((h) => h.real != null);
  const evidencia = evidenciaDe(r.version);
  /* Lo que la EVA publica después de la referencia es un dato que el modelo descartó o que salió después de entrenarlo. */
  const aceptada = historia.filter((h) => !(h.anio > guardado.referencia_anio && guardado.referencia_anio != null));

  return {
    ...base,
    yhat: central.yhat,
    low: central.low,
    high: central.high,
    escenarios,
    shap: guardado.shap || [],
    historia,
    ultimo_real: ultimo ? { anio: ultimo.anio, valor: ultimo.real } : null,
    variabilidad: variabilidad(aceptada.map((h) => h.real)),
    precision_cultivo: r.precision.n >= 20
      ? { error_relativo: redondear(r.precision.error * 100, 1), cobertura: redondear(r.precision.cobertura * 100, 0), n: r.precision.n }
      : null,
    evidencia,
    prioridad_revision: prioridadDe({
      evidencia,
      high: central.high,
      referencia: { valor: redondear(guardado.referencia_t_ha), anio: guardado.referencia_anio },
    }),
  };
});
