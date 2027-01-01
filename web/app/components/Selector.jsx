"use client";
import { useCallback, useId, useRef, useState } from "react";
import { Select } from "@base-ui/react/select";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "./icons";
import { buscarEn } from "@/lib/buscar";

const CON_BUSCADOR = 9;       // desde cuántas opciones se puede escribir para encontrar una
const LIBRE = { top: 84, right: 12, bottom: 12, left: 12 };       // lo que la lista deja a cada lado de la pantalla; arriba está el menú
const FIJA = { side: "none", align: "shift" };       // el lado lo decide `ladoPara` al abrir: si cambiara al escribir, la lista daría un salto
const RESORTE = { type: "spring", stiffness: 560, damping: 42, mass: 0.7 };
const ABIERTA = { opacity: 1, y: 0, scale: 1 };

/* Hacia abajo si cabe un buen pedazo de la lista; si no, hacia donde haya más sitio. Con el dedo, escribir abre el teclado, que tapa la
   mitad de abajo. */
function ladoPara(boton, opciones, buscador) {
  const { top, bottom } = boton.getBoundingClientRect(), abajo = window.innerHeight - bottom, arriba = top - LIBRE.top;
  const hace = buscador && matchMedia("(pointer: coarse)").matches ? 540 : Math.min(260, opciones * 46 + 30);
  return abajo >= hace || abajo >= arriba ? "bottom" : "top";
}

/* La lista desplegable de toda la página, sobre Select de Base UI: se recorre con las flechas, se cierra con Escape y, si es larga,
   se filtra al escribir, con o sin tildes: primero lo que se llama así. `opciones` es [[valor, nombre, { detalle, foto, grupo }]] y
   `todos`, el nombre de la opción vacía. Con `consulta` la búsqueda la hace quien la usa: { texto, onTexto, vacio }. `onAsomar(valor)`
   avisa qué opción está resaltada. */
export default function Selector({ id, etiqueta, todos, guia = todos, valor, opciones, onCambio, onAsomar, consulta, clase = "", oculta, ...resto }) {
  const [abierta, setAbierta] = useState(false);
  const [montada, setMontada] = useState(false);
  const [resaltada, setResaltada] = useState();
  const [lado, setLado] = useState("bottom");
  const [propio, setPropio] = useState("");
  const { texto, onTexto, vacio = "No hay ninguna con ese nombre." } = consulta ?? { texto: propio, onTexto: setPropio };
  const grupo = useId(), boton = useRef(null), ultima = useRef(null);
  const alMontar = useCallback((nodo) => { if (nodo) setMontada(true); }, []);

  const lista = [...(todos ? [["", todos]] : []), ...opciones].map(([v, nombre, mas]) => ({ value: String(v), label: String(nombre), ...mas }));
  /* Mientras se busca, la opción elegida puede no estar entre las que quedan: el botón sigue diciendo su nombre. */
  const actual = String(valor ?? ""), visible = lista.find((o) => o.value === actual);
  if (visible) ultima.current = visible;
  const elegida = visible ?? (texto && ultima.current?.value === actual ? ultima.current : null);
  const buscador = Boolean(consulta) || lista.length >= CON_BUSCADOR;
  const abrir = (si) => { if (si) setLado(ladoPara(boton.current, lista.length, buscador)); setAbierta(si); };
  const escondida = { opacity: 0, y: lado === "top" ? 10 : -10, scale: 0.97 };
  /* Base UI deja la lista en la página después de abrirla por primera vez: desde ahí solo se muestra y se esconde. */
  const caja = montada
    ? <motion.div initial={false} animate={abierta ? ABIERTA : escondida} transition={abierta ? RESORTE : { duration: 0.14 }} />
    : <motion.div initial={escondida} animate={ABIERTA} exit={escondida} transition={RESORTE} />;

  const pintar = (o, i) => (
    <Select.Item key={o.value} value={o.value} label={o.label} className="selector-opcion" style={{ "--turno": Math.min(i, 9) }}>
      {resaltada === o.value && <motion.span layoutId={grupo} className="selector-resalte" transition={RESORTE} />}
      {"foto" in o && (o.foto ? <img src={o.foto} alt="" width="32" height="32" loading="lazy" /> : <Icon.sprout size={32} className="sin-foto" />)}
      <span className="selector-nombre"><Select.ItemText>{o.label}</Select.ItemText>{o.detalle && <small>{o.detalle}</small>}</span>
      <Select.ItemIndicator className="selector-marca"><Icon.check /></Select.ItemIndicator>
    </Select.Item>
  );
  const quedan = consulta ? lista : buscarEn(lista, texto, (o) => o.label);
  const grupos = [...new Set(quedan.map((o) => o.grupo ?? ""))].map((g) => [g, quedan.filter((o) => (o.grupo ?? "") === g)]);

  const cuerpo = (
    <Select.Root items={lista} value={elegida?.value ?? (todos ? "" : null)} onValueChange={(v) => onCambio(v ?? "")} open={abierta} onOpenChange={abrir} onItemHighlighted={(v) => { setResaltada(v); if (v) onAsomar?.(v); }} modal={false} {...resto}>
      <div className={`selector ${clase}`}>
        <Select.Label className={oculta ? "solo-lector" : "selector-etiqueta"}>{etiqueta}</Select.Label>
        <Select.Trigger ref={boton} id={id} className="selector-boton">
          <Select.Value className="selector-valor">{elegida?.label ?? guia}</Select.Value>
          <Select.Icon className="selector-flecha"><Icon.chevron /></Select.Icon>
        </Select.Trigger>
      </div>
      <AnimatePresence>
        {(abierta || montada) && (
          <Select.Portal>
            <Select.Positioner ref={alMontar} className="selector-lugar" alignItemWithTrigger={false} side={lado} sideOffset={8} collisionAvoidance={FIJA} collisionPadding={LIBRE}>
              <Select.Popup className={`selector-lista ${clase}`} render={caja}>
                {buscador && (
                  <div className="selector-buscar">
                    <Icon.search size={18} />
                    <Select.Input aria-label={`Buscar: ${etiqueta.toLowerCase()}`} placeholder="Escribe para buscar" />
                  </div>
                )}
                {buscador && <Select.Empty className="selector-vacio">{vacio}</Select.Empty>}
                <Select.List className="selector-opciones">
                  {grupos.map(([nombre, suyas]) => (nombre
                    ? <Select.Group key={nombre}><Select.GroupLabel className="selector-grupo">{nombre}</Select.GroupLabel>{suyas.map(pintar)}</Select.Group>
                    : suyas.map(pintar)))}
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        )}
      </AnimatePresence>
    </Select.Root>
  );
  if (!buscador) return cuerpo;
  return <Select.FilterProvider autoHighlight filter={null} value={texto} onValueChange={onTexto}>{cuerpo}</Select.FilterProvider>;
}
