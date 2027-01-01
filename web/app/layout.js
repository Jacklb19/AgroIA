import localFont from "next/font/local";
import "./estilos/propiedades.css";
import "./estilos/base.css";
import "./estilos/componentes.css";
import "./estilos/paginas.css";
import "./estilos/inicio.css";
import Nav from "./components/Nav";
import Footer from "./components/Footer";

/* Archivo y Manuale, las dos de Omnibus-Type (licencia OFL), servidas desde la propia página. */
const archivo = localFont({
  src: "../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2",
  weight: "100 900", declarations: [{ prop: "font-stretch", value: "62% 125%" }], variable: "--letra-archivo", display: "swap",
});
const manuale = localFont({
  src: "../node_modules/@fontsource-variable/manuale/files/manuale-latin-wght-normal.woff2", weight: "300 800", variable: "--letra-manuale", display: "swap",
});

export const metadata = {
  title: {
    default: "Alpa — Predicción agroclimática con datos abiertos",
    template: "%s · Alpa",
  },
  description:
    "Consulta el rendimiento esperado de un cultivo en los municipios de Colombia, su rango y la evidencia detrás, con datos abiertos de la UPRA, el IDEAM, el DANE y la NOAA.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="es" className={`${archivo.variable} ${manuale.variable}`}>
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
