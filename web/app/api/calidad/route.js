import { CACHE_5_MIN, redondear, ruta } from "@/lib/api";
import { fuentesCargadas } from "@/lib/fuentes";

/* Calidad de la última extracción de cada fuente, tal como la guardó el ETL. */
export const GET = ruta("calidad", async () => {
  const fuentes = (await fuentesCargadas()).filter((f) => f.calidad && !f.es_sintetico);
  return {
    ...(fuentes.length === 0 && { mensaje: "Aún no hay reportes de calidad: los guarda la próxima carga de datos." }),
    reportes: fuentes.map((f) => {
      const completitud = Object.values(f.calidad.completitud_pct || {}).map(Number);
      return {
        fuente:            f.id_fuente,
        uri:               f.referencia,
        filas:             f.filas_origen,
        columnas:          completitud.length,
        completitud_media: redondear(completitud.reduce((suma, c) => suma + c, 0) / completitud.length, 1),
        duplicados:        f.calidad.duplicados ?? null,
        extraido_at:       f.fecha_descarga,
      };
    }),
  };
}, { cache: CACHE_5_MIN });
