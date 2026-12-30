import { CACHE_5_MIN, entero, opcion, parametros, quiereCsv, ruta } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { consultarSiExiste } from "@/lib/db";
import { ErrorEntrada } from "@/lib/errores";
import { DIAS_ACTIVA, HACE_UNA_SEMANA, HACE_UN_DIA, HACE_UN_MES, SIN_TILDES, ULTIMO_BOLETIN, actualizacion, precioDe, sinTildes } from "@/lib/precios";

const POR_NOMBRE = `${SIN_TILDES("producto")}, ${SIN_TILDES("mercado")}, id_central`;
const VARIACION = "precio / (semana->>'precio')::float8";
const ORDENES = {
  producto: POR_NOMBRE,
  sube: `${VARIACION} DESC NULLS LAST, ${POR_NOMBRE}`,
  baja: `${VARIACION} NULLS LAST, ${POR_NOMBRE}`,
  precio: `precio, ${POR_NOMBRE}`,
};

/* $1 = palabras buscadas en el nombre, $2 = grupo, $3 = departamento, $4 = mercado, $5 = producto (null: todos), $6 = límite.
   El último precio de cada producto en cada mercado se busca solo en los días recientes: leer toda la historia tardaría. */
const sql = (orden) => `
  WITH ultimo AS (
    SELECT DISTINCT ON (f.id_producto, f.id_central) f.*
    FROM fact_precio_diario f
    WHERE f.fecha > ${ULTIMO_BOLETIN} - ${DIAS_ACTIVA}
    ORDER BY f.id_producto, f.id_central, f.fecha DESC
  ),
  elegidos AS (
    SELECT u.id_producto, u.id_central, u.fecha, u.precio_prom_kg AS precio, u.precio_min_kg AS minimo, u.precio_max_kg AS maximo,
           p.nombre AS producto, p.grupo, c.nombre_central AS mercado, c.nombre_departamento AS departamento,
           ${HACE_UNA_SEMANA} AS semana
    FROM ultimo u
    JOIN dim_producto_precio p ON p.id_producto = u.id_producto
    JOIN dim_central_abastos c ON c.id_central = u.id_central
    WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) palabra WHERE strpos(${SIN_TILDES("p.nombre")}, palabra) = 0)
      AND ($2::text IS NULL OR p.grupo = $2)
      AND ($3::text IS NULL OR c.id_departamento = $3)
      AND ($4::int IS NULL OR c.id_central = $4)
      AND ($5::int IS NULL OR p.id_producto = $5)
  ),
  primeros AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY ${ORDENES[orden]}) AS orden FROM elegidos ORDER BY orden LIMIT $6
  )
  SELECT ${ULTIMO_BOLETIN}::text AS boletin,
    (SELECT json_build_object('precios', COUNT(*), 'productos', COUNT(DISTINCT id_producto), 'mercados', COUNT(DISTINCT id_central)) FROM elegidos) AS conteo,
    (SELECT json_agg(to_jsonb(u) || jsonb_build_object('dia', ${HACE_UN_DIA}, 'mes', ${HACE_UN_MES}) ORDER BY u.orden) FROM primeros u) AS filas`;

const COLUMNAS = ["Producto", "Grupo", "Mercado", "Departamento", "Fecha del precio", "Precio mayorista (COP/kg)", "Mínimo del día", "Máximo del día",
  "Cambio frente al dato anterior (%)", "Fecha del dato anterior", "Cambio en una semana (%)", "Cambio en un mes (%)", "Fuente"];
const filaCsv = ({ producto, mercado, fecha, precio, minimo, maximo, cambio_dia: d, cambio_semana: s, cambio_mes: m }) =>
  [producto.nombre, producto.grupo, mercado.nombre, mercado.departamento, fecha, precio, minimo, maximo, d?.pct, d?.fecha, s?.pct, m?.pct, "SIPSA, DANE"];

/* Último precio de cada producto en cada mercado, con ?buscar=, ?grupo=, ?departamento= (dos dígitos), ?mercado=, ?producto=,
   ?orden= y ?limite= opcionales. Con ?formato=csv descarga todos los que cumplen el filtro. */
export const GET = ruta("precios", async (request) => {
  const q = parametros(request);
  const buscar = (q.get("buscar") || "").trim();
  if (buscar.length > 100) throw new ErrorEntrada("buscar admite hasta 100 caracteres.");
  const departamento = q.get("departamento") || null;
  if (departamento && !/^\d{2}$/.test(departamento)) {
    throw new ErrorEntrada("departamento debe ser el código DIVIPOLA de dos dígitos, enviado como texto.");
  }
  const orden = opcion(q.get("orden"), "orden", Object.keys(ORDENES));
  const enCsv = quiereCsv(q);
  const numero = (nombre, limites) => (q.get(nombre) ? entero(q.get(nombre), nombre, limites) : null);
  const limite = numero("limite", { max: 200 }) ?? 30;

  const [r] = await consultarSiExiste(sql(orden), [
    sinTildes(buscar).split(/\s+/).filter(Boolean), q.get("grupo") || null, departamento, numero("mercado"), numero("producto"), enCsv ? null : limite,
  ]);
  const filas = (r?.filas ?? []).map(precioDe);
  if (enCsv) return descargaCsv(`alpa-precios-mayoristas-${r?.boletin ?? "sin-datos"}`, COLUMNAS, filas.map(filaCsv));
  return { fromDB: true, actualizacion: actualizacion(r?.boletin), conteo: r?.conteo ?? { precios: 0, productos: 0, mercados: 0 }, filas };
}, { cache: CACHE_5_MIN });
