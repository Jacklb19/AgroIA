import { consultar } from "@/lib/db";
import { CACHE_5_MIN, redondear, ruta } from "@/lib/api";
import { titulo } from "@/lib/modelo";

/* Precios e insumos:
   - Índice de precios de insumos agrícolas (IPIA, UPRA). Los valores son un índice, no pesos.
   - Precios mayoristas SIPSA (COP/kg) del último mes disponible, por producto.
   La serie usa los índices que la UPRA publica para cada grupo; sin ellos, promedia los insumos.
   Las filas de insumos marcadas como sintéticas no se publican; la tabla de precios mayoristas no tiene esa marca. */

const NOMBRES = {
  urea_46: "Urea 46 %", urea_sulfato: "Urea + sulfato", dap_18_46: "DAP 18-46", kcl_0_0_60: "Cloruro de potasio 0-0-60",
  sam: "Sulfato de amonio", _2_4_d: "2,4-D", _2_4_d_picloram: "2,4-D + picloram", aminopiralid_2_4_d: "Aminopiralid + 2,4-D",
};

const FERTILIZANTE = /^(_\d+(_\d+)+$|urea|dap|kcl|sam$)/;
const ES_FERTILIZANTE = `nombre_insumo ~ '^(_[0-9_]+$|urea|dap|kcl|sam$)'`;
const ES_AGREGADO = `nombre_insumo ~ '^(total_|indice_total$)'`;

function nombreInsumo(clave) {
  if (NOMBRES[clave]) return NOMBRES[clave];
  if (/^_\d+(_\d+)+$/.test(clave)) return `Fertilizante ${clave.slice(1).replace(/_/g, "-")}`;
  return clave.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ").replace(/ (De|Y) /g, (m) => m.toLowerCase());
}

const SQL = `
  WITH indice AS (
    SELECT i.nombre_insumo AS clave, t.fecha, t.anio, t.mes, AVG(i.precio_cop_unidad) AS valor,
           ${ES_FERTILIZANTE} AS fertilizante, ${ES_AGREGADO} AS agregado
    FROM fact_precios_insumos i JOIN dim_tiempo t ON t.id_tiempo = i.id_tiempo
    WHERE NOT i.es_sintetico
    GROUP BY i.nombre_insumo, t.fecha, t.anio, t.mes
  ), insumo AS (
    SELECT * FROM indice WHERE NOT agregado
  ), ultimo AS (
    SELECT DISTINCT ON (clave) clave, fecha, valor FROM insumo ORDER BY clave, fecha DESC
  ), mes_mayorista AS (
    SELECT t.id_tiempo, t.anio, t.nombre_mes
    FROM fact_precios_mayoristas p JOIN dim_tiempo t ON t.id_tiempo = p.id_tiempo
    ORDER BY t.fecha DESC LIMIT 1
  )
  SELECT
    (SELECT COALESCE(json_agg(s ORDER BY s.anio, s.mes), '[]') FROM (
       SELECT anio, mes,
              COALESCE(MAX(valor) FILTER (WHERE clave = 'total_fertilizantes'), AVG(valor) FILTER (WHERE fertilizante)) AS fertilizantes,
              COALESCE(MAX(valor) FILTER (WHERE clave = 'total_plaguicidas'), AVG(valor) FILTER (WHERE NOT fertilizante AND NOT agregado)) AS agroquimicos
       FROM indice GROUP BY anio, mes) s) AS serie,
    (SELECT COALESCE(json_agg(u), '[]') FROM (
       SELECT u.clave, u.fecha, u.valor AS actual,
              (SELECT valor FROM insumo i WHERE i.clave = u.clave AND i.fecha = u.fecha - INTERVAL '12 months') AS hace_un_anio,
              (SELECT MAX(valor) FROM insumo i WHERE i.clave = u.clave) AS maximo
       FROM ultimo u) u) AS insumos,
    (SELECT json_build_object('anio', anio, 'mes', nombre_mes) FROM mes_mayorista) AS mes_mayorista,
    (SELECT COALESCE(json_agg(m), '[]') FROM (
       SELECT r.nombre_producto AS producto, c.nombre_cultivo AS cultivo,
              AVG(p.precio_promedio_cop_kg) AS promedio, MIN(p.precio_promedio_cop_kg) AS minimo, MAX(p.precio_promedio_cop_kg) AS maximo,
              COUNT(DISTINCT p.id_central)::int AS centrales, ARRAY_AGG(DISTINCT d.ciudad) FILTER (WHERE d.ciudad IS NOT NULL) AS ciudades
       FROM fact_precios_mayoristas p
       JOIN mes_mayorista USING (id_tiempo)
       JOIN dim_producto_mayorista r USING (id_producto)
       LEFT JOIN dim_cultivo c ON c.id_cultivo = r.id_cultivo
       LEFT JOIN dim_central_abastos d ON d.id_central = p.id_central
       GROUP BY r.nombre_producto, c.nombre_cultivo) m) AS mayoristas`;

const cambio = (actual, antes) => (actual == null || !(antes > 0) ? null : redondear(((actual - antes) / antes) * 100, 1));

export const GET = ruta("economia", async () => {
  const [{ serie, insumos, mes_mayorista: mes, mayoristas }] = await consultar(SQL);
  return {
    fromDB: true,
    indice: serie.map((r) => ({
      periodo: `${r.anio}-${String(r.mes).padStart(2, "0")}`,
      anio: r.anio, mes: r.mes,
      fertilizantes: redondear(r.fertilizantes, 1), agroquimicos: redondear(r.agroquimicos, 1),
    })),
    insumos: insumos
      .map((r) => ({
        clave: r.clave,
        nombre: nombreInsumo(r.clave),
        grupo: FERTILIZANTE.test(r.clave) ? "Fertilizantes" : "Agroquímicos",
        actual: redondear(r.actual, 1),
        cambio_12m: cambio(r.actual, r.hace_un_anio),
        desde_maximo: cambio(r.actual, r.maximo),
        fecha: r.fecha,
      }))
      .sort((a, b) => a.grupo.localeCompare(b.grupo) || a.nombre.localeCompare(b.nombre, "es")),
    mayoristas: {
      periodo: mes && `${mes.mes} de ${mes.anio}`,
      ciudades: [...new Set(mayoristas.flatMap((r) => r.ciudades ?? []))].map(titulo),
      productos: mayoristas.sort((a, b) => a.producto.localeCompare(b.producto, "es")).map((r) => ({
        producto: r.producto, cultivo: r.cultivo,
        promedio: redondear(r.promedio, 0), minimo: redondear(r.minimo, 0), maximo: redondear(r.maximo, 0),
        centrales: r.centrales,
      })),
    },
  };
}, { cache: CACHE_5_MIN });
