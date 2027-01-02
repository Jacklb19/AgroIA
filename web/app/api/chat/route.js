import { leerJson, ruta } from "@/lib/api";
import { hayModelo } from "@/lib/asistente/clave";
import { motivoDeLimite } from "@/lib/asistente/limite";
import { ErrorModelo, responder } from "@/lib/asistente/modelos";
import { MENSAJE_FUERA_DE_TEMA, fueraDeTema } from "@/lib/asistente/prompt";
import { ErrorEntrada } from "@/lib/errores";

export const maxDuration = 60;

const MAX_CARACTERES = 2000;
const MAX_MENSAJES = 8;          // suficiente contexto con pocos tokens

/* Últimos mensajes de la conversación, empezando y terminando en uno del usuario como exige el modelo. */
function conversacionDe(messages) {
  if (!Array.isArray(messages)) throw new ErrorEntrada("messages debe ser una lista de mensajes.");
  const validos = messages
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map(({ role, content }) => ({ role, content }));
  if (validos.at(-1)?.role !== "user") throw new ErrorEntrada("El último mensaje debe ser del usuario y tener texto.");
  if (validos.at(-1).content.length > MAX_CARACTERES) {
    throw new ErrorEntrada(`Cada mensaje puede tener como máximo ${MAX_CARACTERES} caracteres.`);
  }
  const recientes = validos.slice(-MAX_MENSAJES).map((m) => ({ ...m, content: m.content.slice(0, 2 * MAX_CARACTERES) }));
  return recientes.slice(recientes.findIndex((m) => m.role === "user"));
}

const fallo = (estado, error, extra) => Response.json({ error, ...extra }, { status: estado });

/* Asistente en lenguaje natural sobre los datos de la plataforma. Cuerpo: { messages }. No guarda la conversación: el
   navegador envía los mensajes anteriores en cada pregunta. */
export const POST = ruta("chat", async (request) => {
  const { messages } = await leerJson(request);
  const conversacion = conversacionDe(messages);
  const pregunta = conversacion.at(-1).content;

  if (fueraDeTema(pregunta)) return { reply: MENSAJE_FUERA_DE_TEMA, fuera_de_tema: true };
  if (!hayModelo()) return fallo(503, "El asistente no está configurado en este servidor.");

  const limite = await motivoDeLimite(request);
  if (limite) return fallo(429, limite, { reply: limite });

  try {
    return { reply: await responder(conversacion) };
  } catch (err) {
    if (!(err instanceof ErrorModelo)) throw err;
    return err.estado === 429
      ? fallo(429, "El asistente está recibiendo muchas consultas en este momento.", { ocupado: true })
      : fallo(502, "El asistente no está disponible en este momento.");
  }
});
