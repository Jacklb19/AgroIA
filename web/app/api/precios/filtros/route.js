import { CACHE_5_MIN, ruta } from "@/lib/api";
import { consultarSiExiste } from "@/lib/db";
import { titulo } from "@/lib/modelo";
import { DIAS_ACTIVA, SIN_TILDES, ULTIMO_BOLETIN } from "@/lib/precios";

const SQL = `
  WITH activos AS (
    SELECT DISTINCT p.nombre, p.grupo, c.id_central, c.nombre_central, c.id_departamento, c.nombre_departamento
    FROM fact_precio_diario f
    JOIN dim_producto_precio p ON p.id_producto = f.id_producto
    JOIN dim_central_abastos c ON c.id_central = f.id_central
    WHERE f.fecha > ${ULTIMO_BOLETIN} - ${DIAS_ACTIVA}
  )
  SELECT
    (SELECT json_agg(nombre ORDER BY ${SIN_TILDES("nombre")}) FROM (SELECT DISTINCT nombre FROM activos) x) AS productos,
    (SELECT json_agg(grupo ORDER BY ${SIN_TILDES("grupo")}) FROM (SELECT DISTINCT grupo FROM activos WHERE grupo IS NOT NULL) x) AS grupos,
    (SELECT json_agg(json_build_object('id', id_departamento, 'nombre', nombre_departamento) ORDER BY ${SIN_TILDES("nombre_departamento")})
     FROM (SELECT DISTINCT id_departamento, nombre_departamento FROM activos WHERE id_departamento IS NOT NULL) x) AS departamentos,
    (SELECT json_agg(json_build_object('id', id_central, 'nombre', nombre_central, 'departamento', id_departamento) ORDER BY ${SIN_TILDES("nombre_central")})
     FROM (SELECT DISTINCT id_central, nombre_central, id_departamento FROM activos) x) AS mercados`;

/* Lo que se puede elegir en los filtros de precios: solo lo que tiene precios recientes. */
export const GET = ruta("precios_filtros", async () => {
  const [r = {}] = await consultarSiExiste(SQL);
  return {
    fromDB: true, productos: r.productos ?? [], grupos: r.grupos ?? [],
    departamentos: (r.departamentos ?? []).map((d) => ({ id: d.id, nombre: titulo(d.nombre) })),
    mercados: r.mercados ?? [],
  };
}, { cache: CACHE_5_MIN });
