"use client";
import { useState } from "react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "motion/react";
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

const Marca = (props) => <Link href="/" className="brand" aria-label="Alpa, inicio" {...props}><Icon.sprout size={26} /> <strong>Alpa</strong></Link>;

/* En el teléfono el menú es un diálogo de Radix: ocupa la pantalla, retiene el foco y se cierra con Escape. */
export default function Nav() {
  const pagina = useSelectedLayoutSegment();      // null en Inicio; una dirección que no existe no es de ninguna, aunque empiece como una que sí
  const [abierto, setAbierto] = useState(false);
  const cerrar = () => setAbierto(false);
  const esta = (href) => href === `/${pagina ?? ""}`;
  const actual = (href) => (esta(href) ? "page" : undefined);

  return (
    <header className="nav">
      <div className="container nav-inner">
        <Marca />
        <motion.nav layoutRoot className="nav-links" aria-label="Principal">
          {LINKS.slice(1).map(({ href, label }) => (
            <Link key={href} href={href} className="nav-link" aria-current={actual(href)}>
              {esta(href) && <Pildora grupo="menu" elegida={href} />}
              {label}
            </Link>
          ))}
        </motion.nav>

        <Dialog.Root open={abierto} onOpenChange={setAbierto}>
          <Dialog.Trigger className="nav-hamburger" aria-label="Abrir menú"><Icon.menu /></Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Content className="nav-mobile" aria-describedby={undefined}>
              <Dialog.Title className="solo-lector">Menú</Dialog.Title>
              <div className="nav-mobile-cabeza">
                <Marca onClick={cerrar} />
                <Dialog.Close className="nav-hamburger" aria-label="Cerrar menú"><Icon.close /></Dialog.Close>
              </div>
              <nav aria-label="Principal móvil">{LINKS.map(({ href, label }, i) => <Link key={href} href={href} className="nav-mobile-link" style={{ "--turno": i }} aria-current={actual(href)} onClick={cerrar}>{label}</Link>)}</nav>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </header>
  );
}
