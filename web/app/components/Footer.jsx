import Link from "next/link";
import { REPO_URL, DOCS_URL } from "./contenido";

const PAGINAS = [
  ["/prioridades", "Qué revisar primero"], ["/prediccion", "Predicción"], ["/precios", "Precios"],
  ["/datos", "Explorar datos"], ["/asistente", "Asistente"], ["/metodologia", "Cómo funciona"],
];
const FUERA = [
  [REPO_URL, "Código en GitHub"], [DOCS_URL, "Documentación"], ["/api/openapi", "API pública"],
  ["https://www.datos.gov.co", "datos.gov.co"], ["https://www.upra.gov.co", "UPRA"], ["https://www.dane.gov.co", "DANE"],
  ["https://www.ideam.gov.co", "IDEAM"], ["https://www.cpc.ncep.noaa.gov/", "NOAA"],
];
const FOTOS = "https://commons.wikimedia.org/wiki/Category:International_Center_for_Tropical_Agriculture";

/* El pie es el reverso de una postal: el mensaje a un lado, las direcciones al otro y una estampilla. */
export default function Footer() {
  return (
    <footer className="pie">
      <div className="pie-papel">
        <div>
          <div className="pie-saludo">Hecho con datos abiertos</div>
          <p>Alpa pronostica el rendimiento de los cultivos en los municipios de Colombia. La hizo el equipo SUMAK, de la Universidad Cooperativa de Colombia.</p>
        </div>
        <div className="pie-enlaces">
          <nav aria-label="Páginas de Alpa">{PAGINAS.map(([href, nombre]) => <Link key={href} href={href}>{nombre}</Link>)}</nav>
          <nav aria-label="Proyecto y fuentes">{FUERA.map(([href, nombre]) => <a key={href} href={href} target="_blank" rel="noopener noreferrer">{nombre}</a>)}</nav>
          <img className="pie-estampilla" src="/fotos/espigas.webp" alt="" width="104" height="139" loading="lazy" />
        </div>
        <p className="pie-imprenta">
          © 2026 Alpa. Fotografías de Neil Palmer para el CIAT, tomadas en Colombia y recortadas (<a href={FOTOS} target="_blank" rel="noopener noreferrer">Wikimedia Commons</a>, <a href="https://creativecommons.org/licenses/by-sa/2.0/deed.es" target="_blank" rel="noopener noreferrer">CC BY-SA 2.0</a>). Relieve: SRTM, NASA.
        </p>
      </div>
    </footer>
  );
}
