/* Textos editoriales de la web. No llevan años, conteos ni métricas: esos salen de la API (ver lecturas.js) o de
   lluvia_enso.json. */

/* Rama del repositorio a la que apuntan los enlaces. Se fija al construir la web, con NEXT_PUBLIC_RAMA. */
const RAMA = process.env.NEXT_PUBLIC_RAMA || "main";

/* Título de la pestaña del navegador en Inicio. */
export const TITULO = "Alpa — Predicción agroclimática con datos abiertos";
export const REPO_URL = `https://github.com/Jacklb19/AgroIA/tree/${RAMA}`;
export const DOCS_URL = `${REPO_URL}/docs`;

/* Video explicativo de Inicio. Para publicarlo, copia los archivos a web/public/video/ con estos nombres y vuelve a
   construir la web. Mientras no esté el .mp4, la sección no aparece. */
export const VIDEO = { src: "/video/alpa.mp4", portada: "/video/alpa.jpg", subtitulos: "/video/alpa.vtt", dura: "3\u00a0minutos" };

/* Caso piloto con el que abren Inicio y Predicción si está en los datos: maíz en El Espinal, Tolima. */
export const PILOTO = { municipio: "73268", cultivo: /^ma[ií]z\b/i };

export const PROBLEMA = [
  ["El clima llega sin cifras.", "El\u00a0Niño y La\u00a0Niña se conocen con meses de antelación, pero casi nunca se traducen en un número para un municipio y un cultivo."],
  ["La información está dispersa.", "Clima, producción, precios y suelos viven en portales distintos. Cruzarlos a mano no es viable para quien produce ni para quien asesora."],
  ["Se decide a ojo.", "Los modelos que predicen cosechas se quedan en artículos académicos, lejos de una finca, una asociación o una alcaldía."],
];

export const PARA_QUIEN = [
  ["Productores y asistentes técnicos", "Saber qué rendimiento esperar, y cuánto ha variado, antes de invertir en la siembra."],
  ["Gremios y crédito agropecuario", "Ver qué tan estable es cada cultivo en cada municipio para acompañar mejor a sus afiliados."],
  ["Gobernaciones y alcaldías", "Decidir qué municipios revisar primero, con la evidencia a la vista."],
  ["Investigación y política pública", "Trabajar con datos públicos ya reunidos y un proceso que se puede repetir."],
];

export const ENTIDADES = ["MinAgricultura", "UPRA", "DANE", "IDEAM", "NOAA", "NASA", "CHIRPS"];

/* Fotografías de Neil Palmer para el CIAT (CC BY-SA 2.0): dónde se usa cada una y su página en Wikimedia Commons. */
export const FOTOS = [
  ["Inicio", "NP Llanos65", "NP_Llanos65_lo_(5853396061).jpg"],
  ["Inicio y precios de insumos", "Biofortified Rice 12", "Biofortified_Rice_12_lo_(5038151860).jpg"],
  ["Inicio", "NP Llanos5", "NP_Llanos5_lo_(5853381845).jpg"],
  ["Inicio y Qué revisar primero", "NP Llanos11", "NP_Llanos11_lo_(5853934368).jpg"],
  ["Inicio y Asistente", "Biofortified Rice 15", "Biofortified_Rice_15_lo_(5038154432).jpg"],
  ["Predicción", "QPM harvest7", "QPM_harvest7_(4426465439).jpg"],
  ["Precios", "NP 2DU colombia 17", "NP_2DU_colombia_17_lo_(5244850992).jpg"],
  ["Inicio y Explorar datos", "NP Llanos67", "NP_Llanos67_lo_(5853948240).jpg"],
  ["Cómo funciona", "Rice 18", "Rice_18_lo_(5038157502).jpg"],
];

export const LIMITACIONES = [
  {
    titulo: "El efecto de El\u00a0Niño aún no se puede medir",
    texto: "Los escenarios con El\u00a0Niño y La\u00a0Niña dan valores casi iguales. No significa que no afecten los cultivos: con tan pocos años de cosechas, los datos no permiten medir un efecto mayor.",
  },
  {
    titulo: "Cifras repetidas en la fuente",
    texto: "Muchos municipios reportan el mismo rendimiento varios años seguidos. No se puede distinguir un año estable de un dato copiado, y ahí basta con repetir la última cifra para acertar.",
  },
  {
    titulo: "Clima habitual, no el de la temporada",
    texto: "El modelo usa la lluvia y la temperatura normales de cada municipio, estimadas con satélite y estaciones cercanas. No sabe cómo será el clima de los próximos meses.",
  },
  {
    titulo: "Mapas de suelo con alcance limitado",
    texto: "Algunos mapas de la UPRA evalúan una sola variedad o sistema de cultivo. El de arroz, por ejemplo, es de secano mecanizado y no describe el arroz con riego.",
  },
  {
    titulo: "Eventos extremos puntuales",
    texto: "Un granizo, una helada o una inundación pueden arruinar una cosecha sin que el modelo lo anticipe.",
  },
  {
    titulo: "Sin factores de cada finca",
    texto: "El modelo no conoce el acceso a crédito, las prácticas de cada productor ni choques repentinos del mercado.",
  },
];

export const TRABAJO_FUTURO = [
  "Validar con técnicos del campo la regla que decide qué pronósticos revisar primero.",
  "Cargar cosechas de años anteriores para medir mejor el efecto de El\u00a0Niño y La\u00a0Niña.",
  "Pronosticar por semestre para los cultivos transitorios.",
  "Avisar por WhatsApp o SMS a los productores antes de cada temporada.",
];

/* Cómo piden que se las cite quienes publican los datos (docs/fuentes_datos.md). */
export const CITA = "DANE, dane.gov.co\u00a0· UPRA e IDEAM, datos.gov.co (CC BY-SA 4.0)\u00a0· NOAA Climate Prediction Center\u00a0· CHIRPS v3.0, Climate Hazards Center, UC Santa Bárbara (CC BY 4.0)\u00a0· Proyecto POWER del Langley Research Center de la NASA\u00a0· Copernicus DEM © ESA\u00a0· Clima de hoy: Open-Meteo (CC BY 4.0).";
