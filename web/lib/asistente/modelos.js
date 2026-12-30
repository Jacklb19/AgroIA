import Anthropic from "@anthropic-ai/sdk";
import { log } from "../log.js";
import { HERRAMIENTAS, ejecutar } from "./herramientas.js";
import { PROMPT } from "./prompt.js";

/* Modelos de lenguaje del asistente: Claude si hay ANTHROPIC_API_KEY; si no, Groq. Ambos reciben las mismas
   herramientas e instrucciones, y piden consultas hasta tener con qué responder. */

const MAX_VUELTAS = 5;
const SIN_RESPUESTA = "No pude procesar tu consulta. Intenta reformularla.";
const CORTADA = "\n\n(La respuesta quedó incompleta por su longitud. Pregunta por una parte más concreta.)";

/* El proveedor no respondió. `estado` es el código HTTP para el navegador; el detalle queda en el registro. */
export class ErrorModelo extends Error {
  constructor(proveedor, estadoProveedor, detalle) {
    super(`${proveedor}: ${detalle}`);
    this.name = "ErrorModelo";
    this.estado = estadoProveedor === 429 ? 429 : 502;
    this.registro = { proveedor, estado: estadoProveedor ?? null, detalle: String(detalle).slice(0, 300) };
  }
}

export const hayModelo = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.GROQ_API_KEY);

/* mensajes: [{ role: "user" | "assistant", content: texto }], el último del usuario. Devuelve el texto de respuesta.
   Toda la pregunta, con sus vueltas y esperas, tiene cincuenta segundos: la plataforma corta la ruta a los sesenta. */
export async function responder(mensajes) {
  const plazo = Number(process.env.CHAT_PLAZO_MS) || 50_000;
  const inicio = Date.now();
  const control = new AbortController();
  /* Se responde sin más consultas en la última vuelta o cuando ya pasó la mitad del plazo. */
  const turno = { signal: control.signal, esUltima: (vuelta) => vuelta === MAX_VUELTAS - 1 || Date.now() - inicio > plazo / 2 };
  let reloj;
  const vencido = new Promise((_, rechazar) => {
    reloj = setTimeout(() => {
      rechazar(new ErrorModelo("asistente", undefined, `sin respuesta en ${plazo} ms`));
      control.abort();
    }, plazo);
  });
  try {
    return await Promise.race([process.env.ANTHROPIC_API_KEY ? conClaude(mensajes, turno) : conGroq(mensajes, turno), vencido]);
  } catch (err) {
    if (err instanceof ErrorModelo) log("error", "asistente_modelo", err.registro);
    throw err;
  } finally {
    clearTimeout(reloj);
  }
}

const final = (texto, cortada) => (texto?.trim() ? texto.trim() + (cortada ? CORTADA : "") : SIN_RESPUESTA);

async function conClaude(mensajes, { signal, esUltima }) {
  const cliente = new Anthropic({ maxRetries: 1 });
  const conversacion = [...mensajes];
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const ultima = esUltima(vuelta);
    let r;
    try {
      r = await cliente.beta.messages.create({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6",
        max_tokens: 8000,
        output_config: { effort: "low" },
        /* Si el modelo rechaza una pregunta por seguridad, Anthropic la reintenta con el modelo que recomienda. */
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        cache_control: { type: "ephemeral" },
        system: PROMPT,
        tools: HERRAMIENTAS.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
        ...(ultima && { tool_choice: { type: "none" } }),
        messages: conversacion,
      }, { signal });
    } catch (err) {
      throw new ErrorModelo("anthropic", err instanceof Anthropic.APIError ? err.status : undefined, err.message);
    }

    if (ultima || r.stop_reason !== "tool_use") {
      return final(r.content.filter((b) => b.type === "text").map((b) => b.text).join("\n"), r.stop_reason === "max_tokens");
    }
    /* Los bloques vuelven completos y sin cambios: los de razonamiento dejan de valer si se editan. */
    conversacion.push({ role: "assistant", content: r.content });
    conversacion.push({
      role: "user",
      content: await Promise.all(r.content.filter((b) => b.type === "tool_use").map(async (b) => ({
        type: "tool_result", tool_use_id: b.id, content: await ejecutar(b.name, b.input),
      }))),
    });
  }
}

const GROQ_RESPALDO = "openai/gpt-oss-20b";
const MAX_ESPERA_S = 15;

/* El plan gratuito de Groq limita los tokens por minuto: ante un 429 se espera lo que indica la respuesta, hasta
   quince segundos. Si el modelo configurado ya no existe se usa el de respaldo. */
async function pedirGroq(cuerpo, signal, intentos = 2) {
  const base = process.env.GROQ_BASE_URL || "https://api.groq.com";
  let res;
  let texto;
  try {
    res = await fetch(`${base}/openai/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify(cuerpo),
      signal,
    });
    texto = await res.text();
    if (res.ok) return JSON.parse(texto);
  } catch (err) {
    throw new ErrorModelo("groq", res?.status, err.message);
  }

  if (res.status === 404 && cuerpo.model !== GROQ_RESPALDO) {
    log("aviso", "asistente_modelo_no_disponible", { modelo: cuerpo.model, respaldo: GROQ_RESPALDO });
    return pedirGroq({ ...cuerpo, model: GROQ_RESPALDO }, signal, intentos);
  }
  if (res.status === 429 && intentos > 0) {
    const espera = Number.parseFloat(res.headers.get("retry-after")) || Number.parseFloat(/try again in ([\d.]+)s/.exec(texto)?.[1]) || 5;
    if (espera <= MAX_ESPERA_S) {
      await new Promise((listo) => setTimeout(listo, (espera + 0.5) * 1000));
      return pedirGroq(cuerpo, signal, intentos - 1);
    }
  }
  throw new ErrorModelo("groq", res.status, texto);
}

/* En la última vuelta gpt-oss a veces pide otra consulta aunque se le prohíba, y Groq lo devuelve como error. Por eso
   recibe lo ya consultado como texto, sin herramientas a la vista. */
async function conGroq(mensajes, { signal, esUltima }) {
  const inicial = [{ role: "system", content: PROMPT }, ...mensajes];
  const conversacion = [...inicial];
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const ultima = esUltima(vuelta);
    const consultado = conversacion.filter((m) => m.role === "tool").map((m) => m.content);
    const r = await pedirGroq({
      model: process.env.GROQ_MODEL || GROQ_RESPALDO,
      ...(ultima
        ? { messages: [...inicial, { role: "user", content: `Resultados de la base de datos:\n${consultado.join("\n") || "ninguno"}\n\nResponde mi pregunta solo con ellos.` }] }
        : {
          messages: conversacion,
          tools: HERRAMIENTAS.map(({ name, description, input_schema }) => ({ type: "function", function: { name, description, parameters: input_schema } })),
        }),
      max_tokens: 1500,
      temperature: 0.2,
    }, signal);
    const { message: mensaje = {}, finish_reason: motivo } = r?.choices?.[0] ?? {};
    if (ultima || !mensaje.tool_calls?.length) return final(mensaje.content, motivo === "length");

    conversacion.push({ role: "assistant", content: mensaje.content || null, tool_calls: mensaje.tool_calls });
    conversacion.push(...await Promise.all(mensaje.tool_calls.map(async ({ id, function: f }) => ({
      role: "tool", tool_call_id: id, content: await conArgumentos(f),
    }))));
  }
}

function conArgumentos({ name, arguments: texto }) {
  let args;
  try {
    args = JSON.parse(texto || "{}");
  } catch {
    return JSON.stringify({ error: "Los argumentos no son JSON válido." });
  }
  return ejecutar(name, args);
}
