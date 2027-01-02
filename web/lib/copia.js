import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { types } from "pg";

/* Meses de historia que lleva la copia de las tablas más grandes, contados desde su último dato: con todo, no cabría en el
   despliegue. `recorte` dice cuántos son, para avisarlo en la página, o null si se lee la base completa. */
export const MESES_EN_COPIA = { precios: 13, insumos: 36 };
export const recorte = (tabla) => (process.env.DB_COPIA ? MESES_EN_COPIA[tabla] : null);

/* Copia de la base dentro de la propia web, para publicar la demo sin un servidor PostgreSQL: DB_COPIA es la ruta del
   archivo que crea scripts/crear-copia.mjs. Formato: una línea JSON con [ruta, tamaño] de cada archivo y, después, los
   archivos seguidos; todo en gzip. Una carpeta vacía tiene tamaño -1. */
export function empacar(archivos) {
  const indice = archivos.map(([ruta, datos]) => [ruta, datos ? datos.length : -1]);
  return gzipSync(Buffer.concat([Buffer.from(JSON.stringify(indice) + "\n"), ...archivos.map(([, datos]) => datos ?? Buffer.alloc(0))]));
}

export function desempacar(archivo, carpeta) {
  const datos = gunzipSync(readFileSync(archivo));
  let desde = datos.indexOf("\n") + 1;
  for (const [ruta, tamano] of JSON.parse(datos.subarray(0, desde))) {
    const destino = join(carpeta, ruta);
    if (relative(carpeta, destino).split(sep)[0] === "..") throw new Error(`La copia tiene una ruta fuera de su carpeta: ${ruta}`);
    if (tamano < 0) { mkdirSync(destino, { recursive: true }); continue; }
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, datos.subarray(desde, desde += tamano));
  }
}

/* PostgreSQL necesita escribir en su carpeta, así que se abre una copia temporal: lo que cambie se pierde con ella.
   Entra con el rol de la web, que no puede modificar los datos, y convierte los tipos igual que pg. */
export async function abrirCopia(archivo) {
  const { PGlite, types: { INT8, NUMERIC, DATE, TIMESTAMP, TIMESTAMPTZ } } = await import("@electric-sql/pglite");
  const parsers = Object.fromEntries([INT8, NUMERIC, DATE, TIMESTAMP, TIMESTAMPTZ].map((tipo) => [tipo, types.getTypeParser(tipo)]));
  const carpeta = mkdtempSync(join(tmpdir(), "alpa-"));
  const borrar = () => { try { rmSync(carpeta, { recursive: true, force: true }); } catch { /* la limpia el sistema */ } };
  try {
    desempacar(archivo, carpeta);
    const base = new PGlite(carpeta, { parsers });
    await base.exec("SET ROLE alpa_web");
    process.once("exit", borrar);
    return base;
  } catch (err) {
    borrar();
    throw err;
  }
}
