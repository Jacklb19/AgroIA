/* Textos editoriales de la web. No llevan años, conteos ni métricas: esos salen de la API (ver lecturas.js) o de
   lluvia_enso.json. */

/* Rama del repositorio a la que apuntan los enlaces. Se fija al construir la web, con NEXT_PUBLIC_RAMA. */
const RAMA = process.env.NEXT_PUBLIC_RAMA || "main";
export const REPO_URL = `https://github.com/Jacklb19/AgroH/tree/${RAMA}`;
export const DOCS_URL = `${REPO_URL}/docs`;

/* Video explicativo de Inicio. Mientras sea null la sección no aparece. Para publicarlo, copia los archivos a
   web/public/video/ e indica aquí sus direcciones:
     { src: "/video/alpa.mp4", portada: "/video/alpa.jpg", subtitulos: "/video/alpa.vtt" } */
export const VIDEO = null;

export const PROBLEMA = [
  {
    icon: "cloudRain", tono: "amber", cifra: "El Niño",
    titulo: "El clima golpea sin aviso útil",
    texto: "El Niño y La Niña cambian cuánto llueve en el país y, con ello, el riesgo de perder cosechas. La señal se conoce con meses de antelación, pero casi nunca se traduce en cifras por municipio y cultivo.",
  },
  {
    icon: "puzzle", tono: "blue", cifra: "Datos sueltos",
    titulo: "La información está dispersa",
    texto: "Clima, producción, precios y suelos viven en portales distintos (IDEAM, DANE, UPRA, NOAA, NASA…) que no se hablan entre sí. Cruzarlos a mano es inviable para un productor o un funcionario.",
  },
  {
    icon: "compass", tono: "green", cifra: "Sin acceso",
    titulo: "Las decisiones se toman a ojo",
    texto: "Los modelos predictivos existen en artículos académicos, pero no en herramientas que un productor, un asesor técnico o una alcaldía puedan usar para decidir qué sembrar.",
  },
];

export const PARA_QUIEN = [
  {
    icon: "sprout", titulo: "Productores y asistentes técnicos",
    texto: "Saber qué rendimiento esperar y qué tanto ha variado antes de invertir en la siembra.",
  },
  {
    icon: "bank", titulo: "Gremios y crédito agropecuario",
    texto: "Mirar con datos qué tan estable es cada cultivo en cada municipio y acompañar mejor a sus afiliados.",
  },
  {
    icon: "building", titulo: "Gobernaciones y alcaldías",
    texto: "Ver en qué municipios y cultivos se espera una caída y decidir cuáles revisar primero, con la evidencia a la vista.",
  },
  {
    icon: "book", titulo: "Investigación y política pública",
    texto: "Datos públicos ya reunidos y un proceso reproducible para estudios agronómicos y decisiones basadas en evidencia.",
  },
];

export const ENTIDADES = ["MinAgricultura", "UPRA", "DANE", "IDEAM", "NOAA", "NASA"];

export const LIMITACIONES = [
  {
    titulo: "El efecto de El Niño aún no se puede medir",
    texto: "Los escenarios con El Niño y La Niña dan valores casi iguales. No significa que no afecten los cultivos: con tan pocos años de cosechas, los datos no permiten medir un efecto mayor.",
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
  "Cargar cosechas de años anteriores para medir mejor el efecto de El Niño y La Niña.",
  "Pronosticar por semestre para los cultivos transitorios.",
  "Actualizar los tableros de Power BI con la misma base que usa esta página.",
  "Avisar por WhatsApp o SMS a los productores antes de cada temporada.",
];

/* Cómo piden que se las cite quienes publican los datos (docs/fuentes_datos.md). */
export const CITA = "DANE, dane.gov.co · UPRA e IDEAM, datos.gov.co (CC BY-SA 4.0) · NOAA Climate Prediction Center · CHIRPS v3.0, Climate Hazards Center, UC Santa Bárbara (CC BY 4.0) · Proyecto POWER del Langley Research Center de la NASA · Copernicus DEM © ESA · Clima de hoy: Open-Meteo (CC BY 4.0).";
