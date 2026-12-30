/* Crea la copia de solo lectura que publica la demo sin servidor de base de datos. Lee de la entrada estándar el SQL de
   pg_dump con INSERT. El comando completo está en docs/alpa/vercel.md. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { MESES_EN_COPIA, empacar } from "../lib/copia.js";

const destino = process.argv[2];
if (!destino || process.stdin.isTTY) {
  console.error("Uso: pg_dump --no-owner --rows-per-insert=1000 --exclude-table-data='chat_*' <conexión> | node scripts/crear-copia.mjs ARCHIVO");
  process.exit(2);
}

/* Solo \n separa líneas: un texto puede llevar \r u otros separadores, y así llegan intactos. */
async function* lineas(entrada) {
  let resto = "";
  for await (const trozo of entrada.setEncoding("utf8")) {
    const partes = (resto + trozo).split("\n");
    resto = partes.pop();
    yield* partes;
  }
  if (resto) yield resto;
}

/* De los precios va solo la historia reciente: con toda, la copia pesa casi la mitad más y pide más memoria al abrirla. Se cuenta desde el último dato de cada tabla. */
const RECORTES = {
  fact_precio_diario: `DELETE FROM fact_precio_diario
    WHERE fecha <= (SELECT MAX(fecha) FROM fact_precio_diario) - INTERVAL '${MESES_EN_COPIA.precios} months'`,
  fact_precio_insumo_departamento: `DELETE FROM fact_precio_insumo_departamento WHERE id_tiempo IN (SELECT id_tiempo FROM dim_tiempo
    WHERE fecha <= (SELECT MAX(fecha) FROM fact_precio_insumo_departamento JOIN dim_tiempo USING (id_tiempo)) - INTERVAL '${MESES_EN_COPIA.insumos} months')`,
};

const carpeta = mkdtempSync(join(tmpdir(), "alpa-copia-"));
try {
  const base = new PGlite(carpeta);
  await base.exec("CREATE ROLE alpa_web NOLOGIN; CREATE ROLE alpa_carga NOLOGIN; CREATE ROLE alpa_tableros NOLOGIN");
  /* Por partes, para no tener todo el SQL en memoria. Se omiten las dos órdenes de psql que escribe pg_dump y pg_attver,
     un dato interno que otra versión de PostgreSQL rechaza. */
  let sql = "", completo = false;
  for await (const linea of lineas(process.stdin)) {
    if (/^\\(un)?restrict /.test(linea) || linea.includes(" SET (pg_attver=")) continue;
    completo ||= linea.startsWith("-- PostgreSQL database dump complete");
    sql += linea + "\n";
    if (sql.length > 4e6 && linea.trimEnd().endsWith(");")) { await base.exec(sql); sql = ""; }
  }
  await base.exec(sql);
  await base.exec("RESET ALL");
  if (!completo) throw new Error("El volcado llegó cortado: revisa el error de pg_dump.");
  /* La copia se publica: no puede llevar conversaciones. */
  const { rows: tablas } = await base.query("SELECT relname FROM pg_class WHERE relkind = 'r' AND relname LIKE 'chat\\_%'");
  for (const { relname } of tablas) {
    const { rows: [{ hay }] } = await base.query(`SELECT EXISTS (SELECT 1 FROM public."${relname}") AS hay`);
    if (hay) throw new Error(`${relname} tiene conversaciones y no se publican: agrega --exclude-table-data='chat_*' a pg_dump.`);
  }
  const { rows: [{ activas }] } = await base.query("SELECT count(*)::int AS activas FROM model_version WHERE activo");
  if (!activas) throw new Error("La base no tiene un modelo activo: la web no mostraría pronósticos.");
  for (const [tabla, orden] of Object.entries(RECORTES)) {
    const { rows: [{ esta }] } = await base.query("SELECT to_regclass($1) IS NOT NULL AS esta", [tabla]);
    if (esta) { await base.exec(orden); await base.exec(`VACUUM FULL ${tabla}`); }
  }
  for (const orden of ["VACUUM ANALYZE", "CHECKPOINT", "SELECT pg_switch_wal()", "CHECKPOINT"]) await base.exec(orden);
  const { rows: [{ registro }] } = await base.query("SELECT pg_walfile_name(pg_current_wal_lsn()) AS registro");
  await base.close();

  /* Tras un cierre limpio solo hace falta el registro de transacciones en uso; los anteriores pesan más que los datos. */
  const archivos = readdirSync(carpeta, { recursive: true, withFileTypes: true }).flatMap((e) => {
    const completa = join(e.parentPath, e.name), ruta = relative(carpeta, completa).replaceAll("\\", "/");
    if (e.isDirectory()) return [[ruta, null]];
    return /^pg_wal\/[0-9A-F]{24}$/.test(ruta) && e.name !== registro ? [] : [[ruta, readFileSync(completa)]];
  });
  mkdirSync(dirname(destino), { recursive: true });
  const copia = empacar(archivos);
  writeFileSync(destino, copia);
  console.log(`Copia lista en ${destino}: ${(copia.length / 1e6).toFixed(0)} MB.`);
} catch (err) {
  console.error(`No se creó la copia: ${err.message}`);   // el error completo de PGlite incluye todo el SQL
  process.exitCode = 1;
} finally {
  rmSync(carpeta, { recursive: true, force: true });
}
