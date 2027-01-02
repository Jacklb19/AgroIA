import { CACHE_5_MIN, codigoDepartamento, entero, parametros, quiereCsv, ruta, textoDe } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { listaInsumos } from "@/lib/insumosBd";

const COLUMNAS = ["Insumo", "Presentación", "Tipo", "Mes", "Departamento", "Departamentos con precio", "Precio más bajo (COP)",
  "Precio más alto (COP)", "Cambio en un año (%)", "Fuente"];

/* Último precio en pesos de cada insumo, con ?buscar=, ?tipo=, ?departamento= (dos dígitos) y ?limite= opcionales. Sin
   departamento, el precio más bajo y el más alto entre los que lo reportan. */
export const GET = ruta("insumos", async (request) => {
  const q = parametros(request);
  const buscar = textoDe(q.get("buscar"), "La búsqueda"), tipo = textoDe(q.get("tipo"), "El tipo");
  const departamento = codigoDepartamento(q.get("departamento"));
  const limite = q.get("limite") ? entero(q.get("limite"), "limite", { max: 200 }) : 30;
  const enCsv = quiereCsv(q);

  const { ultimo_mes, conteo, departamento: nombre, filas } = await listaInsumos({ buscar, tipo, departamento, limite: enCsv ? null : limite });
  if (enCsv) {
    const donde = nombre ?? "Todos";
    return descargaCsv(`alpa-insumos-${ultimo_mes ?? "sin-datos"}`, COLUMNAS, filas.map(({ insumo, ...f }) => [
      insumo.nombre, insumo.presentacion, insumo.tipo, f.mes, donde, f.departamentos, f.minimo, f.maximo, f.cambio_anual?.pct, "SIPSA-I, DANE",
    ]));
  }
  return { fromDB: true, ultimo_mes, conteo, filas };
}, { cache: CACHE_5_MIN });
