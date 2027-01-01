"use client";
import { useSearchParams } from "next/navigation";
import { ponerDireccion } from "./direccion";
import { fechaDe, numero, plural } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie, FotoProducto, useRecortada } from "./precios";
import Selector from "./Selector";
import Termino from "./Termino";
import { AvisoEnlace, Estado, Source, TablaDatos } from "./ui";
import useConsulta, { useAnterior } from "./useConsulta";
import { cop, signed } from "@/lib/format";

const PERIODOS = [["dia", "Frente al dato anterior"], ["semana", "En una semana"]];

/* Los que más subieron o bajaron, con el precio de antes y el de ahora. */
export function Movimientos({ titulo, vacio, cambios, visibles = 8 }) {
  return (
    <div>
      <h3 className="mini-title">{titulo}</h3>
      {!cambios.length && <p className="body-text">{vacio}</p>}
      <ol className="movimientos">
        {cambios.slice(0, visibles).map((c) => (
          <li key={`${c.producto.nombre}-${c.mercado.nombre}`}>
            <FotoProducto producto={c.producto} />
            <span><EnlaceSerie {...c} /><small>{c.mercado.nombre}</small></span>
            <span className="movimiento"><Cambio cambio={c} /><small>de {cop(c.anterior)} a {cop(c.precio)}</small></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Diferencias({ filas }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>¿Dónde está más barato y dónde más caro?</h2>
          <p className="panel-sub">El mismo producto, el mismo día, en distintas centrales. No incluye el transporte ni las diferencias de calidad.</p>
        </div>
      </div>
      <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla de mercados">
        <table role="table" className="data-table compact fichas">
          <caption className="solo-lector">Mercado más barato y más caro de cada producto</caption>
          <thead role="rowgroup">
            <tr role="row">{["Producto", "Más barato", "Más caro", "Diferencia por kilo"].map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}</tr>
          </thead>
          <tbody role="rowgroup">
            {filas.map(({ producto, mercados, barato, caro }) => (
              <tr key={producto.nombre} role="row">
                <th role="rowheader" scope="row"><FotoProducto producto={producto} />{producto.nombre}<small>en {plural(mercados, "mercado", "mercados")}</small></th>
                <td role="cell" data-th="Más barato"><strong className="precio">{cop(barato.precio)}</strong><small><EnlaceSerie producto={producto} mercado={barato.mercado}>{barato.mercado.nombre}</EnlaceSerie></small></td>
                <td role="cell" data-th="Más caro"><strong className="precio">{cop(caro.precio)}</strong><small><EnlaceSerie producto={producto} mercado={caro.mercado}>{caro.mercado.nombre}</EnlaceSerie></small></td>
                <td role="cell" data-th="Diferencia">{cop(caro.precio - barato.precio)}<small>{numero((caro.precio / barato.precio - 1) * 100)}&nbsp;% más</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PorConfirmar({ filas }) {
  const [aLaVista, boton] = useRecortada(filas, 10, "precios");
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Precios por confirmar</h2>
          <p className="panel-sub">
            Ese día estaban mucho más altos o más bajos que su promedio de los 45&nbsp;días anteriores, y esos precios no suelen moverse tanto. Puede ser un cambio real o un error de reporte.{" "}
            {aLaVista.length < filas.length && `Son ${filas.length}: aquí están los ${aLaVista.length} más inusuales.`}
          </p>
        </div>
      </div>
      <div className="card-body">
        <ul className="movimientos">
          {aLaVista.map((a) => (
            <li key={`${a.producto.nombre}-${a.mercado.nombre}`}>
              <FotoProducto producto={a.producto} />
              <span><EnlaceSerie {...a} /><small>{a.mercado.nombre}</small></span>
              <span className="movimiento"><strong className="precio">{cop(a.precio)}</strong>{a.promedio_45d != null && <small>promedio: {cop(a.promedio_45d)}</small>}</span>
            </li>
          ))}
        </ul>
        {boton}
      </div>
    </div>
  );
}

const conSigno = (v) => (v == null ? "—" : `${signed(v)}\u00a0%`);

/* Lo que más cambió en un día de precios. La fecha y el periodo van en la dirección, junto a `filtros`, que son los de la otra
   pestaña y se conservan para cuando la persona vuelva. */
export default function InformePrecios({ filtros }) {
  const direccion = useSearchParams();
  const pedida = fechaDe(direccion.get("fecha") ?? "") ? direccion.get("fecha") : "";
  const periodo = direccion.get("periodo") === "semana" ? "semana" : "dia";
  const consulta = useConsulta(`/api/precios/informe${pedida && `?fecha=${pedida}`}`, undefined, { recordar: true });
  /* Al cambiar de fecha, el informe anterior se queda hasta que llega el nuevo, con la fecha con que se pidió. */
  const datos = useAnterior({ datos: consulta.datos && { ...consulta.datos, suya: pedida }, error: consulta.error });
  if (!datos) return <Estado consulta={consulta} cargando="Cargando el informe…" fallo="El informe no está disponible." />;

  const { informe, fechas, actualizacion } = datos;
  const poner = (cambio) => ponerDireccion({ ...filtros, vista: "informe", fecha: pedida, periodo: periodo === "semana" ? periodo : "", ...cambio });
  if (!fechas.length) return <p className="panel-empty">Todavía no hay informes de precios. El primero aparece cuando se cargan los precios de un día.</p>;

  return (
    <div className="fade-in" aria-busy={!consulta.datos}>
      <Boletin actualizacion={actualizacion} />
      <div className="informe-head">
        <div>
          <h2>{informe ? `Informe del ${fechaDe(informe.fecha)}` : `No hay un informe del ${fechaDe(datos.suya)}`}</h2>
          {informe?.cobertura.precios != null && (
            <p className="body-text">
              {plural(informe.cobertura.precios, "precio reportado", "precios reportados")} ese día
              {informe.cobertura.mercados != null && ` en ${informe.cobertura.mercados}\u00a0de\u00a0${plural(informe.cobertura.mercados_activos, "mercado", "mercados")}`}.
            </p>
          )}
        </div>
        <div className="field">
          <Selector id="inf-fecha" etiqueta="Fecha del informe" guia="Elige una fecha" valor={pedida || fechas[0]} opciones={fechas.map((f) => [f, fechaDe(f)])}
            onCambio={(fecha) => poner({ fecha: fecha === fechas[0] ? "" : fecha })} />
        </div>
      </div>
      {!informe && <AvisoEnlace>Elige una de las fechas de la lista para ver su informe.</AvisoEnlace>}
      {informe && (
        <>
          <div className="card">
            <div className="card-head column">
              <h2>Lo que más cambió</h2>
              <div className="chip-row" role="group" aria-label="Comparar">
                {PERIODOS.map(([id, nombre]) => (
                  <button key={id} type="button" aria-pressed={id === periodo} className={`chip ${id === periodo ? "active" : ""}`}
                    onClick={() => poner({ periodo: id === "semana" ? id : "" })}>{nombre}</button>
                ))}
              </div>
            </div>
            <div className="card-body movimientos-grid">
              <Movimientos titulo="Subieron" vacio="Ningún precio subió." cambios={informe[periodo].subidas} />
              <Movimientos titulo="Bajaron" vacio="Ningún precio bajó." cambios={informe[periodo].bajadas} />
            </div>
          </div>
          {informe.diferencias.length > 0 && <Diferencias filas={informe.diferencias} />}
          {informe.por_confirmar.length > 0 && <PorConfirmar key={informe.fecha} filas={informe.por_confirmar} />}
          {informe.departamentos.length > 0 && (
            <div className="card card-body">
              <h2 className="card-titulo">Por departamento</h2>
              <p className="panel-sub">Cuántos precios subieron y bajaron en las centrales de cada departamento, y el cambio típico: la mitad cambió más y la otra mitad, menos.</p>
              <TablaDatos titulo="Cambios de precio por departamento" columnas={["Departamento", "Precios", "Subieron", "Bajaron", "Cambio típico frente al dato anterior", "Cambio típico en una semana"]}
                filas={informe.departamentos.map((d) => [d.departamento, d.precios, d.suben, d.bajan, conSigno(d.cambio_dia_pct), conSigno(d.cambio_semana_pct)])} />
            </div>
          )}
        </>
      )}
      <Source>Sistema de Información de Precios <span className="junto">(<Termino id="sipsa">SIPSA</Termino>),</span> DANE&nbsp;· cálculos de Alpa</Source>
    </div>
  );
}
