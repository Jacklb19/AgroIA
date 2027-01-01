"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Icon } from "./icons";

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
  const pathname = usePathname();
  const [abierto, setAbierto] = useState(false);
  const cerrar = () => setAbierto(false);
  const enlace = ({ href, label }, clase, alPulsar) => {
    const activo = href === "/" ? pathname === "/" : pathname.startsWith(href);
    return <Link key={href} href={href} className={`${clase} ${activo ? "active" : ""}`} aria-current={activo ? "page" : undefined} onClick={alPulsar}>{label}</Link>;
  };

  return (
    <header className="nav">
      <div className="container nav-inner">
        <Marca />
        <nav className="nav-links" aria-label="Principal">{LINKS.slice(1).map((l) => enlace(l, "nav-link"))}</nav>

        <Dialog.Root open={abierto} onOpenChange={setAbierto}>
          <Dialog.Trigger className="nav-hamburger" aria-label="Abrir menú"><Icon.menu /></Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Content className="nav-mobile" aria-describedby={undefined}>
              <Dialog.Title className="solo-lector">Menú</Dialog.Title>
              <div className="nav-mobile-cabeza">
                <Marca onClick={cerrar} />
                <Dialog.Close className="nav-hamburger" aria-label="Cerrar menú"><Icon.close /></Dialog.Close>
              </div>
              <nav aria-label="Principal móvil">{LINKS.map((l) => enlace(l, "nav-mobile-link", cerrar))}</nav>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </header>
  );
}
