import { ErrorBD, ErrorEntrada } from "./errores.js";
import { idPeticion, log } from "./log.js";

/* Rutas del piloto: cada respuesta sale de la base en ese momento. */
export const SIN_CACHE = "no-store";
/* Agregados nacionales: la red de distribución puede reutilizarlos cinco minutos. Con la copia incrustada (DB_COPIA) los datos no
   cambian hasta que se publica otra vez, y valen un día. Los errores nunca se guardan. */
export const CACHE_5_MIN = process.env.DB_COPIA ? "public, s-maxage=86400, stale-while-revalidate=604800" : "public, s-maxage=300, stale-while-revalidate=600";

export const ANIO_MIN = 2000;
export const ANIO_MAX = 2100;

/* Envuelve una ruta para que todas respondan igual:
     400  entrada inválida, con el motivo
     503  PostgreSQL no disponible
     500  cualquier otro fallo
   El detalle interno queda en el registro del servidor, junto al identificador que recibe el cliente. */
export function ruta(nombre, manejador, { cache = SIN_CACHE } = {}) {
  return async (request) => {
    const inicio = Date.now();
    const id = idPeticion(request);
    let respuesta;
    let fallo;
    try {
      const datos = await manejador(request);
      respuesta = datos instanceof Response ? datos : Response.json(datos);
      if (!respuesta.headers.has("Cache-Control")) respuesta.headers.set("Cache-Control", respuesta.ok ? cache : SIN_CACHE);
    } catch (err) {
      fallo = err;
      const [estado, cuerpo] =
        err instanceof ErrorEntrada ? [err.estado, { error: err.message }]
        : err instanceof ErrorBD    ? [503, { error: "La base de datos no está disponible en este momento.", fromDB: false, request_id: id }]
        :                             [500, { error: "Ocurrió un error interno.", request_id: id }];
      respuesta = Response.json(cuerpo, { status: estado, headers: { "Cache-Control": SIN_CACHE } });
    }
    respuesta.headers.set("x-request-id", id);
    const grave = respuesta.status >= 500;
    log(grave ? "error" : "info", nombre, {
      id, estado: respuesta.status, ms: Date.now() - inicio,
      ...(grave && fallo && { codigo: fallo.code, detalle: fallo.message }),
    });
    return respuesta;
  };
}

/* Texto del cuerpo. Deja de leer en cuanto supera el máximo, para que un envío enorme no ocupe memoria. */
async function leerTexto(request, maximo) {
  const comprobar = (bytes) => {
    if (bytes > maximo) throw new ErrorEntrada("El cuerpo de la petición es demasiado grande.", 413);
  };
  comprobar(Number(request.headers.get("content-length")));
  const partes = [];
  let bytes = 0;
  for await (const parte of request.body ?? []) {
    comprobar(bytes += parte.length);
    partes.push(parte);
  }
  return new TextDecoder().decode(Buffer.concat(partes));
}

/* Cuerpo JSON de la petición; debe ser un objeto. */
export async function leerJson(request, { maximo = 100_000 } = {}) {
  const texto = await leerTexto(request, maximo);
  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new ErrorEntrada("El cuerpo de la petición debe ser JSON válido.");
  }
  if (datos === null || typeof datos !== "object" || Array.isArray(datos)) {
    throw new ErrorEntrada("El cuerpo de la petición debe ser un objeto JSON.");
  }
  return datos;
}

export const parametros = (request) => new URL(request.url).searchParams;

/* Código DIVIPOLA: siempre texto, porque como número perdería el cero inicial (05001 → 5001). */
export function divipola(valor, nombre = "id_municipio") {
  const texto = typeof valor === "string" ? valor.trim() : "";
  if (!/^\d{5}$/.test(texto)) throw new ErrorEntrada(`${nombre} debe ser el código DIVIPOLA de cinco dígitos, enviado como texto.`);
  return texto;
}

/* Código de departamento de un filtro; null si no se pide. */
export function codigoDepartamento(valor) {
  if (valor && !/^\d{2}$/.test(valor)) throw new ErrorEntrada("departamento debe ser el código DIVIPOLA de dos dígitos, enviado como texto.");
  return valor || null;
}

export function entero(valor, nombre, { min = 1, max = 2_147_483_647 } = {}) {
  const texto = ["string", "number"].includes(typeof valor) ? String(valor).trim() : "";
  const n = /^\d{1,10}$/.test(texto) ? Number(texto) : NaN;
  if (!(n >= min && n <= max)) {
    throw new ErrorEntrada(`${nombre} debe ser un número entero ${max === 2_147_483_647 ? "positivo" : `entre ${min} y ${max}`}.`);
  }
  return n;
}

export const anioDe = (valor, nombre = "anio") => entero(valor, nombre, { min: ANIO_MIN, max: ANIO_MAX });

/* Fecha real escrita como AAAA-MM-DD. */
export function fechaIso(valor, nombre) {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(valor) ? new Date(valor) : null;
  if (!fecha || Number.isNaN(fecha.getTime()) || !fecha.toISOString().startsWith(valor)) {
    throw new ErrorEntrada(`${nombre} debe ser una fecha como 2026-12-30.`);
  }
  return valor;
}

/* Uno de los valores permitidos; si falta, el primero. */
export function opcion(valor, nombre, permitidos) {
  if (valor && !permitidos.includes(valor)) throw new ErrorEntrada(`${nombre} debe ser uno de estos: ${permitidos.join(", ")}.`);
  return valor || permitidos[0];
}

/* Texto libre de un filtro; vacío si no se pide. El carácter nulo se rechaza aquí porque PostgreSQL no lo admite. */
export function textoDe(valor, nombre) {
  const texto = (valor ?? "").trim();
  if (texto.length > 100) throw new ErrorEntrada(`${nombre} admite hasta 100 caracteres.`);
  if (texto.includes("\0")) throw new ErrorEntrada(`${nombre} tiene un carácter que no se puede leer.`);
  return texto;
}

/* Con ?formato=csv la ruta entrega la misma lista como archivo. */
export const quiereCsv = (q) => opcion(q.get("formato"), "formato", ["json", "csv"]) === "csv";

/* Redondea sin convertir un dato ausente en cero. */
export const redondear = (v, decimales = 2) => (v == null || !Number.isFinite(Number(v)) ? null : +Number(v).toFixed(decimales));
