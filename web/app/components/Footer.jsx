import Link from "next/link";
import { REPO_URL, DOCS_URL } from "./contenido";
import EnlacePagina from "./EnlacePagina";

const PAGINAS = [
  ["/prioridades", "Qué revisar primero"], ["/prediccion", "Predicción"], ["/precios", "Precios"],
  ["/datos", "Explorar datos"], ["/asistente", "Asistente"], ["/metodologia", "Cómo funciona"], ["/sistema", "Sistema de diseño"],
];
const FUERA = [
  [REPO_URL, "Código en GitHub"], [DOCS_URL, "Documentación"], ["/api/openapi", "API pública"],
  ["https://www.datos.gov.co", "datos.gov.co"], ["https://www.upra.gov.co", "UPRA"], ["https://www.dane.gov.co", "DANE"],
  ["https://www.ideam.gov.co", "IDEAM"], ["https://www.cpc.ncep.noaa.gov/", "NOAA"],
];

export default function Footer() {
  return (
    <footer className="pie">
      <div className="container pie-marco">
        <div>
          <div className="pie-saludo">Hecho con datos abiertos</div>
          <p>Alpa pronostica el rendimiento de los cultivos en los municipios de Colombia. La hizo el equipo SUMAK, de la Universidad Cooperativa de Colombia.</p>
        </div>
        <nav aria-label="Páginas de Alpa">{PAGINAS.map(([href, nombre]) => <EnlacePagina key={href} href={href}>{nombre}</EnlacePagina>)}</nav>
        <nav aria-label="Proyecto y fuentes">{FUERA.map(([href, nombre]) => <a key={href} href={href} target="_blank" rel="noopener noreferrer">{nombre}</a>)}</nav>
        <p className="pie-imprenta">
          © Alpa. Fotografías de Neil Palmer para el CIAT, recortadas (<a href="https://creativecommons.org/licenses/by-sa/2.0/deed.es" target="_blank" rel="noopener noreferrer">CC BY-SA 2.0</a>). Relieve: SRTM, NASA. Letras: Archivo y Manuale, de Omnibus-Type.
          {" "}<Link href="/metodologia#relieve">Créditos de cada foto y del relieve</Link>
        </p>
      </div>
    </footer>
  );
}
