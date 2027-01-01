"use client";
import Link from "next/link";
import { SectionHead } from "./components/ui";

/* Lo que se ve si una página falla mientras se usa. Sin este archivo sale la de Next.js, en inglés. Recarga en vez de volver a
   dibujar: la causa puede ser un dato en memoria o una versión nueva de la página. */
export default function Fallo() {
  return (
    <section className="section page-top">
      <div className="container">
        <SectionHead principal eyebrow="Error" title="Esta página no se pudo mostrar">
          Hubo un error al dibujarla. Vuelve a intentarlo y, si sigue igual, entra desde el inicio.
        </SectionHead>
        <div className="salidas">
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Volver a intentar</button>
          <Link href="/" className="btn-outline">Ir al inicio</Link>
        </div>
      </div>
    </section>
  );
}
