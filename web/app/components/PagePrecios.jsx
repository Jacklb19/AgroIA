"use client";
import { useSearchParams } from "next/navigation";
import EnFotos from "./EnFotos";
import InformePrecios from "./InformePrecios";
import { leerDireccion, ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { fechaCorta, fechaDe, plural } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie, FotoProducto, SeccionesPrecios, rangoDelDia } from "./precios";
import { Filtro, Sugerencias } from "./Selector";
import { Panel, Pestanas, Tabs } from "./Tabs";
import Termino from "./Termino";
import { AvisoEnlace, Cabeza, Descarga, Estado, Filtros, Source } from "./ui";
import useBusqueda from "./useBusqueda";
import useConsulta, { useAnterior } from "./useConsulta";
import useFiltros from "./useFiltros";
import { miniDeProducto } from "@/lib/cultivos";
import { cop } from "@/lib/format";

const VISTAS = [
  { id: "buscar",  label: "Buscar precios",  icon: Icon.search },
  { id: "informe", label: "Informe del día", icon: Icon.calendar },
];
const ORDENES = [["sube", "Lo que más subió en la semana"], ["baja", "Lo que más bajó en la semana"], ["precio", "Precio más bajo primero"]];
const PRIMERAS = 30, MAXIMO = 200;
const RECORDAR = { recordar: true };

function Fila({ f }) {
  return (
    <tr role="row">
      <th role="rowheader" scope="row"><FotoProducto producto={f.producto} /><EnlaceSerie {...f} /><small>{f.producto.grupo}</small></th>
      <td role="cell" className="ancha">{f.mercado.nombre}<small>{f.mercado.departamento}</small></td>
      <td role="cell" className="doble" data-th="Precio por kilo"><strong className="precio">{cop(f.precio)}</strong><small>{rangoDelDia(f)}</small></td>
      <td role="cell" className="junto" data-th="Fecha">{fechaCorta(f.fecha)}</td>
      <td role="cell" data-th="Dato anterior"><Cambio cambio={f.cambio_dia} conFecha /></td>
      <td role="cell" data-th="En una semana"><Cambio cambio={f.cambio_semana} /></td>
      <td role="cell" data-th="En un mes"><Cambio cambio={f.cambio_mes} /></td>
    </tr>
  );
}

function Buscador() {
  const listas = useConsulta("/api/precios/filtros", undefined, RECORDAR);
  const { productos = [], grupos = [], departamentos = [], mercados = [] } = listas.datos ?? {};
  const pedido = useSearchParams().get("departamento"), enlistado = departamentos.some((d) => d.id === pedido);
  const opciones = {
    grupo: grupos.map((g) => [g, g]), departamento: departamentos.map((d) => [d.id, d.nombre]),
    mercado: mercados.filter((m) => !enlistado || m.departamento === pedido).map((m) => [m.id, m.nombre]), orden: ORDENES,
  };
  const { direccion, filtros, aviso, listo, filtrar } = useFiltros({
    grupo: { consulta: listas, cosa: "un grupo", opciones: opciones.grupo },
    departamento: { consulta: listas, cosa: "un departamento", opciones: opciones.departamento },
    mercado: { consulta: listas, cosa: enlistado ? "un mercado de ese departamento" : "un mercado", opciones: opciones.mercado },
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
      <Filtros className="precios-filtros" role="search" aria-label="Buscar precios" puestos={Object.entries(opciones).map(([k, suyas]) => [filtros[k], suyas])}
        hallados={consulta.datos && plural(consulta.datos.conteo.precios, "precio", "precios")}
        primero={<Sugerencias id="pr-buscar" etiqueta="Producto" ejemplo="Por ejemplo, papa" opciones={productos} texto={texto} onTexto={escribir} fotoDe={miniDeProducto} />}>
        <Filtro id="pr-grupo" etiqueta="Grupo" todos="Todos los grupos" valor={filtros.grupo} opciones={opciones.grupo}
          onCambio={(grupo) => filtrar({ grupo })} />
        <Filtro id="pr-depto" etiqueta="Departamento" todos="Todo el país" valor={filtros.departamento} opciones={opciones.departamento}
          onCambio={(departamento) => filtrar({ departamento, mercado: "" })} />
        <Filtro id="pr-mercado" etiqueta="Mercado" todos="Todos los mercados" valor={filtros.mercado} opciones={opciones.mercado}
          onCambio={(mercado) => filtrar({ mercado })} />
        <Filtro id="pr-orden" etiqueta="Orden" todos="Por producto (A–Z)" valor={filtros.orden} opciones={ORDENES}
          onCambio={(orden) => filtrar({ orden })} />
      </Filtros>

      {(productos.length > 0 || !listas.datos) && !listas.error && <EnFotos productos={productos} elegido={filtros.buscar} onElegir={(buscar) => filtrar({ buscar })} />}

      {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
      <Boletin actualizacion={actualizacion} />
      {!datos && <Estado consulta={consulta} cargando="Buscando precios…" fallo="No pudimos cargar los precios." />}
      <div id="resultados" tabIndex={-1} className="precios-resumen">
        <p className="prior-balance" role="status" aria-live="polite">
          {conteo && (conteo.precios > 0
            ? <><strong>{plural(conteo.precios, "precio", "precios")}</strong> de {plural(conteo.productos, "producto", "productos")} en {plural(conteo.mercados, "mercado", "mercados")}. Último boletín: {fechaDe(actualizacion.fecha)}.</>
            : filtrado ? "Ningún precio reciente cumple esos filtros. Prueba con otro nombre o quita alguno."
              : "Todavía no hay precios de cada día cargados.")}
        </p>
        {filtrado && <button type="button" className="btn-link quitar-filtros" onClick={quitar}>Quitar los filtros</button>}
        {conteo?.precios > 0 && <Descarga href={`/api/precios?${new URLSearchParams({ ...filtros, formato: "csv" })}`} />}
      </div>
      {filas?.length > 0 && (
        <>
          <div className="card table-scroll" aria-busy={!consulta.datos}>
            <table role="table" className="data-table compact fichas con-precio">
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
            productos reportados en los últimos 30&nbsp;días.
          </p>
        </>
      )}
      <Source>Sistema de Información de Precios <span className="junto">(<Termino id="sipsa">SIPSA</Termino>),</span> DANE</Source>
    </>
  );
}

/* La pestaña, los filtros y la fecha del informe viven en la dirección: recargar, compartir o volver los conserva. */
export default function PagePrecios() {
  const direccion = useSearchParams();
  const vista = direccion.get("vista") === "informe" ? "informe" : "buscar";
  const filtros = leerDireccion(direccion, ["buscar", "grupo", "departamento", "mercado", "orden"]);
  const cambiar = (nueva) => ponerDireccion({ ...filtros, vista: nueva === "informe" ? nueva : "" });
  return (
    <section className="section page-top maiz">
      <div className="container">
        <Cabeza foto="mazorcas" title="Precios en las centrales mayoristas">
          Precio por kilo en las centrales de abastos. <strong>No es el que recibe quien produce</strong>: falta descontar transporte,
          pérdidas e intermediarios.
        </Cabeza>
        <Pestanas activa={vista} onCambio={cambiar}>
          <div className="secciones-y-vistas"><SeccionesPrecios /><Tabs etiqueta="Vistas de precios" opciones={VISTAS} /></div>
          <Panel id="buscar"><Buscador /></Panel>
          <Panel id="informe"><InformePrecios filtros={filtros} /></Panel>
        </Pestanas>
      </div>
    </section>
  );
}
