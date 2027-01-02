import { CACHE_5_MIN, codigoDepartamento, entero, opcion, parametros, quiereCsv, ruta, textoDe } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { actualizacion } from "@/lib/precios";
import { ORDENES, listaPrecios } from "@/lib/preciosBd";

const COLUMNAS = ["Producto", "Grupo", "Mercado", "Departamento", "Fecha del precio", "Precio mayorista (COP/kg)", "Mínimo del día", "Máximo del día",
  "Cambio frente al dato anterior (%)", "Fecha del dato anterior", "Cambio en una semana (%)", "Cambio en un mes (%)", "Fuente"];
const filaCsv = ({ producto, mercado, fecha, precio, minimo, maximo, cambio_dia: d, cambio_semana: s, cambio_mes: m }) =>
  [producto.nombre, producto.grupo, mercado.nombre, mercado.departamento, fecha, precio, minimo, maximo, d?.pct, d?.fecha, s?.pct, m?.pct, "SIPSA, DANE"];

/* Último precio de cada producto en cada mercado, con ?buscar=, ?grupo=, ?departamento= (dos dígitos), ?mercado=, ?producto=,
   ?orden= y ?limite= opcionales. Con ?formato=csv descarga todos los que cumplen el filtro. */
export const GET = ruta("precios", async (request) => {
  const q = parametros(request);
  const buscar = textoDe(q.get("buscar"), "La búsqueda"), grupo = textoDe(q.get("grupo"), "El grupo");
  const departamento = codigoDepartamento(q.get("departamento"));
  const orden = opcion(q.get("orden"), "orden", Object.keys(ORDENES));
  const enCsv = quiereCsv(q);
  const numero = (nombre, limites) => (q.get(nombre) ? entero(q.get(nombre), nombre, limites) : null);
  const limite = numero("limite", { max: 200 }) ?? 30;

  const { boletin, conteo, filas } = await listaPrecios({
    buscar, grupo, departamento, mercado: numero("mercado"), producto: numero("producto"), orden, limite: enCsv ? null : limite,
  });
  if (enCsv) return descargaCsv(`alpa-precios-mayoristas-${boletin ?? "sin-datos"}`, COLUMNAS, filas.map(filaCsv));
  return { fromDB: true, actualizacion: actualizacion(boletin), conteo, filas };
}, { cache: CACHE_5_MIN });
