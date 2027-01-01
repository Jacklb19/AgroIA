/* Evidencia y prioridad de revisión de un pronóstico. El acuerdo está en docs/alpa/contrato-api.md. */

export const UNIDAD = "t/ha";

const tieneTexto = (v) => typeof v === "string" && v.trim().length > 0;

function esFecha(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const fecha = new Date(v);
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === v;
}

const formato = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const enLista = new Intl.ListFormat("es", { type: "conjunction" });

/* version: { id, fecha_corte, fuentes } tal como sale de model_version. Lo que falte queda en null o vacío.
   fecha_es_consulta: la fuente no declara versión y su fecha es la de descarga. */
export function evidenciaDe(version) {
  const fuentes = Array.isArray(version?.fuentes) ? version.fuentes : [];
  return {
    version_modelo: version?.id ?? null,
    fecha_corte:    esFecha(version?.fecha_corte) ? version.fecha_corte : null,
    unidad:         UNIDAD,
    fuentes: fuentes.map((f) => ({
      nombre: f?.nombre ?? null, fecha_disponible: f?.fecha_disponible ?? null,
      fecha_es_consulta: f?.fecha_es_consulta === true, referencia: f?.referencia ?? null,
    })),
  };
}

function faltantes(evidencia) {
  const falta = [];
  if (evidencia.version_modelo == null) falta.push("la versión del modelo");
  if (!evidencia.fecha_corte) falta.push("la fecha de corte de los datos");
  const completas = evidencia.fuentes.length > 0 && evidencia.fuentes.every(
    (f) => tieneTexto(f.nombre) && tieneTexto(f.referencia) && esFecha(f.fecha_disponible),
  );
  if (!completas) falta.push("la procedencia de los datos");
  return falta;
}

/* La regla de prioridadDe() en SQL, con las cifras redondeadas como las publica la API. */
export const REVISAR = (high, referencia) => `ROUND(${high}::numeric, 2) < ROUND(${referencia}::numeric, 2)`;

/* Con la evidencia incompleta ningún pronóstico de esa versión tiene prioridad. */
export const evidenciaCompleta = (evidencia) => faltantes(evidencia).length === 0;

/* revisar: ni el límite superior del pronóstico alcanza la referencia. monitorear: hay evidencia y no se cumple lo
   anterior. sin_evidencia: falta algún insumo, y el motivo dice cuál.
   referencia: { valor, anio } guardada por el entrenador. No se deduce de la historia, que incluye los valores de la EVA
   que el modelo no usó porque salieron después de entrenarlo o porque el rendimiento o el área parecen errores de reporte. */
export function prioridadDe({ evidencia, high, referencia }) {
  const falta = faltantes(evidencia);
  if (referencia?.valor == null || referencia.anio == null) falta.push("el rendimiento observado de referencia que guarda el modelo");
  if (high == null) falta.push("el rango del pronóstico");
  if (falta.length) {
    return { nivel: "sin_evidencia", motivo: `Falta ${enLista.format(falta)}.`, referencia_t_ha: null, referencia_anio: null };
  }
  const limite = `El límite superior del pronóstico (${formato.format(high)} ${UNIDAD})`;
  const observado = `último rendimiento observado (${formato.format(referencia.valor)} ${UNIDAD} en ${referencia.anio})`;
  const revisar = high < referencia.valor;
  return {
    nivel: revisar ? "revisar" : "monitorear",
    motivo: `${limite} ${revisar ? "queda por debajo del" : "alcanza el"} ${observado}.`,
    referencia_t_ha: referencia.valor,
    referencia_anio: referencia.anio,
  };
}
