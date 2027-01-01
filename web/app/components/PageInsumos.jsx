"use client";
import Link from "next/link";
import { ponerDireccion } from "./direccion";
import { cifrasEnteras, mesCorto, mesDeIso, plural } from "./lecturas";
import { Cambio, SeccionesPrecios, rutaInsumo } from "./precios";
import { Filtro } from "./Selector";
import { AvisoEnlace, Cabeza, Descarga, Estado, Filtros, Source } from "./ui";
import useBusqueda from "./useBusqueda";
import useConsulta, { useAnterior } from "./useConsulta";
import useFiltros from "./useFiltros";
import { cop } from "@/lib/format";

const PRIMEROS = 30, MAXIMO = 200;
const RECORDAR = { recordar: true };

/* Con un departamento elegido sale su precio; sin él, el más bajo y el más alto entre los que lo reportan. */
function Fila({ f: { insumo, mes, minimo, maximo, departamentos, cambio_anual: cambio }, departamento }) {
  return (
    <tr role="row">
      <th role="rowheader" scope="row">
        <Link href={rutaInsumo(insumo.id, departamento)} className="enlace-serie">{cifrasEnteras(insumo.nombre)}</Link>
        <small>{insumo.tipo}</small>
      </th>
      <td role="cell" className="ancha" data-th="Presentación">{insumo.presentacion ? cifrasEnteras(insumo.presentacion) : <span className="muted">No aplica</span>}</td>
      <td role="cell" className="doble" data-th="Precio">
        <strong className="precio">{cop(minimo)}</strong>{maximo !== minimo && <small className="junto">hasta {cop(maximo)}</small>}
      </td>
      <td role="cell" className="mes junto" data-th="Mes">{mesCorto(...mes.split("-"))}</td>
      {departamento
        ? <td role="cell" data-th="En un año"><Cambio cambio={cambio} /></td>
        : <td role="cell" className="doble" data-th="Departamentos ese mes">{departamentos}</td>}
    </tr>
  );
}

/* Los filtros viven en la dirección: recargar, compartir o volver los conserva. */
export default function PageInsumos() {
  const listas = useConsulta("/api/insumos/filtros", undefined, RECORDAR);
  const { tipos = [], departamentos = [] } = listas.datos ?? {};
  const opciones = { tipo: tipos.map((t) => [t, t]), departamento: departamentos.map((d) => [d.id, d.nombre]) };
  const { direccion, filtros, aviso, listo, filtrar } = useFiltros({
    tipo: { consulta: listas, cosa: "un tipo de insumo", opciones: opciones.tipo },
    departamento: { consulta: listas, cosa: "un departamento", opciones: opciones.departamento },
  }, "precios recientes", ["buscar"]);
  const [texto, escribir] = useBusqueda(filtros.buscar, filtrar);

  const limite = direccion.get("limite") === String(MAXIMO) ? MAXIMO : PRIMEROS;
  const consulta = useConsulta(listo && `/api/insumos?${new URLSearchParams({ ...filtros, limite })}`, undefined, RECORDAR);
  /* Las columnas son las del filtro con que se pidieron los datos, no las del que se acaba de elegir. */
  const visto = useAnterior({ datos: consulta.datos && { ...consulta.datos, departamento: filtros.departamento }, error: consulta.error });
  const { conteo, filas, ultimo_mes: ultimoMes, departamento } = visto ?? {};
  const filtrado = Object.keys(filtros).length > 0;
  const quitar = () => { escribir(""); filtrar({ buscar: "", tipo: "", departamento: "" }); };

  return (
    <section className="section page-top cafe">
      <div className="container">
        <Cabeza foto="apuntes" title="¿Cuánto cuestan los insumos?">
          Fertilizantes, agroquímicos, herramientas, jornales y arriendos: el precio promedio en pesos que se reporta en cada
          departamento. Abre uno para ver cómo ha cambiado mes a mes.
        </Cabeza>
        <SeccionesPrecios />

        <Filtros className="precios-filtros" role="search" aria-label="Buscar insumos" puestos={Object.entries(opciones).map(([k, suyas]) => [filtros[k], suyas])}
          hallados={consulta.datos && plural(consulta.datos.conteo, "insumo", "insumos")}
          primero={(
            <div className="field">
              <label htmlFor="in-buscar">Insumo</label>
              <input id="in-buscar" type="search" autoComplete="off" maxLength={100} placeholder="Por ejemplo, urea"
                value={texto} onChange={(e) => escribir(e.target.value)} />
            </div>
          )}>
          <Filtro id="in-tipo" etiqueta="Tipo" todos="Todos los tipos" valor={filtros.tipo} opciones={opciones.tipo}
            onCambio={(tipo) => filtrar({ tipo })} />
          <Filtro id="in-depto" etiqueta="Departamento" todos="Todo el país" valor={filtros.departamento} opciones={opciones.departamento}
            onCambio={(id) => filtrar({ departamento: id })} />
        </Filtros>

        {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
        {!visto && <Estado consulta={consulta} cargando="Buscando insumos…" fallo="No pudimos cargar los insumos." />}
        <div id="resultados" tabIndex={-1} className="precios-resumen">
          <p className="prior-balance" role="status">
            {visto && (conteo > 0
              ? <><strong>{plural(conteo, "insumo", "insumos")}</strong> con precio en el último año. El dato más reciente es de {mesDeIso(ultimoMes)}.</>
              : filtrado ? "Ningún insumo con precio reciente cumple esos filtros. Prueba con otro nombre o quita alguno."
                : "Todavía no hay precios de insumos cargados.")}
          </p>
          {filtrado && <button type="button" className="btn-link quitar-filtros" onClick={quitar}>Quitar los filtros</button>}
          {conteo > 0 && <Descarga href={`/api/insumos?${new URLSearchParams({ ...filtros, formato: "csv" })}`} />}
        </div>
        {filas?.length > 0 && (
          <>
            <div className="card table-scroll" aria-busy={!consulta.datos}>
              <table role="table" className="data-table compact fichas con-precio">
                <caption className="solo-lector">Último precio en pesos de cada insumo</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    {["Insumo", "Presentación", "Precio", "Mes del precio", departamento ? "En un año" : "Departamentos ese mes"]
                      .map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}
                  </tr>
                </thead>
                <tbody role="rowgroup">{filas.map((f) => <Fila key={f.insumo.id} f={f} departamento={departamento} />)}</tbody>
              </table>
            </div>
            {conteo > filas.length && (
              <p className="precios-mas">
                <span>Se muestran {filas.length} de {plural(conteo, "insumo", "insumos")}.</span>
                {limite < MAXIMO
                  ? <button type="button" className="btn-outline" onClick={() => ponerDireccion({ ...filtros, limite: MAXIMO })}>Ver hasta {MAXIMO}</button>
                  : <span>Usa los filtros o descarga la tabla completa.</span>}
              </p>
            )}
            <p className="fine-print">
              Son pesos de cada mes, sin descontar la inflación. Muchos insumos no se reportan todos los meses: de cada uno sale el
              último dato, y no aparecen los que llevan más de un año sin precio.{!departamento && " «Departamentos» cuenta los que lo reportaron ese mes."}
            </p>
          </>
        )}
        <Source>Precios de insumos y factores de producción <span className="junto">(SIPSA-I),</span> DANE</Source>
      </div>
    </section>
  );
}
