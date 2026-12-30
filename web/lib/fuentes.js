import { consultar } from "./db.js";

/* Fuentes de datos con lo que se sabe de su última carga (tabla fuente_dato, la llena el ETL).
   Una base sin la migración 008 no tiene la tabla y devuelve una lista vacía. */
export async function fuentesCargadas() {
  try {
    return await consultar(`
      SELECT id_fuente, nombre, entidad, referencia, tabla, periodo, es_sintetico, calidad,
             filas_origen::float8 AS filas_origen,
             to_char(fecha_disponible, 'YYYY-MM-DD') AS fecha_disponible,
             to_char(fecha_descarga, 'YYYY-MM-DD')   AS fecha_descarga
      FROM fuente_dato ORDER BY id_fuente`);
  } catch (err) {
    if (err.code === "42P01") return [];
    throw err;
  }
}
