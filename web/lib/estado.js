/* De cuándo es el último dato de cada fuente y si ya debería haber uno más nuevo. */
import { DIAS_HABILES_SIN_DATO, diasHabiles, hoyEnColombia } from "./precios.js";

/* Cada cuánto llega un dato nuevo de cada fuente. "unica" es un estudio que no se repite; las que no están en la lista
   (los mapas de suelo, los códigos de municipios) cambian sin fecha fija. */
const FRECUENCIA = {
  "SIPSA-DIARIO": "diaria",
  SIPSA: "mensual", "SIPSA-A": "mensual", "SIPSA-I": "mensual", CHIRPS: "mensual", "NASA-POWER": "mensual", ONI: "mensual", "gwbi-fnzs": "mensual", "s54a-sgyg": "mensual",
  "uejq-wxrr": "anual",
  "CNA-2014": "unica", "GLO-90": "unica", "nsz2-kzcq": "unica",
};

/* Días que se espera desde que termina el último mes o año con datos: lo que dura el siguiente más lo que tarda en
   publicarse. Un mes sale hasta dos meses después; las cosechas de un año, hacia septiembre del siguiente. */
const PLAZO = { mensual: 90, anual: 635 };

const UN_DIA = 86_400_000;

/* Último día que cubre un periodo como "2020-02 a 2026-11", "2019-2025" o "2020-02-01 a 2026-12-29"; null si no lo dice. */
export function hastaDe(periodo) {
  const [, anio, mes, dia] = /(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(periodo ?? "") ?? [];
  if (!anio) return null;
  return dia ? `${anio}-${mes}-${dia}` : new Date(Date.UTC(anio, mes ?? 12, 0)).toISOString().slice(0, 10);
}

/* { frecuencia, estado }: "al_dia", "atrasada", o null si no hay una fecha contra la cual compararla. */
export function estadoDe(id, hasta, hoy = hoyEnColombia()) {
  const frecuencia = FRECUENCIA[id] ?? null;
  if (!hasta || !frecuencia || frecuencia === "unica") return { frecuencia, estado: null };
  const atrasada = frecuencia === "diaria"
    ? diasHabiles(hasta, hoy) > DIAS_HABILES_SIN_DATO
    : (Date.parse(hoy) - Date.parse(hasta)) / UN_DIA > PLAZO[frecuencia];
  return { frecuencia, estado: atrasada ? "atrasada" : "al_dia" };
}
