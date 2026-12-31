"use client";
import Link from "next/link";
import { useState, useRef, useEffect, Fragment } from "react";
import { Icon } from "./icons";
import { Fallo, SectionHead } from "./ui";
import { pedir } from "./useConsulta";

const MAX_CARACTERES = 2000;      // el mismo tope que aplica la API por mensaje

/* Preguntas que el asistente puede responder con sus consultas a la base. */
const IDEAS = [
  { tema: "Rendimiento", icon: Icon.wheat, preguntas: [
    "¿Qué rendimiento se espera para maíz en El Espinal?",
    "Compara Espinal y Saldaña en maíz",
  ] },
  { tema: "El Niño y La Niña", icon: Icon.sun, preguntas: [
    "¿Hay fenómeno de El Niño en este momento?",
    "¿Qué pasa con la papa en Pasto si hay El Niño?",
  ] },
  { tema: "Clima y precios", icon: Icon.cloudRain, preguntas: [
    "¿Ha habido sequía en Ibagué en los últimos meses?",
    "¿A cómo está la papa?",
  ] },
  { tema: "Cultivos y modelo", icon: Icon.sprout, preguntas: [
    "¿Qué cultivos son los principales en Manizales?",
    "¿Qué tan preciso es el modelo?",
  ] },
];

const CAPACIDADES = [
  "Consultar el rendimiento esperado por municipio y cultivo",
  "Comparar de 2 a 5 municipios",
  "Mostrar el pronóstico con El Niño, con La Niña o en un año normal",
  "Decir qué municipios rinden más o menos en un cultivo",
  "Mostrar los cultivos principales de un municipio, con su pronóstico y la aptitud del suelo",
  "Consultar la fase de El Niño / La Niña",
  "Consultar el clima de hoy y el de los últimos seis meses, y decir si hubo sequía",
  "Decir a cómo está un producto en cada central mayorista y qué se espera; no es lo que se paga en la finca",
  "Consultar precios de insumos, jornales y arriendos en pesos",
  "Decir cuántos municipios están en sequía y cuáles son los más secos",
];

/* Formato mínimo para las respuestas: **negrita**, listas con "-", "•" o "1." */
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>
  );
}

