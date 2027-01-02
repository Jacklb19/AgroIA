import { createHmac, randomBytes } from "node:crypto";
import { consultar } from "../db.js";
import { log } from "../log.js";

/* Mensajes por día y por visitante, y en total, para que nadie agote el cupo del modelo de lenguaje. El contador está
   en PostgreSQL (tabla chat_rate), así que vale para varias instancias. Si la base no responde, el asistente tampoco:
   es preferible a gastar sin control.
   La dirección IP no se guarda, solo su hash con CHAT_HASH_SALT. Sin esa variable la sal es aleatoria y el límite por
   visitante se reinicia con cada proceso; el total diario sigue valiendo. */

const SAL = process.env.CHAT_HASH_SALT || randomBytes(16).toString("hex");
const HOY = "(NOW() AT TIME ZONE 'America/Bogota')::date";

/* Un 0 vale: cierra el asistente. Vacío o mal escrito, se usa el valor por defecto. */
export function maximo(variable, defecto) {
  const texto = process.env[variable]?.trim() ?? "";
  return /^\d+$/.test(texto) ? Number(texto) : defecto;
}

/* Solo se confía en x-real-ip, que escriben Vercel y el proxy de la ECS reemplazando lo que mande el cliente.
   x-forwarded-for no sirve: el cliente puede añadirle valores. Sin proxy, todos comparten un mismo contador. */
let avisado = false;
function visitante(request) {
  const ip = request.headers.get("x-real-ip")?.trim() || "desconocida";
  if (ip === "desconocida" && !avisado) {
    avisado = true;
    log("aviso", "asistente_sin_ip", { detalle: "No llega x-real-ip: todos los visitantes comparten el límite diario de uno solo." });
  }
  return `ip:${createHmac("sha256", SAL).update(ip).digest("hex").slice(0, 24)}`;
}

/* Cuenta el mensaje y devuelve null si se permite, o el motivo por el que no. Los que pasan del límite por visitante
   no gastan el cupo de los demás. */
export async function motivoDeLimite(request) {
  const porVisitante = maximo("CHAT_LIMIT_IP_DIA", 20);
  const porDia = maximo("CHAT_LIMIT_GLOBAL_DIA", 500);
  if (!porVisitante || !porDia) return "El asistente está cerrado en este momento.";

  const [{ propio, total }] = await consultar(`
    WITH mio AS (
      INSERT INTO chat_rate (clave, dia, n) VALUES ($1, ${HOY}, 1)
      ON CONFLICT (clave, dia) DO UPDATE SET n = chat_rate.n + 1 RETURNING n
    ), todos AS (
      INSERT INTO chat_rate (clave, dia, n) SELECT 'global', ${HOY}, 1 FROM mio WHERE n <= $2
      ON CONFLICT (clave, dia) DO UPDATE SET n = chat_rate.n + 1 RETURNING n
    ), limpieza AS (
      DELETE FROM chat_rate WHERE dia < ${HOY} - 7
    )
    SELECT mio.n AS propio, todos.n AS total FROM mio LEFT JOIN todos ON TRUE
  `, [visitante(request), porVisitante], { reintentar: false });

  if (propio > porVisitante) {
    return `Llegaste al límite de ${porVisitante} mensajes por día. Vuelve mañana o consulta los datos en las demás páginas.`;
  }
  return total > porDia ? "El asistente alcanzó su cupo diario. Inténtalo de nuevo mañana." : null;
}
