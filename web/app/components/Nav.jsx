"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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

export default function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const boton = useRef(null);

  useEffect(() => { setOpen(false); }, [pathname]);

  /* Escape cierra el menú del teléfono y devuelve el foco al botón que lo abrió. */
  const onKeyDown = (e) => {
    if (e.key !== "Escape" || !open) return;
    setOpen(false);
    boton.current.focus();
  };

  const isActive = (href) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <header className="nav" onKeyDown={onKeyDown}>
      <div className="container nav-inner">
        <Link href="/" className="brand" aria-label="Alpa Inteligencia agroclimática, inicio">
          <span className="brand-mark"><Icon.sprout size={20} /></span>
          <span className="brand-text">
            <strong>Alpa</strong>{" "}
            <span>Inteligencia agroclimática</span>
          </span>
        </Link>

        <nav className="nav-links" aria-label="Principal">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`nav-link ${isActive(l.href) ? "active" : ""}`}
              aria-current={isActive(l.href) ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <Link href="/prediccion" className="nav-cta">
          Probar predicción <Icon.arrow className="arrow" />
        </Link>

        <button
          ref={boton}
          type="button"
          className={`nav-hamburger ${open ? "open" : ""}`}
          onClick={() => setOpen(!open)}
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
        >
          <span /><span /><span />
        </button>
      </div>

      {open && (
        <nav className="nav-mobile" aria-label="Principal móvil">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`nav-mobile-link ${isActive(l.href) ? "active" : ""}`}
              aria-current={isActive(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          <Link href="/prediccion" className="nav-mobile-cta">Probar predicción</Link>
        </nav>
      )}
    </header>
  );
}
