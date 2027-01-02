import { consultar } from "@/lib/db";
import { divipola, entero, leerJson, ruta } from "@/lib/api";
import { lluviaRegional } from "@/lib/lluvia";
import lluvia from "@/public/lluvia_enso.json";

/* Orientaciones para el municipio y el cultivo: aptitud del suelo (UPRA) y cuánto ha llovido en su región natural en los
   meses de la fase actual de El Niño / La Niña (NOAA y CHIRPS). */

const APTITUD_TXT = {
  alta:     "El suelo tiene aptitud alta para este cultivo según la UPRA.",
  moderada: "El suelo tiene aptitud moderada: es viable con buen manejo de suelo y agua.",
  marginal: "El suelo tiene aptitud marginal: espera rendimientos menores o mayores costos de manejo.",
  no_apta:  "La UPRA clasifica el suelo como no apto para este cultivo en este municipio.",
};

const SQL = `
  SELECT
    (SELECT nombre_cultivo FROM dim_cultivo WHERE id_cultivo = $2) AS cultivo,
    (SELECT r.nombre_region FROM dim_municipio m JOIN dim_region_natural r ON r.id_region = m.id_region
     WHERE m.id_municipio = $1) AS region,
    (SELECT json_build_object('clase', clase_aptitud, 'alcance', alcance)
     FROM fact_aptitud_suelo WHERE id_municipio = $1 AND id_cultivo = $2 LIMIT 1) AS suelo,
    (SELECT json_build_object('fase', e.fase_enso, 'anio', t.anio, 'mes', LOWER(t.nombre_mes))
     FROM fact_alerta_enso e JOIN dim_tiempo t ON t.id_tiempo = e.id_tiempo
     WHERE NOT e.es_sintetico ORDER BY t.fecha DESC LIMIT 1) AS enso`;

/* La UPRA a veces evalúa solo una variedad o un sistema: "Aguacate Hass", "Arroz secano mecanizado". */
const parcial = (alcance, nombre) => Boolean(alcance) && alcance.toLowerCase() !== nombre.toLowerCase();

export const POST = ruta("recomendacion", async (request) => {
  const cuerpo = await leerJson(request);
  const muni = divipola(cuerpo.id_municipio);
  const idCultivo = entero(cuerpo.id_cultivo, "id_cultivo");

  const [{ cultivo, region, suelo, enso }] = await consultar(SQL, [muni, idCultivo]);
  if (!cultivo) return { fromDB: true, sin_datos: true, recomendaciones: [] };
  const aptitud = suelo?.clase ?? null;
  const efecto = lluviaRegional(enso?.fase, region, lluvia.regiones);

  return {
    fromDB: true,
    cultivo,
    region,
    aptitud,
    enso: enso?.fase ?? null,
    recomendaciones: [
      {
        tipo: "suelo",
        alerta: aptitud === "no_apta" || aptitud === "marginal",
        titulo: "Aptitud del suelo",
        detalle: APTITUD_TXT[aptitud]
          ? `${APTITUD_TXT[aptitud]}${parcial(suelo.alcance, cultivo) ? ` El mapa evalúa: ${suelo.alcance}.` : ""}`
          : "No tenemos la clasificación de aptitud de la UPRA para este cultivo en este municipio.",
        fuente: "UPRA · SIPRA",
      },
      {
        tipo: "clima",
        alerta: Boolean(efecto?.alerta),
        titulo: enso ? `El Niño / La Niña en ${enso.mes} de ${enso.anio}` : "El Niño / La Niña",
        detalle: efecto?.texto
          ?? (enso ? `Fase: ${enso.fase}. No hay medición de la lluvia para la región de este municipio.` : "Sin dato reciente de la fase."),
        fuente: "NOAA · índice ONI; lluvia por región con CHIRPS v3.0",
      },
    ],
  };
});
