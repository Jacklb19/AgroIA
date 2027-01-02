"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Select } from "@base-ui/react/select";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "./icons";
import { buscarEn } from "@/lib/buscar";

const CON_BUSCADOR = 9;       // desde cuántas opciones se puede escribir para encontrar una
const LIBRE = { top: 84, right: 12, bottom: 12, left: 12 };       // lo que la lista deja a cada lado de la pantalla; arriba está el menú
const ENCIMA = { ...LIBRE, top: 8, bottom: 8 };       // y lo que deja cuando va encima de su botón
const FIJA = { side: "none", align: "shift" };       // el lado lo decide `lugarPara`: si cambiara al escribir, la lista daría un salto
const RESORTE = { type: "spring", stiffness: 560, damping: 42, mass: 0.7 };
const ABIERTA = { opacity: 1, y: 0, scale: 1 };

/* Dónde empieza lo que se ve, en las medidas de `getBoundingClientRect`. Con el teclado abierto puede no ser el borde de la ventana; las de
   Safari ya lo descuentan. */
const comienzo = () => (CSS.supports("-webkit-backdrop-filter", "none") ? 0 : window.visualViewport.offsetTop);

/* Hacia abajo si cabe un buen pedazo de la lista; si no, hacia donde haya más sitio. Con el dedo, escribir abre el teclado, que tapa la
   mitad de abajo. Si en ningún lado caben tres opciones o el botón ya no se ve, como en un teléfono acostado o con el teclado abierto, va
   encima del botón y usa todo el alto que se ve. Abierta, se queda donde estaba mientras quepan. */
function lugarPara(boton, opciones, buscador, antes) {
  const { top, bottom } = boton.getBoundingClientRect(), desde = comienzo(), hasta = desde + window.visualViewport.height, entera = opciones * 46 + 30;
  const sitio = { bottom: bottom > desde ? hasta - bottom : 0, top: top < hasta ? top - desde - LIBRE.top : 0 }, minimo = Math.min(entera, buscador ? 224 : 168);
  if (sitio[antes] >= minimo) return antes;
  if (Math.max(sitio.bottom, sitio.top) < minimo) return "encima";
  const hace = buscador && matchMedia("(pointer: coarse)").matches ? 540 : Math.min(260, entera);
  return sitio.bottom >= hace || sitio.bottom >= sitio.top ? "bottom" : "top";
}

/* Al escribir, la lista vuelve a empezar: lo que mejor responde, que es lo que se elige con Enter, queda a la vista. */
function useDesdeArriba(texto) {
  const lista = useRef(null);
  useLayoutEffect(() => { lista.current?.scrollTo(0, 0); }, [texto]);
  return lista;
}

/* La lista de un filtro. Un valor que no está entre las opciones se ve como «todos». */
export const Filtro = (props) => <div className="field"><Selector {...props} /></div>;

/* Un campo para escribir, con sugerencias debajo que se filtran con o sin tildes. Se recorren con las flechas y no hay que elegir una: lo
   escrito también vale. `onTexto(valor, elegida)` dice si se eligió de la lista y `fotoDe` da la foto de cada opción. */
