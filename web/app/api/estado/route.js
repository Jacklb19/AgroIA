import { CACHE_5_MIN, ruta } from "@/lib/api";
import { consultarSiExiste } from "@/lib/db";
import { estadoDe, hastaDe } from "@/lib/estado";
import { fuentesCargadas } from "@/lib/fuentes";

/* Los precios de cada día se cargan aparte: su último dato y su última consulta están en sus propias tablas. */
const PRECIOS = `
  SELECT (SELECT MAX(fecha)::text FROM fact_precio_diario) AS hasta,
         (SELECT to_char(MAX(finished_at) AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') FROM v_ingest_run
          WHERE fuente LIKE 'sipsa%' AND status IN ('ok', 'sin_cambios')) AS consultada`;

/* De cuándo es cada fuente y si está atrasada. /api/health dice si el servicio responde; /api/catalogo, qué fuentes hay. */
export const GET = ruta("estado", async () => {
  const [cargadas, [precios]] = await Promise.all([fuentesCargadas(), consultarSiExiste(PRECIOS)]);
  const fuentes = cargadas.filter((f) => !f.es_sintetico).map((f) => {
    const diaria = f.id_fuente === "SIPSA-DIARIO" ? precios : null;
    const hasta = diaria?.hasta ?? hastaDe(f.periodo);
    return {
      id: f.id_fuente, titulo: f.nombre, entidad: f.entidad, uri: f.referencia, periodo: f.periodo,
      dato_hasta: hasta, consultada: diaria?.consultada ?? f.fecha_descarga, ...estadoDe(f.id_fuente, hasta),
    };
  });
  return { fromDB: true, atrasadas: fuentes.filter((f) => f.estado === "atrasada").length, fuentes };
}, { cache: CACHE_5_MIN });
