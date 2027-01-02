/* Cuánto cambia la lluvia de cada región con El Niño y La Niña, según public/lluvia_enso.json. */
import { fmtNum } from "./format.js";

/* Desde este valor p la diferencia entre El Niño y La Niña puede ser casualidad. */
export const SIN_CONCLUIR = 0.05;

export const frenteANormal = (v) => `${fmtNum(Math.abs(v))}\u00a0% ${v < 0 ? "menos" : "más"}`;

const FASES = {
  "El Niño": { campo: "el_nino_pct", menos: "Conviene prever riego de apoyo y conservar la humedad del suelo." },
  "La Niña": { campo: "la_nina_pct", mas: "Conviene revisar el drenaje y vigilar enfermedades por exceso de humedad." },
};

/* Qué ha pasado con la lluvia de una región en los meses de esa fase; null si no hay medición. Con la fase neutral o en
   una región no concluyente no hay motivo de alerta, y el texto lo dice. */
export function lluviaRegional(fase, region, regiones) {
  if (fase === "Neutro") return { alerta: false, texto: "Fase neutral: el índice no muestra señal de El Niño ni de La Niña." };
  const { campo, menos, mas } = FASES[fase] ?? {};
  const medida = campo && regiones.find((r) => r.region === region);
  if (!medida) return null;
  const nota = "La región se asigna por departamento completo.";
  if (medida.valor_p >= SIN_CONCLUIR) {
    return { alerta: false, texto: `En la región ${region} no es concluyente que ${fase} cambie la lluvia: la diferencia medida puede ser casualidad. ${nota}` };
  }
  const v = medida[campo];
  const consejo = v < 0 ? menos : mas;
  const texto = `En los meses de ${fase}, en la región ${region} ha llovido ${frenteANormal(v)} de lo normal.`;
  return { alerta: true, texto: [texto, consejo, nota].filter(Boolean).join(" ") };
}
