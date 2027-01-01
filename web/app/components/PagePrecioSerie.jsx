"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PrecioChart from "./charts/PrecioChart";
import { ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { diaCorto, fechaCorta, fechaDe, lecturaPronostico, lecturaPrueba, numero, plural } from "./lecturas";
import { Aviso, Boletin, Cambio, Comparacion, Recorte, rangoDelDia, rutaSerie } from "./precios";
import Termino from "./Termino";
import { Descarga, Estado, Cabeza, Source } from "./ui";
import useConsulta, { useAnterior } from "./useConsulta";
import useTitulo from "./useTitulo";
import { fotoDeProducto } from "@/lib/cultivos";
import { cop } from "@/lib/format";

const PERIODOS = [[30, "1\u00a0mes"], [90, "3\u00a0meses"], [365, "1\u00a0año"], [4000, "Toda la historia"]];
const DE_ENTRADA = 90;
const RECORDAR = { recordar: true };
const SIN_REPORTAR = 7;     // días: hay mercados que reportan una vez por semana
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
                <thead><tr><th scope="col">Día</th><th scope="col">Precio esperado</th><th scope="col"><Termino id="rango">Rango</Termino></th><th scope="col"><Termino id="confianza">Confianza</Termino></th></tr></thead>
                <tbody>
                  {dias.map((d) => (
                    <tr key={d.fecha}>
                      <th scope="row">{diaCorto(d.fecha)}</th>
                      <td><span className="num">{cop(d.precio)}</span>{d.sin_cambio && <small>el último precio</small>}</td>
                      <td><span className="num">{cop(d.low)}</span> a <span className="num">{cop(d.high)}</span></td>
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
              <li>Son días de lunes a viernes. Solo se saltan el 1&nbsp;de&nbsp;enero, el 25&nbsp;de&nbsp;diciembre y el jueves y viernes santos.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function OtrosMercados({ ultimo }) {
  const consulta = useConsulta(`/api/precios?producto=${ultimo.producto.id}&orden=precio&limite=200`, undefined, RECORDAR);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>En otros mercados</h2>
          <p className="panel-sub">Del más barato al más caro. No incluye el transporte ni las diferencias de calidad.</p>
        </div>
      </div>
      {consulta.datos
        ? <Comparacion aqui={{ id: ultimo.mercado.id, precio: ultimo.precio }} cosas="mercados" vacio="Ningún otro mercado reportó este producto en los últimos 30&nbsp;días."
            lugares={consulta.datos.filas.map(({ mercado: m, precio, fecha }) => (
              { id: m.id, nombre: m.nombre, href: rutaSerie(ultimo.producto.id, m.id), detalle: `${m.departamento}\u00a0· ${fechaCorta(fecha)}`, precio }))} />
        : <div className="card-body"><Estado consulta={consulta} cargando="Buscando otros mercados…" fallo="No pudimos cargar los otros mercados." /></div>}
    </div>
  );
}

const VOLVER = ["/precios", "Todos los precios"];
const EN_LA_CENTRAL = "Precio al que se vende en la central mayorista, no el que recibe quien produce.";

/* `children` dice qué falta en el enlace. */
function SinSerie({ children }) {
  return (
    <>
      <Cabeza title="Precio de un producto">
        {children} En la lista puedes buscar cualquier producto, ver qué precio reportó cada central mayorista en los últimos 30&nbsp;días y abrir su historia.
      </Cabeza>
      <Link href="/precios" className="btn-primary">Buscar un precio <Icon.arrow className="arrow" /></Link>
    </>
  );
}

function Serie({ producto, mercado, dias }) {
  const ruta = `/api/precios/serie?producto=${producto}&mercado=${mercado}&dias=${dias}`;
  const consulta = useConsulta(ruta, undefined, RECORDAR);
  const datos = useAnterior(consulta);
  const titulo = datos?.ultimo ? `${datos.ultimo.producto.nombre} en ${datos.ultimo.mercado.nombre}` : "Precio de un producto";
  useTitulo(titulo);
  if (!datos) {
    return (
      <>
        <Cabeza title={titulo} volver={VOLVER}>{EN_LA_CENTRAL} Aquí verás el último dato, cómo ha cambiado y qué se espera.</Cabeza>
        <Estado consulta={consulta} cargando="Cargando el precio…" fallo="No pudimos cargar este precio." />
      </>
    );
  }
  if (datos.sin_datos) return <SinSerie>Ese mercado no ha reportado precios de ese producto.</SinSerie>;

  const { ultimo, actualizacion, dias_sin_reportar: parada, desde, serie, pronostico } = datos;
  const historia = (Date.parse(ultimo.fecha) - Date.parse(desde)) / 86_400_000;
  const periodos = PERIODOS.filter(([n], i) => i < 2 || historia > PERIODOS[i - 1][0]);
  return (
    <>
      <Cabeza objeto={fotoDeProducto(ultimo.producto.nombre)} title={titulo.replace(", D.C.", ",\u00a0D.C.")} volver={VOLVER}>{EN_LA_CENTRAL}</Cabeza>
      <Boletin actualizacion={actualizacion} />
      {parada > SIN_REPORTAR && (
        <Aviso>Este mercado no reporta este producto desde el {fechaDe(ultimo.fecha)}. El último boletín es del {fechaDe(actualizacion.fecha)}.</Aviso>
      )}

      <div className="card precio-hoy">
        <div>
          <p className="precio-grande">{cop(ultimo.precio)} <span>por kilo</span></p>
          <p className="body-text">{fechaDe(ultimo.fecha)}{rangoDelDia(ultimo) && `\u00a0· ${rangoDelDia(ultimo)} ese día`}</p>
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
            <p className="panel-foot">{plural(serie.length, "precio reportado", "precios reportados")} en este periodo. <Recorte meses={datos.recorte_meses} /></p>
            <Descarga href={`${ruta}&formato=csv`} />
          </div>
        </div>
      </div>

      <div className="panel-grid-2 precio-detalle">
        <Pronostico pronostico={pronostico} precio={ultimo.precio} />
        <OtrosMercados ultimo={ultimo} />
      </div>
      <Source>Sistema de Información de Precios <span className="junto">(<Termino id="sipsa">SIPSA</Termino>),</span> DANE&nbsp;· pronósticos de Alpa</Source>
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
    <section className="section page-top maiz">
      <div className="container">
        {valido
          ? <Serie key={`${producto}-${mercado}`} producto={producto} mercado={mercado} dias={dias} />
          : <SinSerie>Falta elegir el producto y el mercado.</SinSerie>}
      </div>
    </section>
  );
}