export function Sugerencias({ id, etiqueta, ejemplo, opciones, texto, onTexto, fotoDe }) {
  const [resaltada, setResaltada] = useState();
  const grupo = useId(), cuadro = useDesdeArriba(texto), quedan = buscarEn(opciones, texto), unaIgual = quedan.length === 1 && quedan[0] === texto;
  return (
    <Autocomplete.Root items={opciones} filteredItems={unaIgual ? [] : quedan} value={texto} onValueChange={(v, { reason }) => onTexto(v, reason === "item-press")} onItemHighlighted={setResaltada}>
      <div className="field">
        <label htmlFor={id}>{etiqueta}</label>
        <Autocomplete.Input id={id} type="search" maxLength={100} placeholder={ejemplo} />
      </div>
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="selector-lugar" sideOffset={8} collisionPadding={LIBRE}>
          <Autocomplete.Popup className="selector-lista sugerencias">
            <Autocomplete.List ref={cuadro} className="selector-opciones">
              {(nombre, i) => (
                <Autocomplete.Item key={nombre} value={nombre} className="selector-opcion" style={{ "--turno": Math.min(i, 9) }}>
                  {resaltada === nombre && <motion.span layoutId={grupo} className="selector-resalte" transition={RESORTE} />}
                  <img src={fotoDe(nombre)} alt="" width="32" height="32" loading="lazy" /> <span className="selector-nombre">{nombre}</span>
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}

/* La lista desplegable de toda la página, sobre Select de Base UI: se recorre con las flechas, se cierra con Escape y, si es larga,
   se filtra al escribir, con o sin tildes: primero lo que se llama así. `opciones` es [[valor, nombre, { detalle, foto, grupo }]];
   `todos`, el nombre de la opción vacía, y `nota`, lo que conviene saber de la lista, al pie de ella. Con `consulta` la búsqueda la
   hace quien la usa: { texto, onTexto, pista, vacio }. `onAsomar(valor)` avisa qué opción está resaltada. */
export default function Selector({ id, etiqueta, todos, guia = todos, valor, opciones, onCambio, onAsomar, consulta, nota, clase = "", oculta, ...resto }) {
  const [abierta, setAbierta] = useState(false);
  const [montada, setMontada] = useState(false);
  const [resaltada, setResaltada] = useState();
  const [lugar, setLugar] = useState("bottom");
  const [propio, setPropio] = useState("");
  const { texto, onTexto, pista = "Escribe para buscar", vacio = "No hay ninguna con ese nombre." } = consulta ?? { texto: propio, onTexto: setPropio };
  const grupo = useId(), boton = useRef(null), ultima = useRef(null), cuadro = useDesdeArriba(texto);
  const alMontar = useCallback((nodo) => { if (nodo) setMontada(true); }, []);

  const lista = [...(todos ? [["", todos]] : []), ...opciones].map(([v, nombre, mas]) => ({ value: String(v), label: String(nombre), ...mas }));
  /* Mientras se busca, la opción elegida puede no estar entre las que quedan: el botón sigue diciendo su nombre. */
  const actual = String(valor ?? ""), visible = lista.find((o) => o.value === actual);
  if (visible) ultima.current = visible;
  const elegida = visible ?? (texto && ultima.current?.value === actual ? ultima.current : null);
  const buscador = Boolean(consulta) || lista.length >= CON_BUSCADOR;
  const cambiar = (v) => { if (v !== actual) onCambio(v); };       // tocar la opción que ya estaba elegida no cambia nada
  const abrir = (si) => { if (si) setLugar(lugarPara(boton.current, lista.length, buscador)); setAbierta(si); };
  /* Al girar la pantalla el botón cambia de sitio o deja de verse, y la lista se cierra. Si solo cambia el alto es el teclado, que sale al
     buscar, o la barra del navegador: se mira si todavía cabe donde está. */
  useEffect(() => {
    if (!abierta) return;
    const ancho = window.innerWidth, alGirar = () => { if (window.innerWidth !== ancho) setAbierta(false); };
    const alCambiarAlto = () => setLugar((antes) => lugarPara(boton.current, lista.length, buscador, antes));
    window.addEventListener("resize", alGirar);
    window.visualViewport.addEventListener("resize", alCambiarAlto);
    return () => {
      window.removeEventListener("resize", alGirar);
      window.visualViewport.removeEventListener("resize", alCambiarAlto);
    };
  }, [abierta]);
  const encima = lugar === "encima", lado = lugar === "top" ? "top" : "bottom";
  const [borde] = useState(() => ({ getBoundingClientRect: () => { const { x, width } = boton.current.getBoundingClientRect(); return new DOMRect(x, comienzo(), width, 0); } }));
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
    <Select.Root items={lista} value={elegida?.value ?? (todos ? "" : null)} onValueChange={(v) => cambiar(v ?? "")} open={abierta} onOpenChange={abrir} onItemHighlighted={(v) => { setResaltada(v); if (v) onAsomar?.(v); }} modal={false} {...resto}>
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
            <Select.Positioner ref={alMontar} className="selector-lugar" alignItemWithTrigger={false} anchor={encima ? borde : undefined} side={lado} sideOffset={8} collisionAvoidance={FIJA} collisionPadding={encima ? ENCIMA : LIBRE}>
              <Select.Popup className={`selector-lista ${clase}`} render={caja}>
                {buscador && (
                  <div className="selector-buscar">
                    <Icon.search size={18} />
                    <Select.Input aria-label={`Buscar: ${etiqueta.toLowerCase()}`} aria-describedby={nota && `${id}-nota`} placeholder={pista} />
                  </div>
                )}
                {buscador && <Select.Empty className="selector-vacio">{vacio}</Select.Empty>}
                <Select.List ref={cuadro} className="selector-opciones">
                  {grupos.map(([nombre, suyas]) => (nombre
                    ? <Select.Group key={nombre}><Select.GroupLabel className="selector-grupo">{nombre}</Select.GroupLabel>{suyas.map(pintar)}</Select.Group>
                    : suyas.map(pintar)))}
                </Select.List>
                {nota && <p id={`${id}-nota`} className="selector-nota">{nota}</p>}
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
