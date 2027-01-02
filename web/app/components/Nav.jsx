"use client";
import { useRef, useState } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "motion/react";
import EnlacePagina from "./EnlacePagina";
import { Icon } from "./icons";
import { Pildora } from "./Segmentos";

const LINKS = [
  { href: "/",            label: "Inicio" },
  { href: "/prioridades", label: "Qué revisar primero" },
  { href: "/prediccion",  label: "Predicción" },
  { href: "/precios",     label: "Precios" },
  { href: "/datos",       label: "Explorar datos" },
  { href: "/asistente",   label: "Asistente" },
  { href: "/metodologia", label: "Cómo funciona" },
];

const Marca = (props) => <EnlacePagina href="/" className="brand" aria-label="Alpa, inicio" {...props}><Icon.sprout size={26} /> <strong>Alpa</strong></EnlacePagina>;

/* En el teléfono el menú es un diálogo de Radix: ocupa la pantalla, retiene el foco y se cierra con Escape. */
export default function Nav() {
  const pagina = useSelectedLayoutSegment();      // null en Inicio; una dirección que no existe no es de ninguna, aunque empiece como una que sí
  const [abierto, setAbierto] = useState(false);
  const boton = useRef(null);
  const cerrar = () => setAbierto(false);
  /* El navegador subiría la página para mostrar el botón, que ya se ve: está en la barra fija. */
  const devolverFoco = (e) => { e.preventDefault(); boton.current.focus({ preventScroll: true }); };
  const esta = (href) => href === `/${pagina ?? ""}`;
  const actual = (href) => (esta(href) ? "page" : undefined);

  return (
    <header className="nav">
      <div className="container nav-inner">
        <Marca />
        <motion.nav layoutRoot className="nav-links" aria-label="Principal">
          {LINKS.slice(1).map(({ href, label }) => (
            <EnlacePagina key={href} href={href} className="nav-link" aria-current={actual(href)}>
              {esta(href) && <Pildora grupo="menu" elegida={href} />}
              {label}
            </EnlacePagina>
          ))}
        </motion.nav>

        <Dialog.Root open={abierto} onOpenChange={setAbierto}>
          <Dialog.Trigger ref={boton} className="nav-hamburger" aria-label="Abrir menú"><Icon.menu /></Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Content className="nav-mobile" aria-describedby={undefined} onCloseAutoFocus={devolverFoco}>
              <Dialog.Title className="solo-lector">Menú</Dialog.Title>
              <div className="nav-mobile-cabeza">
                <Marca onClick={cerrar} />
                <Dialog.Close className="nav-hamburger" aria-label="Cerrar menú"><Icon.close /></Dialog.Close>
              </div>
              <nav aria-label="Principal móvil">{LINKS.map(({ href, label }, i) => <EnlacePagina key={href} href={href} className="nav-mobile-link" style={{ "--turno": i }} aria-current={actual(href)} onClick={cerrar}>{label}</EnlacePagina>)}</nav>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </header>
  );
}
