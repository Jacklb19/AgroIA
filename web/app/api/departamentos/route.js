import { CACHE_5_MIN, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { VERSION_ACTIVA, titulo } from "@/lib/modelo";

const PRINCIPALES = 6;

/* Qué se cosecha más en cada departamento, según el último año de la EVA. Trae los primeros por área y los primeros por
   toneladas, con su lugar en cada lista: la caña o la yuca pesan mucho y por toneladas taparían al café o al cacao.
   `municipios` son los que reportaron alguna cosecha ese año y `con_pronostico`, los que tienen pronóstico de ese cultivo. Un
   departamento sin cosechas reportadas sale con la lista vacía. */
export const GET = ruta("departamentos", async () => {
  const filas = await consultar(`
    WITH ultimo AS (SELECT MAX(t.anio) AS anio FROM fact_produccion_agricola f JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo),
    reportado AS (
      SELECT m.id_departamento, f.id_municipio, f.id_cultivo, f.area_cosechada_ha AS area, f.produccion_total_ton AS toneladas
      FROM fact_produccion_agricola f
      JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo JOIN ultimo u ON u.anio = t.anio
      JOIN dim_municipio m ON m.id_municipio = f.id_municipio
      WHERE f.area_cosechada_ha > 0),
    cosecha AS (
      SELECT id_departamento, id_cultivo, SUM(area) AS area, SUM(toneladas) AS toneladas, COUNT(DISTINCT id_municipio)::int AS municipios
      FROM reportado GROUP BY id_departamento, id_cultivo),
    lugares AS (
      SELECT c.*, ROW_NUMBER() OVER (PARTITION BY id_departamento ORDER BY area DESC, id_cultivo)::int AS lugar_area,
             ROW_NUMBER() OVER (PARTITION BY id_departamento ORDER BY toneladas DESC NULLS LAST, id_cultivo)::int AS lugar_toneladas
      FROM cosecha c),
    pronosticos AS (
      SELECT m.id_departamento, p.id_cultivo, COUNT(DISTINCT p.id_municipio)::int AS municipios
      FROM pred_pronostico p JOIN dim_municipio m ON m.id_municipio = p.id_municipio
      WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico'
      GROUP BY m.id_departamento, p.id_cultivo)
    SELECT TRIM(d.id_departamento) AS id, d.nombre, r.municipios, u.anio, c.cultivos, c.area, c.toneladas, c.principales
    FROM (SELECT id_departamento, MAX(nombre_departamento) AS nombre FROM dim_municipio GROUP BY id_departamento) d
    CROSS JOIN ultimo u
    LEFT JOIN (SELECT id_departamento, COUNT(DISTINCT id_municipio)::int AS municipios FROM reportado GROUP BY id_departamento) r ON r.id_departamento = d.id_departamento
    LEFT JOIN (
      SELECT l.id_departamento, COUNT(*)::int AS cultivos, SUM(l.area) AS area, SUM(l.toneladas) AS toneladas,
             json_agg(json_build_object('id', l.id_cultivo, 'nombre', n.nombre_cultivo, 'area_ha', l.area, 'toneladas', l.toneladas,
                        'municipios', l.municipios, 'con_pronostico', COALESCE(p.municipios, 0), 'lugar_area', l.lugar_area, 'lugar_toneladas', l.lugar_toneladas) ORDER BY l.lugar_area)
               FILTER (WHERE l.lugar_area <= ${PRINCIPALES} OR l.lugar_toneladas <= ${PRINCIPALES}) AS principales
      FROM lugares l JOIN dim_cultivo n ON n.id_cultivo = l.id_cultivo
      LEFT JOIN pronosticos p ON p.id_departamento = l.id_departamento AND p.id_cultivo = l.id_cultivo
      GROUP BY l.id_departamento) c ON c.id_departamento = d.id_departamento
    ORDER BY d.nombre
  `);
  return {
    fromDB: true,
    anio: filas[0]?.anio ?? null,
    departamentos: filas.map((d) => ({
      id: d.id, nombre: titulo(d.nombre), municipios: d.municipios ?? 0, cultivos: d.cultivos ?? 0,
      area_ha: redondear(d.area, 0), toneladas: redondear(d.toneladas, 0),
      principales: (d.principales ?? []).map((c) => ({ ...c, area_ha: redondear(c.area_ha, 0), toneladas: redondear(c.toneladas, 0) })),
    })),
  };
}, { cache: CACHE_5_MIN });
