import { CACHE_5_MIN, entero, parametros, quiereCsv, ruta } from "@/lib/api";
import { descargaCsv } from "@/lib/csv";
import { ErrorEntrada } from "@/lib/errores";
import { seriePrecio } from "@/lib/preciosBd";

const COLUMNAS = ["Producto", "Mercado", "Fecha", "Tipo", "Precio mayorista (COP/kg)", "Mínimo", "Máximo", "Fuente"];

/* Un producto en un mercado: último precio, historia de ?dias= (90 si falta) y pronóstico de los próximos días hábiles. */
export const GET = ruta("precios_serie", async (request) => {
  const q = parametros(request);
  const producto = entero(q.get("producto"), "producto"), mercado = entero(q.get("mercado"), "mercado");
  const dias = q.get("dias") ? entero(q.get("dias"), "dias", { min: 7, max: 4000 }) : 90;
  const enCsv = quiereCsv(q);

  const r = await seriePrecio(producto, mercado, dias);
  if (!r) {
    const motivo = "No hay precios de ese producto en ese mercado.";
    if (enCsv) throw new ErrorEntrada(motivo, 404);     // no hay archivo que entregar
    return { fromDB: true, sin_datos: true, motivo };
  }
  const { ultimo, serie, pronostico } = r;
  if (enCsv) {
    const quien = [ultimo.producto.nombre, ultimo.mercado.nombre];
    return descargaCsv(`alpa-precio-${producto}-${mercado}-${ultimo.fecha}`, COLUMNAS, [
      ...serie.map((s) => [...quien, s.fecha, "Observado", s.precio, s.minimo, s.maximo, "SIPSA, DANE"]),
      ...(pronostico?.dias ?? []).map((d) => [...quien, d.fecha, d.sin_cambio ? "Repite el último precio" : "Pronóstico", d.precio, d.low, d.high, "Alpa"]),
    ]);
  }
  return { fromDB: true, ...r };
}, { cache: CACHE_5_MIN });
