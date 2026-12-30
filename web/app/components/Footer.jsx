import Link from "next/link";
import { REPO_URL, DOCS_URL } from "./contenido";

const FUENTES = [
  { label: "datos.gov.co", href: "https://www.datos.gov.co" },
  { label: "DANE",         href: "https://www.dane.gov.co" },
  { label: "IDEAM",        href: "https://www.ideam.gov.co" },
  { label: "UPRA",         href: "https://www.upra.gov.co" },
  { label: "NOAA · ENSO",  href: "https://www.cpc.ncep.noaa.gov/" },
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <div className="footer-brand">Alpa</div>
            <p className="footer-tagline">
              Pronóstico del rendimiento de los cultivos en los municipios de Colombia, hecho solo con datos abiertos.
            </p>
          </div>
          <div className="footer-col">
            <h2>Plataforma</h2>
            <Link href="/prioridades">Qué revisar primero</Link>
            <Link href="/prediccion">Predicción</Link>
            <Link href="/precios">Precios</Link>
            <Link href="/datos">Explorar datos</Link>
            <Link href="/asistente">Asistente</Link>
            <Link href="/metodologia">Cómo funciona</Link>
          </div>
          <div className="footer-col">
            <h2>Proyecto</h2>
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">Código en GitHub</a>
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">Documentación</a>
            <a href="/api/openapi" target="_blank" rel="noopener noreferrer">API pública</a>
          </div>
          <div className="footer-col">
            <h2>Fuentes de datos</h2>
            {FUENTES.map((f) => (
              <a key={f.label} href={f.href} target="_blank" rel="noopener noreferrer">{f.label}</a>
            ))}
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 Alpa · Equipo SUMAK · Universidad Cooperativa de Colombia</span>
          <span>Hecho con datos abiertos</span>
        </div>
      </div>
    </footer>
  );
}
