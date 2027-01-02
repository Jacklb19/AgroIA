import { CACHE_5_MIN, codigoDepartamento, entero, parametros, quiereCsv, ruta } from "@/lib/api";
import { recorte } from "@/lib/copia";
import { descargaCsv } from "@/lib/csv";
import { consultarSiExiste } from "@/lib/db";
import { ErrorEntrada } from "@/lib/errores";
import { DEPARTAMENTOS, MESES_ACTIVO, cambioAnual, departamentoDe, insumoDe } from "@/lib/insumos";
import { SIN_TILDES, pesos } from "@/lib/precios";

/* $1 = insumo, $2 = departamento (null: solo la comparación), $3 = todas las series, para descargarlas. */
const SQL = `
  WITH propios AS (
    SELECT f.id_departamento, d.nombre_departamento, t.fecha, to_char(t.fecha, 'YYYY-MM') AS mes, f.precio_cop AS precio, f.numero_articulos AS marcas
    FROM fact_precio_insumo_departamento f
    JOIN dim_tiempo t ON t.id_tiempo = f.id_tiempo
    JOIN ${DEPARTAMENTOS} d ON d.id_departamento = f.id_departamento
    WHERE f.id_insumo = $1
  ),
  recientes AS (
    SELECT DISTINCT ON (id_departamento) * FROM propios
    WHERE fecha > (SELECT MAX(fecha) FROM propios) - INTERVAL '${MESES_ACTIVO} months' ORDER BY id_departamento, fecha DESC
  )
  SELECT row_to_json(i) AS insumo,
    (SELECT json_agg(d ORDER BY ${SIN_TILDES("d.nombre_departamento")}) FROM (SELECT DISTINCT id_departamento, nombre_departamento FROM propios) d) AS departamentos,
    (SELECT json_agg(p ORDER BY ${SIN_TILDES("p.nombre_departamento")}, p.fecha) FROM propios p WHERE $3 OR p.id_departamento = $2) AS serie,
    (SELECT json_agg(r ORDER BY r.precio, ${SIN_TILDES("r.nombre_departamento")}) FROM recientes r) AS comparacion
  FROM dim_insumo i WHERE i.id_insumo = $1 AND EXISTS (SELECT 1 FROM propios)`;

const COLUMNAS = ["Insumo", "Presentación", "Tipo", "Departamento", "Mes", "Precio (COP)", "Precios promediados", "Fuente"];
const haceUnAnio = (mes) => `${mes.slice(0, 4) - 1}${mes.slice(4)}`;

/* Un insumo: su historia en ?departamento= y su último precio en cada departamento. Con ?formato=csv y sin departamento,
   descarga la historia de todos. */
export const GET = ruta("insumos_serie", async (request) => {
  const q = parametros(request);
  const id = entero(q.get("insumo"), "insumo");
  const departamento = codigoDepartamento(q.get("departamento"));
  const enCsv = quiereCsv(q);

  const [r] = await consultarSiExiste(SQL, [id, departamento, enCsv && !departamento]);
  const serie = r?.serie ?? [];
  if (enCsv && !serie.length) throw new ErrorEntrada(`No hay precios de ese insumo${r ? " en ese departamento" : ""}.`, 404);     // no hay archivo que entregar
  if (!r) return { fromDB: true, sin_datos: true, motivo: "No hay precios de ese insumo." };
  const insumo = insumoDe(r.insumo);
  if (enCsv) {
    return descargaCsv(`alpa-insumo-${id}${departamento ? `-${departamento}` : ""}`, COLUMNAS, serie.map((s) => [
      insumo.nombre, insumo.presentacion, insumo.tipo, departamentoDe(s).nombre, s.mes, pesos(s.precio), s.marcas, "SIPSA-I, DANE",
    ]));
  }
  const ultimo = serie.at(-1);
  return {
    fromDB: true, insumo,
    departamentos: r.departamentos.map(departamentoDe),
    ultimo: ultimo ? {
      departamento: departamentoDe(ultimo), mes: ultimo.mes, precio: pesos(ultimo.precio), marcas: ultimo.marcas,
      cambio_anual: cambioAnual(ultimo.precio, serie.find((s) => s.mes === haceUnAnio(ultimo.mes))),
    } : null,
    recorte_meses: recorte("insumos"),
    serie: serie.map((s) => ({ mes: s.mes, precio: pesos(s.precio), marcas: s.marcas })),
    comparacion: r.comparacion.map((c) => ({ departamento: departamentoDe(c), mes: c.mes, precio: pesos(c.precio), marcas: c.marcas })),
  };
}, { cache: CACHE_5_MIN });
