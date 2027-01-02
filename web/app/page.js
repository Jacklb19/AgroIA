import { existsSync } from "node:fs";
import { join } from "node:path";
import { VIDEO } from "./components/contenido";
import PageInicio from "./components/PageInicio";

/* Se mira al construir la web: sin el archivo del video, la sección no aparece; sin portada o sin subtítulos, se omiten. */
const publicado = (ruta) => (existsSync(join(/* turbopackIgnore: true */ process.cwd(), "public", ruta)) ? ruta : undefined);

export default function Page() {
  const src = publicado(VIDEO.src);
  return <PageInicio video={src && { src, portada: publicado(VIDEO.portada), subtitulos: publicado(VIDEO.subtitulos), dura: VIDEO.dura }} />;
}
