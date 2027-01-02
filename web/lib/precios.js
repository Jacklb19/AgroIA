/* Precios mayoristas de cada día (SIPSA, DANE): tablas fact_precio_diario, pred_precio e informe_precio_diario. Es el
   precio por kilo en la central mayorista, no el que recibe quien produce. */
import { redondear } from "./api.js";
import { titulo } from "./modelo.js";

/* Lo que no se ha reportado en este tiempo, contado desde el último boletín, ya no sale en la lista. */
export const DIAS_ACTIVA = 30;

/* Un puente o la Semana Santa dejan hasta tres días hábiles sin boletín; más que eso es un atraso. */
export const DIAS_HABILES_SIN_DATO = 3;

const enColombia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" });
export const hoyEnColombia = () => enColombia.format(new Date());

const UN_DIA = 86_400_000;

/* Días de lunes a viernes después de `desde` y hasta `hasta`, los dos AAAA-MM-DD. No descuenta festivos. */
export function diasHabiles(desde, hasta) {
  let n = 0;
  for (let t = Date.parse(desde) + UN_DIA; t <= Date.parse(hasta); t += UN_DIA) n += new Date(t).getUTCDay() % 6 ? 1 : 0;
  return n;
}

/* De cuándo es el último boletín y si está atrasado; null si no hay precios. */
export function actualizacion(fecha, hoy = hoyEnColombia()) {
  if (!fecha) return null;
  const dias = diasHabiles(fecha, hoy);
  return { fecha, dias_habiles: dias, atrasado: dias > DIAS_HABILES_SIN_DATO };
}

export const ULTIMO_BOLETIN = "(SELECT MAX(fecha) FROM fact_precio_diario)";

/* Precio más reciente entre `desde` y `hasta` días antes del último de la serie `u`. Pasado ese tiempo ya no es una
   comparación con el día, la semana o el mes, y queda en null. */
const antes = (desde, hasta) => `(
  SELECT json_build_object('precio', a.precio_prom_kg, 'fecha', a.fecha)
  FROM fact_precio_diario a
  WHERE a.id_producto = u.id_producto AND a.id_central = u.id_central AND a.fecha BETWEEN u.fecha - ${desde} AND u.fecha - ${hasta}
  ORDER BY a.fecha DESC LIMIT 1)`;
export const HACE_UN_DIA = antes(7, 1), HACE_UNA_SEMANA = antes(14, 7), HACE_UN_MES = antes(45, 30);

/* Mayúsculas sin tildes, para buscar y ordenar igual en PostgreSQL y en la copia, que no conoce el alfabeto español. */
export const SIN_TILDES = (columna) => `translate(upper(${columna}), 'áéíóúüñÁÉÍÓÚÜÑ', 'AEIOUUNAEIOUUN')`;
export const sinTildes = (texto) => texto.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();

export const pesos = (v) => redondear(v, 0);
const cambio = (precio, a) => a && { pct: redondear((precio / a.precio - 1) * 100, 1), fecha: a.fecha };

/* Una fila de las consultas, como la publica la API. */
export const precioDe = (f) => ({
  producto: { id: f.id_producto, nombre: f.producto, grupo: f.grupo },
  mercado: { id: f.id_central, nombre: f.mercado, departamento: f.departamento && titulo(f.departamento) },
  fecha: f.fecha,
  precio: pesos(f.precio), minimo: pesos(f.minimo), maximo: pesos(f.maximo),
  cambio_dia: cambio(f.precio, f.dia), cambio_semana: cambio(f.precio, f.semana), cambio_mes: cambio(f.precio, f.mes),
});
