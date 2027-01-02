import { readFileSync } from "node:fs";
import path from "node:path";
import PageSistema from "../components/PageSistema";
import { leerPropiedades } from "@/lib/propiedades";

export const metadata = {
  title: "Sistema de diseño",
  description: "Letra, espacio, color y piezas con los que está hecha la página de Alpa.",
};

/* Se lee al compilar: lo que se ve aquí es siempre lo que usan las demás páginas. */
const GRUPOS = leerPropiedades(readFileSync(path.join(process.cwd(), "app/estilos/propiedades.css"), "utf8"));

export default function Page() {
  return <PageSistema grupos={GRUPOS} />;
}
