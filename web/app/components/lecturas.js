/* Convierte lo que responde la API en textos y años para mostrar. Si falta el dato, estas funciones devuelven null o una
   lista vacía: ninguna página escribe a mano una cifra que la API entrega. */
import { cop, fmtNum, signed, tHa } from "../../lib/format.js";
import { SIN_CONCLUIR, frenteANormal } from "../../lib/lluvia.js";

const lista = new Intl.ListFormat("es", { type: "conjunction" });
const mesLargo = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric", timeZone: "UTC" });
const diaLargo = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "UTC" });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export const enLista = (elementos) => lista.format(elementos.map(String));
export const plural = (n, uno, varios) => `${fmtNum(n, 0)} ${n === 1 ? uno : varios}`;

/* Hasta un decimal, sin ceros de relleno: 24,3 · 12 */
export const numero = (v) => (v == null ? "—" : Number(v).toLocaleString("es-CO", { maximumFractionDigits: 1 }));

/* (2026, 10) → "octubre de 2026" */
export const mesDe = (anio, mes) => mesLargo.format(new Date(Date.UTC(anio, mes - 1)));

/* "2026-10" o "2026-10-01" → "octubre de 2026" */
export const mesDeIso = (iso) => mesDe(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));

/* "2026-08-28" → "28 de agosto de 2026"; null si no es una fecha real. */
export function fechaDe(iso) {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso) : null;
  return fecha && !Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(iso) ? diaLargo.format(fecha) : null;
}

/* "2026-08-28" → "28 ago" y "28 ago 2026", para tablas y gráficas. */
export const diaCorto = (iso) => `${Number(iso.slice(8, 10))} ${MESES[iso.slice(5, 7) - 1]}`;
export const fechaCorta = (iso) => `${diaCorto(iso)} ${iso.slice(0, 4)}`;

/* Por qué el modelo no usó una cifra publicada. Si es de después de la última cosecha con que se entrenó (`hasta`), todavía no la conoce.
   Si no, la descartó por el rendimiento o por una caída brusca del área; no se guarda cuál. */
export function noUsada(anio, hasta) {
  if (hasta == null) return "que el modelo no usó";
  return `que el modelo no usó: ${anio > hasta ? `se entrenó con cosechas hasta ${hasta}` : "el rendimiento o el área parecen un error de reporte"}`;
}

/* Aviso de que la EVA trae una cifra posterior a la referencia, que el modelo no usó; vacío si no la hay. */
export function cifraDescartada(ultimo, anioReferencia, hasta) {
  if (anioReferencia == null || !(ultimo?.anio > anioReferencia)) return "";
  return `La EVA trae una cifra más reciente, ${tHa(ultimo.valor)} t/ha en ${ultimo.anio}, ${noUsada(ultimo.anio, hasta)}.`;
}

/* Por qué el año que se muestra todavía es un pronóstico; vacío si no se sabe. */
export function porQueAnio({ anio_oficial: oficial, anio_proximo: proximo } = {}) {
  return proximo > oficial ? `La EVA de ${proximo} aún no se publica: el último año con cifras oficiales es ${oficial}.` : "";
}

/* La última cosecha que conoció el modelo. No siempre es la última oficial: la EVA puede cargarse antes de volver a entrenar. */
export const ultimaCosecha = (modelo) => modelo?.metricas?.anios_datos?.[1];
/* Para contar a cuántos años va un pronóstico: si no se guardó, se cuenta desde la última oficial. */
export const entrenadoHasta = (modelo) => ultimaCosecha(modelo) ?? modelo?.anio_oficial;

/* Qué municipios faltan en las listas y por qué; vacío si no falta ninguno. */
export function sinPronostico({ municipios_sin_pronostico: n, departamentos_sin_pronostico: enteros = [] } = {}) {
  if (!n) return "";
  const cuales = enteros.length ? `, y por eso ${enLista(enteros)} no ${enteros.length === 1 ? "aparece" : "aparecen"} en la lista` : "";
  return `${plural(n, "municipio no tiene", "municipios no tienen")} pronóstico${cuales}: la EVA no trae cosechas suyas o no alcanzan para calcularlo.`;
}

const conSigno = (v) => `${v < 0 ? "−" : "+"}${numero(Math.abs(v))}`;

/* Qué índice ONI supone cada escenario y cuál es el último medido; vacío si la versión no guardó los supuestos. */
export function supuestosEscenarios(metricas, enso) {
  const { "El Niño": nino, "La Niña": nina } = metricas?.escenarios_oni ?? {};
  if (nino == null || nina == null) return "";
  const supuesto = `El escenario El Niño supone un índice ONI de ${conSigno(nino)} y el de La Niña, de ${conSigno(nina)}.`;
  const oni = enso?.oni;
  if (oni == null) return supuesto;
  const fuerte = oni > nino ? ", más que lo que supone el escenario El Niño" : oni < nina ? ", más que lo que supone el escenario La Niña" : "";
  return `${supuesto} El último dato es ${signed(oni, 2)}, de ${mesDe(enso.anio, enso.mes)}${fuerte}.`;
}

