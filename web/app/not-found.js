import Link from "next/link";
import { SectionHead } from "./components/ui";

export const metadata = { title: "Página no encontrada" };

const SALIDAS = [
  ["/prediccion", "Consultar un pronóstico"],
  ["/precios", "Ver los precios de hoy"],
  ["/datos", "Explorar los datos"],
];

/* Sin este archivo sale la página 404 de Next.js, en inglés y con colores propios en modo oscuro. */
export default function NoEncontrada() {
  return (
    <section className="section page-top">
      <div className="container">
        <SectionHead principal eyebrow="Error 404" title="No encontramos esta página">
          La dirección puede estar mal escrita o la página pudo cambiar de lugar. Revisa el enlace, o sigue desde una de estas páginas.
        </SectionHead>
        <div className="salidas">
          <Link href="/" className="btn-primary">Ir al inicio</Link>
          {SALIDAS.map(([href, texto]) => <Link key={href} href={href} className="btn-outline">{texto}</Link>)}
        </div>
      </div>
    </section>
  );
}