function RichText({ text }) {
  const blocks = [];
  let list = null;
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const item = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (item) {
      if (!list) { list = []; blocks.push({ type: "ul", items: list, key: i }); }
      list.push(item[1]);
      return;
    }
    list = null;
    if (line) blocks.push({ type: "p", text: line.replace(/^#+\s*/, ""), key: i });
  });
  return blocks.map((b) =>
    b.type === "ul"
      ? <ul key={b.key}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>
      : <p key={b.key}>{inline(b.text)}</p>
  );
}

function BotAvatar() {
  return <div className="chat-avatar bot" aria-hidden="true"><Icon.sparkles size={16} /></div>;
}

function Mensaje({ msg, onHablar, hablando }) {
  const isUser = msg.role === "user";
  return (
    <div className={`chat-bubble ${isUser ? "user" : "ai"}`}>
      {!isUser && <BotAvatar />}
      <div className="bubble-body">
        <span className="solo-lector">{isUser ? "Tú: " : "Asistente: "}</span>
        {isUser ? msg.content : <RichText text={msg.content} />}
        {!isUser && onHablar && (
          <button
            type="button"
            className={`chat-speak ${hablando ? "active" : ""}`}
            onClick={onHablar}
            aria-label={hablando ? "Detener lectura" : "Escuchar respuesta"}
          >
            {hablando ? <Icon.stop size={12} /> : <Icon.volume size={13} />}
            {hablando ? "Detener" : "Escuchar"}
          </button>
        )}
      </div>
    </div>
  );
}

function Conversacion() {
  const [messages, setMessages] = useState([]);
  const [input, setInput]       = useState("");
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const messagesRef = useRef(null);
  const inputRef    = useRef(null);
  const peticion    = useRef(null);

  /* ── Voz (Web Speech API) ───────────────────────────────────────── */
  const [escuchando, setEscuchando]       = useState(false);
  const [vozDisponible, setVozDisponible] = useState(false);
  const [ttsDisponible, setTtsDisponible] = useState(false);
  const recognitionRef = useRef(null);

  useEffect(() => {
    setTtsDisponible(!!window.speechSynthesis);
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    setVozDisponible(true);
    const rec = new SR();
    rec.lang = "es-CO";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e) => setInput(Array.from(e.results).map((r) => r[0].transcript).join(""));
    rec.onend   = () => setEscuchando(false);
    rec.onerror = () => setEscuchando(false);
    recognitionRef.current = rec;
    return () => { try { rec.abort(); } catch {} };
  }, []);

  const toggleVoz = () => {
    const rec = recognitionRef.current;
    if (!rec) return;
    if (escuchando) { rec.stop(); return; }
    try { rec.start(); setEscuchando(true); } catch {}
  };

  /* ── Lectura en voz alta bajo demanda (botón por mensaje) ───────── */
  const [hablandoIdx, setHablandoIdx] = useState(null);

  const toggleHablar = (texto, idx) => {
    if (!window.speechSynthesis) return;
    if (hablandoIdx === idx) {
      window.speechSynthesis.cancel();
      setHablandoIdx(null);
      return;
    }
    const limpio = String(texto || "").replace(/[*_`>#]/g, "").slice(0, 600);
    const u = new SpeechSynthesisUtterance(limpio);
    u.lang = "es-CO";
    u.rate = 1.05;
    u.onend   = () => setHablandoIdx(null);
    u.onerror = () => setHablandoIdx(null);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setHablandoIdx(idx);
  };

  /* Al salir de la página se detiene la voz y se cancela la pregunta pendiente. */
  useEffect(() => () => {
    window.speechSynthesis?.cancel();
    peticion.current?.abort();
  }, []);

  useEffect(() => {
    if (messages.length) messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [messages, loading, error]);

  const enviar = async (texto = input) => {
    const txt = texto.trim();
    if (!txt || loading) return;

    /* Una pregunta que falló no se reenvía con las siguientes. */
    const previos = messages.at(-1)?.role === "user" ? messages.slice(0, -1) : messages;
    const conversacion = [...previos, { role: "user", content: txt }];
    const control = new AbortController();
    peticion.current = control;
    setMessages(conversacion);
    setInput("");
    setError(null);
    setLoading(true);

    try {
      const { reply } = await pedir("/api/chat", { cuerpo: { messages: conversacion }, signal: control.signal });
      if (!control.signal.aborted) setMessages([...conversacion, { role: "assistant", content: reply }]);
    } catch (err) {
      if (!control.signal.aborted) setError(err.message);
    } finally {
      if (!control.signal.aborted) setLoading(false);
    }
  };

  const reiniciar = () => {
    peticion.current?.abort();
    window.speechSynthesis?.cancel();
    setHablandoIdx(null);
    setMessages([]);
    setError(null);
    setLoading(false);
    inputRef.current.focus();
  };

  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); }
  };

  return (
    <div className="chat-main">
      <div className="chat-messages" ref={messagesRef} role="log" aria-label="Conversación" tabIndex={0}>
        {messages.length === 0 && !loading && (
          <div className="chat-empty">
            <div className="chat-empty-icon"><Icon.message size={28} strokeWidth={1.6} /></div>
            <h2 className="chat-empty-title">¿En qué te ayudo hoy?</h2>
            <p className="chat-empty-sub">Elige una pregunta de ejemplo o escribe la tuya.</p>
            <div className="idea-groups">
              {IDEAS.map((g) => (
                <div key={g.tema} className="idea-group">
                  <h3 className="idea-title"><g.icon size={14} /> {g.tema}</h3>
                  {g.preguntas.map((q) => (
                    <button key={q} type="button" className="chat-chip"
                      onClick={() => { messagesRef.current.focus(); enviar(q); }}>{q}</button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <Mensaje
            key={i}
            msg={m}
            hablando={hablandoIdx === i}
            onHablar={m.role === "assistant" && ttsDisponible ? () => toggleHablar(m.content, i) : undefined}
          />
        ))}
        {loading && (
          <div className="chat-bubble ai">
            <BotAvatar />
            <div className="bubble-body typing-dots"><span className="solo-lector">El asistente está consultando los datos…</span><i /><i /><i /></div>
          </div>
        )}
        {error && <Fallo reintentar={() => enviar(messages.at(-1).content)}>{error}</Fallo>}
      </div>

      <div className="chat-input-wrap">
        {messages.length > 0 && (
          <button type="button" className="chat-clear" onClick={reiniciar}>
            <Icon.refresh /> Nueva conversación
          </button>
        )}
        <div className="chat-input-row">
          <textarea
            ref={inputRef}
            className="chat-input"
            rows={1}
            maxLength={MAX_CARACTERES}
            aria-label="Tu pregunta"
            placeholder={escuchando ? "Escuchando…" : "Escribe tu pregunta…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
          />
          {vozDisponible && (
            <button
              type="button"
              onClick={toggleVoz}
              aria-label={escuchando ? "Detener dictado" : "Dictar pregunta"}
              title={escuchando ? "Detener dictado" : "Dictar pregunta"}
              className={`chat-send mic ${escuchando ? "listening" : ""}`}
            >
              <Icon.mic />
            </button>
          )}
          <button type="button" className="chat-send" onClick={() => enviar()} disabled={!input.trim() || loading} aria-label="Enviar">
            <Icon.send />
          </button>
        </div>
        <p className="chat-hint">
          Enter para enviar · Shift + Enter para nueva línea{vozDisponible ? " · puedes dictar con el micrófono" : ""}
        </p>
      </div>
    </div>
  );
}

const SALIDAS = [
  ["/prediccion", "Consultar un pronóstico"],
  ["/prioridades", "Qué revisar primero"],
  ["/precios", "Ver los precios de hoy"],
  ["/datos", "Explorar los datos"],
];

/* El servidor no tiene la clave de un modelo de lenguaje: se dice antes de que alguien escriba su pregunta. */
function SinActivar() {
  return (
    <div className="chat-main">
      <div className="chat-messages">
        <div className="chat-empty">
          <div className="chat-empty-icon"><Icon.message size={28} strokeWidth={1.6} /></div>
          <h2 className="chat-empty-title">El asistente todavía no está activo</h2>
          <p className="chat-empty-sub">Aún no puede recibir preguntas. Los datos que consultaría ya están en estas páginas.</p>
          <div className="salidas">
            {SALIDAS.map(([href, texto]) => <Link key={href} href={href} className="btn-outline">{texto}</Link>)}
          </div>
        </div>
      </div>
    </div>
  );
}

/* disponible: si el servidor tiene la clave de un modelo de lenguaje. */
export default function PageAsistente({ disponible }) {
  return (
    <section className="section page-top">
      <div className="container">
        <SectionHead principal eyebrow="Asistente con IA" tone="blue" title={disponible ? "Pregunta como le preguntarías a un asesor" : "Pronto podrás preguntar como a un asesor"}>
          {disponible ? "Escribe tu pregunta" : "Cuando esté activo, podrás preguntar"} sobre rendimientos, precios del día, insumos, sequía, clima o los cultivos de un municipio. El asistente
          consulta los datos de la plataforma y responde en lenguaje sencillo.
        </SectionHead>

        <div className="chat-layout">
          <aside className="chat-sidebar">
            <div className="chat-sidebar-card">
              <h2 className="cs-title"><Icon.sparkles size={14} /> Qué puede hacer</h2>
              <ul className="cs-list">
                {CAPACIDADES.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </div>
            <div className="chat-sidebar-card note">
              <h2 className="cs-title"><Icon.info size={14} /> Ten en cuenta</h2>
              <p>
                Solo responde sobre el agro colombiano y la plataforma Alpa. Las respuestas se basan en sus datos y
                pueden contener errores: úsalas como orientación y confírmalas con un asistente técnico antes de
                tomar decisiones importantes.
              </p>
            </div>
          </aside>

          {disponible ? <Conversacion /> : <SinActivar />}
        </div>
      </div>
    </section>
  );
}
