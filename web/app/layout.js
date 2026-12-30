import "./globals.css";
import Nav from "./components/Nav";
import Footer from "./components/Footer";

export const metadata = {
  title: {
    default: "Alpa — Predicción agroclimática con datos abiertos",
    template: "%s · Alpa",
  },
  description:
    "Consulta el rendimiento esperado de un cultivo en los municipios de Colombia, su rango y la evidencia detrás, con datos abiertos de la UPRA, el IDEAM, el DANE y la NOAA.",
};

/* data-scroll-behavior: el cambio de página no se anima, aunque Predicción tenga desplazamiento suave. */
export default function RootLayout({ children }) {
  return (
    <html lang="es" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap"
          rel="stylesheet"
        />
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>
        <a href="#main" className="skip-link">Saltar al contenido principal</a>
        <div className="app">
          <Nav />
          <main id="main" className="main" tabIndex={-1}>{children}</main>
          <Footer />
        </div>
      </body>
    </html>
  );
}
