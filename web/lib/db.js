import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { abrirCopia } from "./copia.js";
import { ErrorBD } from "./errores.js";
import { log } from "./log.js";

const LOCALES = new Set(["localhost", "127.0.0.1", "::1"]);

/* Cifrado de la conexión, con los mismos modos que load/db.py:
     disable      sin cifrar; por defecto solo en localhost
     require      cifrada sin comprobar el certificado; por defecto en los demás servidores
     verify-ca    exige un certificado firmado por DB_SSL_CA
     verify-full  además exige que el certificado corresponda a DB_HOST
   DB_SSL_CA es la ruta del certificado o su contenido PEM (admite saltos de línea escritos como \n). */
export function opcionesTls(host, env = process.env) {
  const modo = (env.DB_SSL || (LOCALES.has(host) ? "disable" : "require")).trim().toLowerCase();
  if (modo === "disable") return false;
  if (modo === "require") return { rejectUnauthorized: false };
  if (modo !== "verify-ca" && modo !== "verify-full") {
    throw new Error(`DB_SSL no admite "${modo}". Usa disable, require, verify-ca o verify-full.`);
  }
  const valor = (env.DB_SSL_CA || "").trim();
  if (!valor) throw new Error(`DB_SSL=${modo} necesita el certificado de la CA en DB_SSL_CA.`);
  const ca = valor.startsWith("-----BEGIN") ? valor.replace(/\\n/g, "\n") : readFileSync(valor, "utf8");
  /* host: sin él, una dirección IP se compararía con "localhost". */
  return { ca, rejectUnauthorized: true, host, ...(modo === "verify-ca" && { checkServerIdentity: () => undefined }) };
}

function crearPool() {
  const host = process.env.DB_HOST || "localhost";
  const pool = new Pool({
    host,
    port:     Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user:     process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl:      opcionesTls(host),
    max:      Number(process.env.DB_POOL_MAX) || 5,
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 5000,
    query_timeout:           20000,
    idleTimeoutMillis:       60000,
    application_name:        "alpa-web",
  });
  /* Sin este manejador, una conexión inactiva que se corta termina el proceso de Node. */
  pool.on("error", (err) => log("aviso", "bd_conexion_inactiva", { codigo: err.code }));
  return pool;
}

/* Si la copia no abre, la siguiente consulta lo intenta de nuevo: guardar el fallo dejaría la web caída hasta reiniciarla. */
const abrirCopiaUnaVez = () => abrirCopia(process.env.DB_COPIA).catch((err) => { globalThis._alpaPool = undefined; throw err; });

const CORTE = /^(08|57P0)|^(ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE)$/;
const MENSAJE_CORTE = /timeout exceeded when trying to connect|Connection terminated/i;
const esCorte = (err) => CORTE.test(err?.code || "") || MENSAJE_CORTE.test(err?.message || "");

/* PostgreSQL contestó con un error que no es de disponibilidad (sin conexión, sin acceso, sin recursos, consulta cancelada
   o base sin migrar): el fallo está en la consulta y no se debe anunciar como una caída de la base. */
const DISPONIBILIDAD = /^(08|28|53|57|3D000|42P01)/;
const esDeConsulta = (err) => Boolean(err?.severity) && !DISPONIBILIDAD.test(err.code);

/* Ejecuta una consulta y devuelve sus filas. Ante un corte de conexión se reintenta una vez, porque el
   servidor cierra conexiones inactivas. Las escrituras pasan { reintentar: false } para no repetirse. */
export async function consultar(sql, valores = [], { reintentar = true } = {}) {
  /* El pool vive en globalThis para que las recargas de "next dev" no abran uno nuevo cada vez. */
  try {
    globalThis._alpaPool ??= process.env.DB_COPIA ? abrirCopiaUnaVez() : crearPool();
    return (await (await globalThis._alpaPool).query(sql, valores)).rows;
  } catch (err) {
    if (esDeConsulta(err)) throw err;
    if (!reintentar || !esCorte(err)) throw new ErrorBD(err);
    await new Promise((listo) => setTimeout(listo, 300));
    return consultar(sql, valores, { reintentar: false });
  }
}

/* Para tablas de una migración que la base quizá no tiene todavía: si faltan, responde como si estuvieran vacías. */
export async function consultarSiExiste(sql, valores) {
  try {
    return await consultar(sql, valores);
  } catch (err) {
    if (err.code === "42P01") return [];
    throw err;
  }
}