/* Años con los que se probó el modelo. El entrenador los guarda dentro de un texto: "…, años [2022, 2023]". */
export const aniosDePrueba = (metricas) => [...new Set(metricas?.validacion?.match(/\b20\d{2}\b/g))].sort();

const METODOS = [
  ["modelo", "Modelo Alpa"], ["anio_anterior", "Repetir la última cifra"],
  ["mediana_historica", "Mediana histórica"], ["promedio_historico", "Promedio histórico"],
];

function grupo(titulo, errores) {
  if (!errores?.modelo || !errores.anio_anterior) return [];
  const filas = METODOS.filter(([clave]) => errores[clave] && !(clave === "promedio_historico" && errores.mediana_historica))
    .map(([clave, metodo]) => ({ metodo, propio: clave === "modelo", ...errores[clave] }));
  return [{ titulo, n: errores.modelo.n, filas }];
}

/* Error del modelo y de métodos simples sobre los mismos casos. Solo trae los grupos que guardó la versión del modelo. */
export function comparacion(metricas) {
  const r = metricas?.referencias;
  return [
    ...grupo("Todas las cifras", r && { ...r, modelo: r.modelo_mismas_filas }),
    ...grupo("Solo las cifras que cambiaron", metricas?.actualizadas),
    ...grupo("Todas, a dos años", metricas?.a_dos_anios),
  ];
}

/* Qué dice un grupo de la comparación, gane o pierda el modelo. */
export function balance({ filas: [alpa, repetir] }) {
  const medio = `${fmtNum(alpa.mae, 2)} frente a ${fmtNum(repetir.mae, 2)} t/ha`;
  const [menosMedio, menosGrandes] = [alpa.mae < repetir.mae, alpa.rmse < repetir.rmse];
  if (menosMedio && menosGrandes) return `El modelo se equivoca menos que repetir la última cifra, en promedio (${medio}) y en los errores grandes.`;
  if (menosMedio) return `El modelo se equivoca menos en promedio que repetir la última cifra (${medio}), pero no en los errores grandes.`;
  if (menosGrandes) return `En promedio, el modelo no le gana a repetir la última cifra (${medio}), pero reduce los errores grandes.`;
  return `En esta versión, repetir la última cifra se equivoca igual o menos que el modelo (${medio}).`;
}

/* Cuánto confiar en un pronóstico, para Inicio. El error y los aciertos del rango son de los mismos casos: aquellos en que
   la cifra cambió, porque repetirla es fácil de acertar. Vacío si la versión no guardó las métricas. */
export function confianza(metricas) {
  const { modelo, cobertura_rango_90: cobertura } = metricas?.actualizadas ?? {};
  const error = modelo?.error_relativo_mediano;
  const [todas] = comparacion(metricas);
  const general = todas && balance(todas);
  return [
    error != null && `Cuando la cifra cambió de un año a otro, el pronóstico se desvió menos del ${numero(error * 100)}\u00a0% en la mitad de los casos de prueba`
      + `${cobertura != null ? ` y el rango contuvo el valor real en el ${numero(cobertura * 100)}\u00a0%` : ""}.`,
    general && `Contando todas las cifras, ${general[0].toLowerCase()}${general.slice(1)}`,
  ].filter(Boolean);
}

/* Aciertos del rango por año de prueba, a un año, y qué decir del peor; null si la versión no los midió. */
export function coberturaPorAnio(metricas) {
  const filas = (metricas?.cobertura_por_anio ?? []).filter((f) => f.horizonte === 1).sort((a, b) => a.anio - b.anio);
  if (!filas.length) return null;
  const conCambio = filas.filter((f) => f.cobertura_actualizadas != null);
  const peor = conCambio.length > 1 && conCambio.reduce((a, f) => (f.cobertura_actualizadas < a.cobertura_actualizadas ? f : a));
  const texto = peor
    ? `En ${peor.anio} el rango acertó menos: contuvo el ${numero(peor.cobertura_actualizadas * 100)}\u00a0% de las cifras que cambiaron${peor.cobertura_actualizadas < 0.9 ? ", por debajo del 90\u00a0% que se busca" : ""}.`
    : "";
  return { filas, texto };
}

