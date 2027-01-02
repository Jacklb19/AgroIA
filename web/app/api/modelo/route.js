import { redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { evidenciaDe } from "@/lib/evidencia";
import { ANIO_OFICIAL, ANIO_PROXIMO, MODELO, VERSION_ACTIVA, VERSION_JSON } from "@/lib/modelo";

const SQL = `
  SELECT
    ${VERSION_JSON} AS version, ${ANIO_OFICIAL} AS anio_oficial, ${ANIO_PROXIMO} AS anio_proximo,
    (SELECT json_agg(a ORDER BY a.anio) FROM (
       SELECT anio, ARRAY_AGG(escenario ORDER BY escenario) AS escenarios
       FROM (SELECT DISTINCT anio, escenario FROM pred_pronostico
             WHERE id_version = ${VERSION_ACTIVA} AND tipo = 'pronostico') d
       GROUP BY anio) a) AS anios,
    (SELECT to_json(e) FROM (
       SELECT t.anio, t.mes, t.nombre_mes, e.fase_enso AS fase, AVG(e.indice_oni) AS oni
       FROM fact_alerta_enso e JOIN dim_tiempo t ON t.id_tiempo = e.id_tiempo
       WHERE NOT e.es_sintetico
       GROUP BY t.anio, t.mes, t.nombre_mes, t.fecha, e.fase_enso
       ORDER BY t.fecha DESC LIMIT 1) e) AS enso,
    (SELECT metricas_json FROM model_version
     WHERE nombre_modelo = 'xgboost_alerta_climatica' AND activo
     ORDER BY id_version DESC LIMIT 1) AS alertas`;

/* Versión activa del modelo: métricas, procedencia, años con pronóstico y fase ENSO más reciente (NOAA). No se guarda en
   la red de distribución: al activar otra versión, la interfaz debe verla con sus propios pronósticos. */
export const GET = ruta("modelo", async () => {
  const [{ version, anio_oficial, anio_proximo, anios, enso, alertas }] = await consultar(SQL);
  if (!version) {
    return { fromDB: true, sin_modelo: true, error: `No hay una versión activa de ${MODELO}.` };
  }
  const { fecha_corte, fuentes } = evidenciaDe(version);
  return {
    fromDB: true,
    version: { id: version.id, fecha: version.fecha, fecha_corte, fuentes },
    metricas: version.metricas,
    anios: anios || [],
    anio_oficial,
    anio_proximo,
    enso: enso && { ...enso, oni: redondear(enso.oni) },
    modelo_alertas: alertas && {
      exactitud: alertas.report?.accuracy ?? null, recall_alto: alertas.report?.ALTO?.recall ?? null,
    },
  };
});
