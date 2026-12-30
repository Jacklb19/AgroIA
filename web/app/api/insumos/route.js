import { CACHE_5_MIN, codigoDepartamento, entero, parametros, quiereCsv, ruta } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { consultarSiExiste } from "@/lib/db";
import { ErrorEntrada } from "@/lib/errores";
import { DEPARTAMENTOS, MESES, cambioAnual, insumoDe } from "@/lib/insumos";
import { titulo } from "@/lib/modelo";
import { SIN_TILDES, pesos, sinTildes } from "@/lib/precios";

/* $1 = palabras buscadas, $2 = tipo, $3 = departamento (null: todos), $4 = límite. De cada insumo sale su último mes con
   precio. Primero van los que empiezan por lo buscado y, después, los que tienen precio en más departamentos. */
const SQL = `
  WITH ${MESES},
  por_mes AS (
    SELECT f.id_insumo, m.fecha, COUNT(*) AS alcance,
           COUNT(*) FILTER (WHERE $3::text IS NULL OR f.id_departamento = $3) AS departamentos,
           MIN(f.precio_cop) FILTER (WHERE $3::text IS NULL OR f.id_departamento = $3) AS minimo,
           MAX(f.precio_cop) FILTER (WHERE $3::text IS NULL OR f.id_departamento = $3) AS maximo
    FROM fact_precio_insumo_departamento f JOIN meses m ON m.id_tiempo = f.id_tiempo
    GROUP BY f.id_insumo, m.fecha
  ),
  ultimo AS (
    SELECT DISTINCT ON (id_insumo) *, MAX(alcance) OVER (PARTITION BY id_insumo) AS mayor_alcance
    FROM por_mes WHERE departamentos > 0 ORDER BY id_insumo, fecha DESC
  ),
  elegidos AS (
    SELECT u.*, i.tipo_insumo, i.nombre_insumo, i.presentacion,
           ROW_NUMBER() OVER (ORDER BY starts_with(${SIN_TILDES("i.nombre_insumo")}, COALESCE(($1::text[])[1], '')) DESC,
                              u.departamentos DESC, u.mayor_alcance DESC, ${SIN_TILDES("i.nombre_insumo")}, i.presentacion, i.id_insumo) AS orden
    FROM ultimo u JOIN dim_insumo i ON i.id_insumo = u.id_insumo
    WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) palabra
                      WHERE strpos(${SIN_TILDES("i.nombre_insumo || ' ' || i.presentacion || ' ' || i.tipo_insumo")}, palabra) = 0)
      AND ($2::text IS NULL OR i.tipo_insumo = $2)
  )
  SELECT (SELECT to_char(MAX(fecha), 'YYYY-MM') FROM meses) AS ultimo_mes, (SELECT COUNT(*)::int FROM elegidos) AS conteo,
    (SELECT nombre_departamento FROM ${DEPARTAMENTOS} d WHERE d.id_departamento = $3) AS departamento,
    (SELECT json_agg(json_build_object(
       'id_insumo', e.id_insumo, 'nombre_insumo', e.nombre_insumo, 'presentacion', e.presentacion, 'tipo_insumo', e.tipo_insumo,
       'mes', to_char(e.fecha, 'YYYY-MM'), 'departamentos', e.departamentos, 'minimo', e.minimo, 'maximo', e.maximo,
       'antes', (SELECT json_build_object('precio', a.precio_cop, 'mes', to_char(t.fecha, 'YYYY-MM'))
                 FROM fact_precio_insumo_departamento a JOIN dim_tiempo t ON t.id_tiempo = a.id_tiempo
                 WHERE a.id_insumo = e.id_insumo AND a.id_departamento = $3 AND t.fecha = e.fecha - INTERVAL '1 year')) ORDER BY e.orden)
     FROM (SELECT * FROM elegidos ORDER BY orden LIMIT $4) e) AS filas`;

const COLUMNAS = ["Insumo", "Presentación", "Tipo", "Mes", "Departamento", "Departamentos con precio", "Precio más bajo (COP)",
  "Precio más alto (COP)", "Cambio en un año (%)", "Fuente"];

/* Último precio en pesos de cada insumo, con ?buscar=, ?tipo=, ?departamento= (dos dígitos) y ?limite= opcionales. Sin
   departamento, el precio más bajo y el más alto entre los que lo reportan. */
export const GET = ruta("insumos", async (request) => {
  const q = parametros(request);
  const buscar = (q.get("buscar") || "").trim();
  if (buscar.length > 100) throw new ErrorEntrada("buscar admite hasta 100 caracteres.");
  const departamento = codigoDepartamento(q.get("departamento"));
  const limite = q.get("limite") ? entero(q.get("limite"), "limite", { max: 200 }) : 30;
  const enCsv = quiereCsv(q);

  const [r] = await consultarSiExiste(SQL, [
    sinTildes(buscar).split(/\s+/).filter(Boolean), q.get("tipo")?.toLowerCase() || null, departamento, enCsv ? null : limite,
  ]);
  const filas = (r?.filas ?? []).map((f) => ({
    insumo: insumoDe(f), mes: f.mes, departamentos: f.departamentos, minimo: pesos(f.minimo), maximo: pesos(f.maximo),
    cambio_anual: cambioAnual(f.minimo, f.antes),
  }));
  if (enCsv) {
    const donde = r?.departamento ? titulo(r.departamento) : "Todos";
    return descargaCsv(`alpa-insumos-${r?.ultimo_mes ?? "sin-datos"}`, COLUMNAS, filas.map(({ insumo, ...f }) => [
      insumo.nombre, insumo.presentacion, insumo.tipo, f.mes, donde, f.departamentos, f.minimo, f.maximo, f.cambio_anual?.pct, "SIPSA-I, DANE",
    ]));
  }
  return { fromDB: true, ultimo_mes: r?.ultimo_mes ?? null, conteo: r?.conteo ?? 0, filas };
}, { cache: CACHE_5_MIN });
