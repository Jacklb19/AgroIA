import { CACHE_5_MIN, fechaIso, parametros, redondear, ruta } from "@/lib/api";
import { consultarSiExiste } from "@/lib/db";
import { titulo } from "@/lib/modelo";
import { actualizacion, pesos } from "@/lib/precios";

/* $1 = fecha; null: el informe más reciente. El informe guarda nombres; los ids permiten enlazar cada serie. */
const SQL = `
  SELECT
    (SELECT json_build_object('fecha', fecha, 'contenido', payload) FROM informe_precio_diario
     WHERE $1::date IS NULL OR fecha = $1 ORDER BY fecha DESC LIMIT 1) AS informe,
    (SELECT json_agg(fecha ORDER BY fecha DESC) FROM (SELECT fecha FROM informe_precio_diario ORDER BY fecha DESC LIMIT 30) f) AS fechas,
    (SELECT json_object_agg(nombre, id_producto) FROM dim_producto_precio) AS productos,
    (SELECT json_object_agg(nombre_central, id_central) FROM dim_central_abastos) AS mercados`;

/* Lo que más cambió en un día de precios: lo calcula el proceso que carga los precios. Con ?fecha=, el de ese día. */
export const GET = ruta("precios_informe", async (request) => {
  const fecha = parametros(request).get("fecha");
  const [r] = await consultarSiExiste(SQL, [fecha ? fechaIso(fecha, "fecha") : null]);
  const fechas = r?.fechas ?? [];
  if (!r?.informe) return { fromDB: true, actualizacion: actualizacion(fechas[0]), fechas, informe: null };

  const { productos, mercados, informe: { fecha: dia, contenido } } = r;
  const producto = (nombre) => ({ id: productos[nombre] ?? null, nombre });
  const mercado = (m) => ({ id: mercados[m.mercado] ?? null, nombre: m.mercado, departamento: m.departamento ? titulo(m.departamento) : null });
  const cambios = (lista) => (lista ?? []).map((c) => ({
    producto: producto(c.producto), mercado: mercado(c), precio: pesos(c.precio), anterior: pesos(c.anterior), pct: redondear(c.var_pct, 1),
  }));
  const extremo = (e) => ({ mercado: mercado(e), precio: pesos(e.precio) });
  return {
    fromDB: true, actualizacion: actualizacion(fechas[0]), fechas,
    informe: {
      fecha: dia,
      cobertura: {
        precios: contenido.cobertura?.series_con_dato ?? null, mercados: contenido.cobertura?.mercados_con_dato ?? null,
        mercados_activos: contenido.cobertura?.mercados_activos ?? null,
      },
      dia: { subidas: cambios(contenido.mayores_subidas_dia), bajadas: cambios(contenido.mayores_bajadas_dia) },
      semana: { subidas: cambios(contenido.mayores_subidas_7d), bajadas: cambios(contenido.mayores_bajadas_7d) },
      diferencias: (contenido.brecha_entre_mercados ?? []).map((b) => ({
        producto: producto(b.producto), mercados: b.n_mercados, barato: extremo(b.mas_barato), caro: extremo(b.mas_caro),
      })),
      departamentos: (contenido.por_departamento ?? []).map((d) => ({
        departamento: titulo(d.departamento), precios: d.series, suben: d.suben_dia, bajan: d.bajan_dia,
        cambio_dia_pct: redondear(d.var_dia_mediana, 1), cambio_semana_pct: redondear(d.var_7d_mediana, 1),
      })),
      por_confirmar: (contenido.atipicos ?? []).map((a) => ({
        producto: producto(a.producto), mercado: mercado(a), precio: pesos(a.precio), promedio_45d: pesos(a.promedio_45d),
      })),
    },
  };
}, { cache: CACHE_5_MIN });