/* Por qué repetir es difícil de superar. La proporción solo aparece si el modelo la midió. */
export function sobreRepetidas(metricas) {
  const parte = metricas?.cifras_repetidas;
  if (parte == null) return "Muchos municipios reportan el mismo rendimiento varios años seguidos, y ahí repetir acierta por completo.";
  const anios = aniosDePrueba(metricas);
  return `El ${fmtNum(parte * 100, 0)}\u00a0% de los rendimientos${anios.length ? ` de ${enLista(anios)}` : ""} es idéntico al anterior, y ahí repetir acierta por completo.`;
}

/* Qué dice el pronóstico de precios, sin prometer más de lo que sabe el modelo. `precio` es el último reportado. */
export function lecturaPronostico(pronostico, precio) {
  if (!pronostico) return "No hay pronóstico de este producto en este mercado: hacen falta más días con precio, o precios más recientes.";
  const { dias, vence } = pronostico;
  if (!dias.length) return `El último pronóstico llegaba hasta el ${fechaDe(vence)}, que ya pasó. El siguiente sale con el próximo boletín.`;
  const dia = dias.findLast((d) => !d.sin_cambio);
  if (!dia) {
    const { fecha, low, high } = dias.at(-1);
    return `No pronosticamos un cambio: con este producto, el modelo no acierta más que suponer que el precio sigue igual. Lo habitual es que el ${fechaDe(fecha)} esté entre ${cop(low)} y ${cop(high)}.`;
  }
  const duda = dia.low <= precio && precio <= dia.high ? " Ese rango incluye el último precio, así que puede subir o bajar." : "";
  return `Para el ${fechaDe(dia.fecha)} se espera cerca de ${cop(dia.precio)} por kilo, entre ${cop(dia.low)} y ${cop(dia.high)}.${duda}`;
}

/* Qué tan bien le fue en las pruebas a lo que se publica, sin exagerar: una frase por el rango y otra por el error. */
export function lecturaPrueba(prueba) {
  if (!prueba) return [];
  const { error_pct: error, sin_cambio_pct: repetir, mejora_pct: mejora, dentro_del_rango_pct: dentro } = prueba;
  const veces = dentro == null ? null : Math.round(dentro / 10);
  const balance = mejora > 5 ? `mejora un ${numero(mejora)}\u00a0%` : mejora > 0 ? `la mejora es pequeña, del ${numero(mejora)}\u00a0%` : "no lo mejora";
  return [
    veces != null && `El rango busca contener el precio 8 de cada 10 veces; en las pruebas lo logró ${veces === 8 ? "" : `${veces} de cada 10 `}(${numero(dentro)}\u00a0%).`,
    `En las pruebas con todos los productos, lo que publicamos se equivocó en promedio ${fmtNum(error, 2)}\u00a0% y repetir siempre el último precio, ${fmtNum(repetir, 2)}\u00a0%: ${balance}.`,
  ].filter(Boolean);
}

const FASES = {
  "El Niño": { clase: "nino", texto: "El Niño suele traer menos lluvia a las regiones Andina y Caribe." },
  "La Niña": { clase: "nina", texto: "La Niña suele traer más lluvia a buena parte del país." },
  Neutro: { nombre: "Fase neutral", texto: "El índice no muestra señal de El Niño ni de La Niña." },
};

/* Fase del último dato del índice ONI, con su mes y si ya es antiguo; null si no hay dato o la fase no se reconoce. */
export function lecturaEnso(enso, hoy = new Date()) {
  const fase = FASES[enso?.fase];
  if (!fase) return null;
  const meses = (hoy.getFullYear() - enso.anio) * 12 + hoy.getMonth() + 1 - enso.mes;
  return { nombre: enso.fase, clase: "", ...fase, oni: enso.oni, periodo: mesDe(enso.anio, enso.mes), antiguo: meses > 4 };
}

/* Qué dice lluvia_enso.json: el periodo medido, la región donde más cambia la lluvia y las que no son concluyentes. */
export function lecturaLluvia({ desde, hasta, regiones }) {
  const cambio = (r) => Math.abs(r.la_nina_pct - r.el_nino_pct);
  const mayor = regiones.reduce((a, r) => (cambio(r) > cambio(a) ? r : a));
  const dudosas = regiones.filter((r) => r.valor_p >= SIN_CONCLUIR).map((r) => r.region);
  return {
    periodo: `${mesDe(...desde.split("-"))} a ${mesDe(...hasta.split("-"))}`,
    mayor: `Donde más cambia es en la región ${mayor.region}: ${frenteANormal(mayor.el_nino_pct)} lluvia de lo normal con El Niño y ${frenteANormal(mayor.la_nina_pct)} con La Niña.`,
    dudosas: dudosas.length ? `En ${dudosas.length === 1 ? "la región" : "las regiones"} ${enLista(dudosas)} la diferencia no es concluyente.` : "",
  };
}
