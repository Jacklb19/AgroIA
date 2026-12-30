"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import InformePrecios from "./InformePrecios";
import { leerDireccion, ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { fechaCorta, fechaDe, plural } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie, rangoDelDia } from "./precios";
import { Panel, Tabs } from "./Tabs";
import { AvisoEnlace, Descarga, Estado, Filtro, SectionHead, Source } from "./ui";
import useConsulta, { useAnterior } from "./useConsulta";
import useFiltros from "./useFiltros";
import { cop } from "@/lib/format";

const VISTAS = [
  { id: "buscar",  label: "Buscar precios",  icon: Icon.search },
  { id: "informe", label: "Informe del día", icon: Icon.calendar },
];
const ORDENES = [["sube", "Lo que más subió en la semana"], ["baja", "Lo que más bajó en la semana"], ["precio", "Precio más bajo primero"]];
const PRIMERAS = 30, MAXIMO = 200;
const ESPERA_MS = 300;     // para consultar cuando se deja de escribir, no con cada letra
const RECORDAR = { recordar: true };

/* Lo escrito pasa a la dirección tras una pausa. Si la dirección cambia por otro lado, el campo la sigue. */
function useBusqueda(enDireccion = "", filtrar) {
  const [texto, setTexto] = useState(enDireccion);
  const enviado = useRef(enDireccion), espera = useRef(null);
  useEffect(() => {
    if (enDireccion === enviado.current) return;
    enviado.current = enDireccion;
    setTexto(enDireccion);
  }, [enDireccion]);
  useEffect(() => () => clearTimeout(espera.current), []);
  const escribir = (valor) => {
    setTexto(valor);
    clearTimeout(espera.current);
    espera.current = setTimeout(() => { enviado.current = valor.trim(); filtrar({ buscar: enviado.current }); }, ESPERA_MS);
  };
  return [texto, escribir];
}

function Fila({ f }) {
  return (
    <tr role="row">
      <th role="rowheader" scope="row"><EnlaceSerie {...f} /><small>{f.producto.grupo}</small></th>
      <td role="cell" className="ancha">{f.mercado.nombre}<small>{f.mercado.departamento}</small></td>
      <td role="cell" className="doble" data-th="Precio por kilo"><strong className="precio">{cop(f.precio)}</strong><small>{rangoDelDia(f)}</small></td>
      <td role="cell" data-th="Fecha">{fechaCorta(f.fecha)}</td>
      <td role="cell" data-th="Dato anterior"><Cambio cambio={f.cambio_dia} conFecha /></td>
      <td role="cell" data-th="En una semana"><Cambio cambio={f.cambio_semana} /></td>
      <td role="cell" data-th="En un mes"><Cambio cambio={f.cambio_mes} /></td>
    </tr>
  );
}

