import { CACHE_5_MIN, SIN_CACHE, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { ErrorBD } from "@/lib/errores";
import { fuentesCargadas } from "@/lib/fuentes";
import { log } from "@/lib/log";

/* Fuentes que usa la plataforma y su tabla, para las que el ETL aún no describe en fuente_dato. */
const RESPALDO = [
  { id: "uejq-wxrr", titulo: "Evaluaciones Agropecuarias Municipales (EVA)", entidad: "MinAgricultura · UPRA", uri: "https://www.datos.gov.co/d/uejq-wxrr", tabla: "fact_produccion_agricola" },
  { id: "gwbi-fnzs", titulo: "Índice de precios de insumos agrícolas (IPIA)", entidad: "UPRA", uri: "https://www.datos.gov.co/d/gwbi-fnzs", tabla: "fact_precios_insumos" },
  { id: "s54a-sgyg", titulo: "Precipitación de estaciones", entidad: "IDEAM", uri: "https://www.datos.gov.co/d/s54a-sgyg", tabla: "fact_clima_mensual" },
  { id: "hp9r-jxuu", titulo: "Catálogo nacional de estaciones", entidad: "IDEAM", uri: "https://www.datos.gov.co/d/hp9r-jxuu", tabla: "dim_estacion_ideam" },
  { id: "SIPRA", titulo: "Aptitud del suelo agrícola", entidad: "UPRA", uri: "https://www.datos.gov.co/browse?q=zonificacion%20de%20aptitud%20UPRA", tabla: "fact_aptitud_suelo" },
  { id: "SIPSA", titulo: "Precios mayoristas (SIPSA)", entidad: "DANE", uri: "https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa", tabla: "fact_precios_mayoristas" },
  { id: "CHIRPS", titulo: "Precipitación CHIRPS v3.0", entidad: "Climate Hazards Center, UC Santa Bárbara", uri: "https://www.chc.ucsb.edu/data/chirps3", tabla: "fact_clima_municipio" },
  { id: "SIPSA-A", titulo: "Abastecimiento de alimentos (SIPSA)", entidad: "DANE", uri: "https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa", tabla: "fact_abastecimiento" },
  { id: "CNA-2014", titulo: "Censo Nacional Agropecuario 2014", entidad: "DANE", uri: "https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/censo-nacional-agropecuario-2014", tabla: "fact_censo_agropecuario" },
  { id: "ONI", titulo: "Índice ONI (El Niño / La Niña)", entidad: "NOAA", uri: "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt", tabla: "fact_alerta_enso" },
  { id: "gdxc-w37w", titulo: "DIVIPOLA: códigos de municipios", entidad: "DANE", uri: "https://www.datos.gov.co/d/gdxc-w37w", tabla: "dim_municipio" },
];

/* Estas tablas marcan cada fila sintética; las demás solo se conocen por su fuente. */
const CON_MARCA = ["fact_precios_insumos", "fact_alerta_enso"];
const CONTEOS = `SELECT ${[...new Set(RESPALDO.map((f) => f.tabla))]
  .map((t) => `(SELECT COUNT(*) FROM ${t}${CON_MARCA.includes(t) ? " WHERE NOT es_sintetico" : ""})::int AS ${t}`).join(", ")}`;

const deRespaldo = ({ tabla, ...fuente }, filas) => ({ ...fuente, filas, periodo: null, fecha_disponible: null });

/* Catálogo de fuentes: lo que el ETL registró en su última carga y, para el resto, la lista fija con las filas de su
   tabla. Los datos sintéticos no cuentan. Con la base caída devuelve la lista fija con `filas: null`. */
export const GET = ruta("catalogo", async () => {
  try {
    const [[conteos], cargadas] = await Promise.all([consultar(CONTEOS), fuentesCargadas()]);
    const oficiales = cargadas.filter((f) => !f.es_sintetico);
    const descritas = new Set(oficiales.flatMap((f) => [f.id_fuente, f.tabla]));
    const inventadas = new Set(cargadas.filter((f) => f.es_sintetico).map((f) => f.tabla));
    return [
      ...oficiales.map((f) => ({
        id: f.id_fuente, titulo: f.nombre, entidad: f.entidad, uri: f.referencia,
        filas: f.filas_origen, periodo: f.periodo, fecha_disponible: f.fecha_disponible,
      })),
      ...RESPALDO.filter((f) => !descritas.has(f.id) && !descritas.has(f.tabla))
        .map((f) => deRespaldo(f, inventadas.has(f.tabla) ? 0 : conteos[f.tabla])),
    ];
  } catch (err) {
    if (!(err instanceof ErrorBD)) throw err;
    log("aviso", "catalogo_sin_base", { codigo: err.code, detalle: err.message });
    return Response.json(RESPALDO.map((f) => deRespaldo(f, null)), { headers: { "Cache-Control": SIN_CACHE } });
  }
}, { cache: CACHE_5_MIN });
