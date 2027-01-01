"use client";
import { useState } from "react";
import { Icon } from "./icons";
import { Panel, Pestanas, Tabs } from "./Tabs";
import Termino from "./Termino";
import { Cabeza, Filtro, RiskBadge, SectionHead } from "./ui";

/* Cómo se muestra cada grupo de propiedades.css. Los que no están aquí salen en una tabla. */
const MUESTRAS = {
  "Letra: tamaño": ({ nombre }) => <span className="muestra-letra" style={{ fontSize: `var(${nombre})` }}>Maíz</span>,
  "Espacio": ({ nombre }) => <i className="muestra-espacio" style={{ width: `min(100%, var(${nombre}))` }} />,
  "Tamaño de los controles": ({ nombre }) => <i className="muestra-control" style={{ height: `var(${nombre})` }} />,
  "Redondeo": ({ nombre }) => <i className="muestra-redondeo" style={{ borderRadius: `var(${nombre})` }} />,
  "Sombra": ({ nombre }) => <i className="muestra-sombra" style={{ boxShadow: `var(${nombre})` }} />,
};
const BLOQUES = [
  ["Letra", "Archivo, dibujada por Omnibus-Type en Buenos Aires. Es una sola familia: se ensancha en los títulos y se estrecha en las tablas.", /^Letra/],
  ["Espacio y forma", "Toda separación sale de la misma escala. Lo que va junto se acerca y lo que cambia de tema se aleja.", /^(Espacio|Tamaño|Redondeo|Sombra)/],
  ["Color", "El verde manda. El amarillo del maíz se reserva para la acción principal, y los demás colores solo avisan de un estado.", /^Color/],
  ["Movimiento y capas", "Lo que se mueve responde a quien usa la página. Con el movimiento reducido del sistema, todo aparece quieto.", /^(Movimiento|Capas)/],
];
const BIBLIOTECAS = [
  ["Radix Primitives", "https://www.radix-ui.com/primitives", "MIT", "Pestañas y menú del teléfono: teclado, foco y lectores de pantalla."],
  ["Radix Colors", "https://www.radix-ui.com/colors", "MIT", "Grises, fondos de los estados y líneas."],
  ["Lucide", "https://lucide.dev", "ISC", "Todos los íconos, con el mismo trazo."],
  ["Archivo", "https://github.com/Omnibus-Type/Archivo", "OFL 1.1", "La letra, servida desde la propia página."],
];
const PESTANAS = [{ id: "una", label: "Sequía", icon: Icon.drop }, { id: "otra", label: "Pronóstico", icon: Icon.trend }];
const CULTIVOS = [["maiz", "Maíz"], ["arroz", "Arroz"], ["cafe", "Café"]];

function Grupo({ nombre, propiedades }) {
  const Muestra = MUESTRAS[nombre];
  return (
    <div>
      <h3 className="sub-title">{nombre}</h3>
      {nombre.startsWith("Color") ? (
        <ul className="muestrario">
          {propiedades.map((p) => (
            <li key={p.nombre}>
              <i style={{ background: `var(${p.nombre})` }} />
              <div><code>{p.nombre}</code><small>{p.valor}</small><p>{p.uso}</p></div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card table-scroll" role="region" aria-label={nombre} tabIndex={0}>
          <table className="data-table propiedades">
            <thead><tr><th scope="col">Propiedad</th><th scope="col">Valor</th>{Muestra && <th scope="col">Muestra</th>}<th scope="col">Para qué se usa</th></tr></thead>
            <tbody>
              {propiedades.map((p) => (
                <tr key={p.nombre}>
                  <th scope="row"><code>{p.nombre}</code></th><td className="valor">{p.valor}</td>
                  {Muestra && <td><Muestra {...p} /></td>}
                  <td>{p.uso}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Piezas() {
  const [pestana, setPestana] = useState("una");
  const [cultivo, setCultivo] = useState("maiz");
  return (
    <div className="piezas">
      <div className="card"><h3>Botones</h3>
        <div className="salidas"><button type="button" className="boton">Acción principal</button><button type="button" className="btn-outline">Acción secundaria</button><button type="button" className="btn-link">Enlace <Icon.arrow className="arrow" /></button></div>
      </div>
      <div className="card"><h3>Pestañas</h3>
        <Pestanas activa={pestana} onCambio={setPestana}>
          <Tabs etiqueta="Ejemplo de pestañas" opciones={PESTANAS} />
          <Panel id="una">Se recorren con las flechas del teclado.</Panel>
          <Panel id="otra">Solo se arma el panel que se ve.</Panel>
        </Pestanas>
      </div>
      <div className="card"><h3>Campos</h3>
        <Filtro id="sistema-cultivo" etiqueta="Cultivo" todos="Todos los cultivos" valor={cultivo} opciones={CULTIVOS} onCambio={setCultivo} />
      </div>
      <div className="card"><h3>Estados</h3>
        <div className="salidas">
          <RiskBadge nivel="bajo" label="Variabilidad baja" /><RiskBadge nivel="medio" label="Variabilidad media" /><RiskBadge nivel="alto" label="Variabilidad alta" />
        </div>
        <p>El color nunca va solo: siempre lo acompaña el texto.</p>
      </div>
      <div className="card"><h3>Avisos</h3>
        <p className="notice-bar"><Icon.alert /> Algo que conviene revisar.</p>
        <p className="notice-bar info"><Icon.info /> Algo que ayuda a entender el dato.</p>
      </div>
      <div className="card"><h3>Palabras que se explican</h3>
        <p>Al tocar <Termino id="spi" /> o <Termino id="oni" /> sale su significado, sin salir de la página.</p>
      </div>
      <div className="card ancho"><h3>Íconos</h3>
        <ul className="iconos">{Object.entries(Icon).map(([nombre, I]) => <li key={nombre}><I size={22} /><code>{nombre}</code></li>)}</ul>
      </div>
    </div>
  );
}

export default function PageSistema({ grupos }) {
  return (
    <>
      <section className="section page-top">
        <div className="container">
          <Cabeza title="Sistema de diseño">
            Cada medida y cada color de la página tienen un nombre y un uso. Aquí se ven todos, leídos del mismo archivo que usan las demás páginas.
          </Cabeza>
          <SectionHead title="Piezas">Son las mismas que están en el resto de la página, no dibujos.</SectionHead>
          <Piezas />
        </div>
      </section>
      {BLOQUES.map(([titulo, texto, suyos], i) => (
        <section key={titulo} className={`section ${i % 2 ? "" : "section-gray"}`}>
          <div className="container">
            <SectionHead title={titulo}>{texto}</SectionHead>
            <div className="model-bloques">{grupos.filter((g) => suyos.test(g.nombre)).map((g) => <Grupo key={g.nombre} {...g} />)}</div>
          </div>
        </section>
      ))}
      <section className="section section-gray">
        <div className="container">
          <SectionHead title="Bibliotecas">Todas son de código abierto.</SectionHead>
          <div className="razones">
            {BIBLIOTECAS.map(([nombre, url, licencia, uso]) => (
              <div key={nombre} className="razon">
                <h3><a className="enlace-serie" href={url} target="_blank" rel="noopener noreferrer">{nombre}</a></h3>
                <p>{uso} Licencia {licencia}.</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
