/* Decide qué muestra la ficha de revisión municipal. El acuerdo con la API está en docs/alpa/contrato-api.md. */
import { enLista, fechaDe } from "./lecturas.js";

const NIVELES = ["revisar", "monitorear"];
const hayTexto = (v) => typeof v === "string" && v.trim().length > 0;

/* Lo que debe acompañar a una prioridad para poder mostrarla. */
function faltantes(evidencia, prioridad) {
  const fuentes = Array.isArray(evidencia?.fuentes) ? evidencia.fuentes : [];
  const completas = fuentes.length > 0
    && fuentes.every((f) => hayTexto(f?.nombre) && hayTexto(f.referencia) && fechaDe(f.fecha_disponible));
  return [
    [Number.isFinite(prioridad?.referencia_t_ha) && Number.isInteger(prioridad.referencia_anio), "el rendimiento observado de referencia y su año"],
    [Number.isFinite(evidencia?.version_modelo) || hayTexto(evidencia?.version_modelo), "la versión del modelo"],
    [fechaDe(evidencia?.fecha_corte), "la fecha de corte de los datos"],
    [evidencia?.unidad === "t/ha", "la unidad de medida"],
    [completas, "la procedencia de los datos"],
    [hayTexto(prioridad?.motivo), "el motivo de la prioridad"],
  ].filter(([esta]) => !esta).map(([, nombre]) => nombre);
}

/* { nivel, motivo }: solo hay prioridad si llegó toda la evidencia; si no, el motivo dice qué falta. */
export function revisionDe(evidencia, prioridad) {
  if (prioridad?.nivel === "sin_evidencia" && hayTexto(prioridad.motivo)) return { nivel: "sin_evidencia", motivo: prioridad.motivo };
  const falta = faltantes(evidencia, prioridad);
  if (NIVELES.includes(prioridad?.nivel) && !falta.length) return { nivel: prioridad.nivel, motivo: prioridad.motivo };
  return { nivel: "sin_evidencia", motivo: falta.length ? `Falta ${enLista(falta)}.` : "La consulta no trajo una prioridad de revisión." };
}

/* Años entre la referencia y la fecha de corte. La EVA se publica con uno o dos de atraso; más que eso indica que el
   municipio dejó de reportar el cultivo o que el modelo descartó sus cifras recientes. */
export const antiguedad = (evidencia, prioridad) => Number(evidencia.fecha_corte.slice(0, 4)) - prioridad.referencia_anio;