function Buscador() {
  const listas = useConsulta("/api/precios/filtros", undefined, RECORDAR);
  const { productos = [], grupos = [], departamentos = [], mercados = [] } = listas.datos ?? {};
  const enlistado = useSearchParams().get("departamento");
  const { direccion, filtros, aviso, listo, filtrar } = useFiltros({
    grupo: { consulta: listas, cosa: "un grupo", opciones: grupos.map((g) => [g, g]) },
    departamento: { consulta: listas, cosa: "un departamento", opciones: departamentos.map((d) => [d.id, d.nombre]) },
    mercado: { consulta: listas, cosa: "un mercado", opciones: mercados.map((m) => [m.id, m.nombre]) },
  }, "precios recientes", ["buscar", "orden"]);
  if (!ORDENES.some(([v]) => v === filtros.orden)) delete filtros.orden;
  const [texto, escribir] = useBusqueda(filtros.buscar, filtrar);

  const limite = direccion.get("limite") === String(MAXIMO) ? MAXIMO : PRIMERAS;
  const consulta = useConsulta(listo && `/api/precios?${new URLSearchParams({ ...filtros, limite })}`, undefined, RECORDAR);
  const datos = useAnterior(consulta);     // al escribir, la lista anterior se queda hasta que llega la nueva
  const { conteo, filas, actualizacion } = datos ?? {};
  const filtrado = Object.keys(filtros).some((k) => k !== "orden");
  const quitar = () => { escribir(""); filtrar({ buscar: "", grupo: "", departamento: "", mercado: "" }); };

  return (
    <>
      <div className="card prior-filtros precios-filtros" role="search" aria-label="Buscar precios">
        <div className="field">
          <label htmlFor="pr-buscar">Producto</label>
          <input id="pr-buscar" type="search" list="pr-productos" autoComplete="off" maxLength={100} placeholder="Por ejemplo, papa"
            value={texto} onChange={(e) => escribir(e.target.value)} />
          <datalist id="pr-productos">{productos.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
        <Filtro id="pr-grupo" etiqueta="Grupo" todos="Todos los grupos" valor={filtros.grupo} opciones={grupos.map((g) => [g, g])}
          onCambio={(grupo) => filtrar({ grupo })} />
        <Filtro id="pr-depto" etiqueta="Departamento" todos="Todo el país" valor={filtros.departamento} opciones={departamentos.map((d) => [d.id, d.nombre])}
          onCambio={(departamento) => filtrar({ departamento, mercado: "" })} />
        <Filtro id="pr-mercado" etiqueta="Mercado" todos="Todos los mercados" valor={filtros.mercado}
          opciones={mercados.filter((m) => !enlistado || m.departamento === enlistado).map((m) => [m.id, m.nombre])}
          onCambio={(mercado) => filtrar({ mercado })} />
        <Filtro id="pr-orden" etiqueta="Orden" todos="Por producto (A–Z)" valor={filtros.orden} opciones={ORDENES}
          onCambio={(orden) => filtrar({ orden })} />
        {filtrado && <button type="button" className="btn-link quitar-filtros" onClick={quitar}>Quitar los filtros</button>}
      </div>

      {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
      <Boletin actualizacion={actualizacion} />
      {!datos && <Estado consulta={consulta} cargando="Buscando precios…" fallo="No pudimos cargar los precios." />}
      <div className="precios-resumen">
        <p className="prior-balance" role="status">
          {conteo && (conteo.precios > 0
            ? <><strong>{plural(conteo.precios, "precio", "precios")}</strong> de {plural(conteo.productos, "producto", "productos")} en {plural(conteo.mercados, "mercado", "mercados")}. Último boletín: {fechaDe(actualizacion.fecha)}.</>
            : filtrado ? "Ningún precio reciente cumple esos filtros. Prueba con otro nombre o quita alguno."
              : "Todavía no hay precios de cada día cargados.")}
        </p>
        {conteo?.precios > 0 && <Descarga href={`/api/precios?${new URLSearchParams({ ...filtros, formato: "csv" })}`} />}
      </div>
      {filas?.length > 0 && (
        <>
          <div className="card table-scroll" aria-busy={!consulta.datos}>
            <table role="table" className="data-table compact al-borde fichas">
              <caption className="solo-lector">Último precio mayorista de cada producto en cada mercado</caption>
              <thead role="rowgroup">
                <tr role="row">
                  {["Producto", "Mercado", "Precio por kilo", "Fecha del precio", "Frente al dato anterior", "En una semana", "En un mes"]
                    .map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}
                </tr>
              </thead>
              <tbody role="rowgroup">{filas.map((f) => <Fila key={`${f.producto.id}-${f.mercado.id}`} f={f} />)}</tbody>
            </table>
          </div>
          {conteo.precios > filas.length && (
            <p className="precios-mas">
              <span>Se muestran {filas.length} de {conteo.precios}.</span>
              {limite < MAXIMO
                ? <button type="button" className="btn-outline" onClick={() => ponerDireccion({ ...filtros, limite: MAXIMO })}>Ver hasta {MAXIMO}</button>
                : <span>Usa los filtros o descarga la tabla completa.</span>}
            </p>
          )}
          <p className="fine-print">
            «Dato anterior» es el último precio que ese mercado reportó antes; si pasaron más de siete días, no se compara. Salen los
            productos reportados en los últimos 30 días.
          </p>
        </>
      )}
      <Source>Sistema de Información de Precios (SIPSA), DANE</Source>
    </>
  );
}

/* La pestaña, los filtros y la fecha del informe viven en la dirección: recargar, compartir o volver los conserva. */
export default function PagePrecios() {
  const direccion = useSearchParams();
  const vista = direccion.get("vista") === "informe" ? "informe" : "buscar";
  const cambiar = (nueva) => ponerDireccion({
    ...leerDireccion(direccion, ["buscar", "grupo", "departamento", "mercado", "orden"]), vista: nueva === "informe" ? nueva : "",
  });
  return (
    <section className="section page-top">
      <div className="container">
        <SectionHead principal eyebrow="Precios" title="Precios en las centrales mayoristas">
          Precio por kilo al que se vende cada producto en las centrales de abastos del país. <strong>No es el que recibe quien
          produce</strong>: falta descontar el transporte, las pérdidas y los intermediarios.
        </SectionHead>
        <Tabs grupo="precios" etiqueta="Vistas de precios" opciones={VISTAS} activa={vista} onCambio={cambiar} />
        <Panel grupo="precios" id="buscar" activa={vista}>{vista === "buscar" && <Buscador />}</Panel>
        <Panel grupo="precios" id="informe" activa={vista}>{vista === "informe" && <InformePrecios />}</Panel>
      </div>
    </section>
  );
}
