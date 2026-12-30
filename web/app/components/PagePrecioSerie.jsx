"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import PrecioChart from "./charts/PrecioChart";
import { ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { diaCorto, fechaCorta, fechaDe, lecturaPronostico, lecturaPrueba, numero, plural } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie, rangoDelDia } from "./precios";
import { Descarga, Estado, SectionHead, Source } from "./ui";
import useConsulta, { useAnterior } from "./useConsulta";
import { cop } from "@/lib/format";

const PERIODOS = [[30, "1 mes"], [90, "3 meses"], [365, "1 año"], [4000, "Toda la historia"]];
const DE_ENTRADA = 90;
const RECORDAR = { recordar: true };
const CONFIANZA = { alta: "Alta", media: "Media", baja: "Baja" };

function Pronostico({ pronostico, precio }) {
  const { dias = [], error, prueba, modelo_desde: desde } = pronostico ?? {};
  return (
    <div className="card">
      <div className="card-head"><div><h2>¿Qué se espera en los próximos días?</h2></div></div>
      <div className="card-body">
        <p className="body-text">{lecturaPronostico(pronostico, precio)}</p>
        {dias.length > 0 && (
          <>
            <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla del pronóstico">
              <table className="data-table compact tabla-justa">
                <thead><tr><th scope="col">Día</th><th scope="col">Precio esperado</th><th scope="col">Rango</th><th scope="col">Confianza</th></tr></thead>
                <tbody>
                  {dias.map((d) => (
                    <tr key={d.fecha}>
                      <th scope="row">{diaCorto(d.fecha)}</th>
                      <td><span className="num">{cop(d.precio)}</span>{d.sin_cambio && <small>el último precio</small>}</td>
                      <td className="num">{cop(d.low)} a {cop(d.high)}</td>
                      <td>{CONFIANZA[d.confianza]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="mini-title spaced">Qué tanto confiar</h3>
            <ul className="precio-notas">
              <li>
                Con confianza baja, el modelo no acierta más que suponer que el precio no cambia: ahí no hay pronóstico propio y repetimos el último precio.
                {desde > 1 && ` Con este producto pasa en los días más cercanos, y usamos el modelo desde el día ${desde}.`}
              </li>
              {error && <li>Con este producto, el modelo se equivocó en promedio {numero(error.modelo_pct)}&nbsp;% y suponer que no cambia, {numero(error.sin_cambio_pct)}&nbsp;%.</li>}
              {lecturaPrueba(prueba).map((frase) => <li key={frase}>{frase}</li>)}
              <li>Son días de lunes a viernes. Solo se saltan el 1 de enero, el 25 de diciembre y el jueves y viernes santos.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

const A_LA_VISTA = 8;

function OtrosMercados({ ultimo }) {
  const [todos, setTodos] = useState(false);
  const consulta = useConsulta(`/api/precios?producto=${ultimo.producto.id}&orden=precio&limite=200`, undefined, RECORDAR);
  const filas = consulta.datos?.filas ?? [];
  const otros = filas.filter((f) => f.mercado.id !== ultimo.mercado.id);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>En otros mercados</h2>
          <p className="panel-sub">Del más barato al más caro. No incluye el transporte ni las diferencias de calidad.</p>
        </div>
      </div>
      {!consulta.datos && <div className="card-body"><Estado consulta={consulta} cargando="Buscando otros mercados…" fallo="No pudimos cargar los otros mercados." /></div>}
      {consulta.datos && !otros.length && <p className="panel-empty">Ningún otro mercado reportó este producto en los últimos 30 días.</p>}
      {otros.length > 0 && (
        <div className="card-body">
          <ol className="movimientos">
            {(todos ? otros : otros.slice(0, A_LA_VISTA)).map((f) => (
              <li key={f.mercado.id}>
                <span><EnlaceSerie {...f}>{f.mercado.nombre}</EnlaceSerie><small>{f.mercado.departamento} · {fechaCorta(f.fecha)}</small></span>
                <span className="movimiento">
                  <strong className="precio">{cop(f.precio)}</strong>
                  <small>{f.precio === ultimo.precio ? "igual que aquí" : `${cop(Math.abs(f.precio - ultimo.precio))} ${f.precio > ultimo.precio ? "más" : "menos"} que aquí`}</small>
                </span>
              </li>
            ))}
          </ol>
          {otros.length > A_LA_VISTA && (
            <button type="button" className="btn-link ver-otros" aria-expanded={todos} onClick={() => setTodos(!todos)}>
              {todos ? "Ver menos" : `Ver los ${otros.length} mercados`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Volver() {
  return <Link href="/precios" className="link-arrow small volver"><Icon.arrow className="atras" /> Todos los precios</Link>;
}

const EN_LA_CENTRAL = "Precio al que se vende en la central mayorista, no el que recibe quien produce.";

/* `children` dice qué falta en el enlace. */
function SinSerie({ children }) {
  return (
    <>
      <SectionHead principal eyebrow="Precios" title="Precio de un producto">
        {children} En la lista puedes buscar cualquier producto, ver qué precio reportó cada central mayorista en los últimos 30 días y abrir su historia.
      </SectionHead>
      <Link href="/precios" className="btn-primary">Buscar un precio <Icon.arrow className="arrow" /></Link>
    </>
  );
}

function Serie({ producto, mercado, dias }) {
  const ruta = `/api/precios/serie?producto=${producto}&mercado=${mercado}&dias=${dias}`;
  const consulta = useConsulta(ruta, undefined, RECORDAR);
  const datos = useAnterior(consulta);
  if (!datos) {
    return (
      <>
        <Volver />
        <SectionHead principal eyebrow="Precios" title="Precio de un producto">{EN_LA_CENTRAL} Aquí verás el último dato, cómo ha cambiado y qué se espera.</SectionHead>
        <Estado consulta={consulta} cargando="Cargando el precio…" fallo="No pudimos cargar este precio." />
      </>
    );
  }
  if (datos.sin_datos) return <SinSerie>Ese mercado no ha reportado precios de ese producto.</SinSerie>;

  const { ultimo, actualizacion, desde, serie, pronostico } = datos;
  const titulo = `${ultimo.producto.nombre} en ${ultimo.mercado.nombre}`;
  const historia = (Date.parse(ultimo.fecha) - Date.parse(desde)) / 86_400_000;
  const periodos = PERIODOS.filter(([n], i) => i < 2 || historia > PERIODOS[i - 1][0]);
  return (
    <>
      <Volver />
      <SectionHead principal eyebrow={ultimo.producto.grupo} title={titulo}>{EN_LA_CENTRAL}</SectionHead>
      <Boletin actualizacion={actualizacion} />

      <div className="card precio-hoy">
        <div>
          <p className="precio-grande">{cop(ultimo.precio)} <span>por kilo</span></p>
          <p className="body-text">{fechaDe(ultimo.fecha)}{rangoDelDia(ultimo) && ` · ${rangoDelDia(ultimo)} ese día`}</p>
        </div>
        <dl className="precio-cambios">
          <div><dt>Dato anterior</dt><dd><Cambio cambio={ultimo.cambio_dia} conFecha /></dd></div>
          <div><dt>En una semana</dt><dd><Cambio cambio={ultimo.cambio_semana} conFecha /></dd></div>
          <div><dt>En un mes</dt><dd><Cambio cambio={ultimo.cambio_mes} conFecha /></dd></div>
        </dl>
      </div>

      <div className="card">
        <div className="card-head column">
          <h2>Cómo ha cambiado el precio</h2>
          <div className="chip-row" role="group" aria-label="Periodo">
            {periodos.map(([n, nombre]) => (
              <button key={n} type="button" aria-pressed={n === dias} className={`chip ${n === dias ? "active" : ""}`}
                onClick={() => ponerDireccion({ producto, mercado, dias: n === DE_ENTRADA ? "" : n })}>{nombre}</button>
            ))}
          </div>
        </div>
        <div className="card-body" aria-busy={!consulta.datos}>
          <PrecioChart titulo={titulo} serie={serie} pronostico={pronostico?.dias} />
          <div className="precio-pie">
            <p className="panel-foot">{plural(serie.length, "precio reportado", "precios reportados")} en este periodo.</p>
            <Descarga href={`${ruta}&formato=csv`} />
          </div>
        </div>
      </div>

      <div className="panel-grid-2 precio-detalle">
        <Pronostico pronostico={pronostico} precio={ultimo.precio} />
        <OtrosMercados ultimo={ultimo} />
      </div>
      <Source>Sistema de Información de Precios (SIPSA), DANE · pronósticos de Alpa</Source>
    </>
  );
}

/* Un producto en un mercado. El producto, el mercado y el periodo van en la dirección. */
export default function PagePrecioSerie() {
  const direccion = useSearchParams();
  const [producto, mercado] = ["producto", "mercado"].map((k) => direccion.get(k) ?? "");
  const dias = PERIODOS.map(([n]) => n).find((n) => String(n) === direccion.get("dias")) ?? DE_ENTRADA;
  const valido = [producto, mercado].every((v) => /^[1-9]\d{0,8}$/.test(v));
  return (
    <section className="section page-top">
      <div className="container">
        {valido
          ? <Serie key={`${producto}-${mercado}`} producto={producto} mercado={mercado} dias={dias} />
          : <SinSerie>Falta elegir el producto y el mercado.</SinSerie>}
      </div>
    </section>
  );
}
