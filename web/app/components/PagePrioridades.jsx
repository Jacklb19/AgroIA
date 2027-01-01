"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { STATES } from "./ForecastReview";
import { ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { cifraDescartada, entrenadoHasta, mesCorto, mesDe, numero, plural, porQueAnio, sinPronostico } from "./lecturas";
import { Filtro } from "./Selector";
import { Panel, Pestanas, Tabs } from "./Tabs";
import Termino from "./Termino";
import { AvisoEnlace, Cabeza, Descarga, Estado, Filtros, Source } from "./ui";
import useConsulta, { recordada, useAnterior } from "./useConsulta";
import useFiltros from "./useFiltros";
import { cultivoVisual } from "@/lib/cultivos";
import { fmtNum, signed, tHa } from "@/lib/format";

const PRIMERAS = 20, MAXIMO = 100;

const porNombre = (a, b) => a[1].localeCompare(b[1], "es");

const LISTAS = [{ id: "prioridad", label: "Mayor caída esperada", icon: Icon.trendDown }, { id: "sequia", label: "Municipios con sequía", icon: Icon.drop }];

/* Con 20 hectáreas queda casi toda el área del país y salen los cultivos muy pequeños. */
const AREAS = [20, 50, 100, 500];

/* Un enlace puede traer otra área: si es un número que la API acepta, se agrega a la lista. */
const areasCon = (pedida) => [...new Set([...AREAS, ...(/^[1-9]\d{0,5}$/.test(pedida) ? [Number(pedida)] : [])])].sort((a, b) => a - b)
  .map((ha) => [ha, `Desde ${fmtNum(ha, 0)} ${ha === 1 ? "hectárea" : "hectáreas"}`]);

/* Cuántos pronósticos hay en municipios con sequía. No dice que se vayan a perder: no hay con qué afirmarlo. */
function BalanceSequia({ conteo: { revisar, monitorear, sin_evidencia, total }, filas, lluvia, departamento }) {
  if (!lluvia) return <p className="prior-balance">Todavía no hay datos de lluvia para saber qué municipios tienen sequía.</p>;
  if (!filas.length) {
    return <p className="prior-balance">{total
      ? "Los cultivos con ese filtro en municipios con sequía no tienen evidencia suficiente para mostrarlos."
      : `No hay cultivos con pronóstico en municipios con sequía ${departamento ? "en ese departamento " : ""}con ese filtro, según la lluvia de ${mesDe(lluvia.anio, lluvia.mes)}.`}</p>;
  }
  const { anio, mes } = lluvia;
  const n = revisar + monitorear;
  return (
    <>
      <p className="prior-balance">
        <strong>{plural(n, "pronóstico", "pronósticos")}</strong> {n === 1 ? "es" : "son"} de municipios con sequía en {mesDe(anio, mes)}: su <Termino id="spi">SPI-3</Termino> fue
        de −1 o menos.
      </p>
      <p className="body-text">
        Primero van los municipios con sequía extrema y, dentro de cada nivel, los cultivos con más área cosechada. Es la lluvia
        observada, no un pronóstico de pérdida: sirve para saber dónde preguntar primero.
        {sin_evidencia > 0 && ` Otros ${fmtNum(sin_evidencia, 0)} no aparecen porque les falta evidencia.`}
      </p>
    </>
  );
}

/* Lo que hay con ese filtro, sin adornos: cuántos cumplen la regla y qué se muestra si no hay ninguno. */
function Balance({ conteo: { revisar, monitorear, sin_evidencia, total }, filas }) {
  const conPrioridad = revisar + monitorear;
  if (!total) return <p className="prior-balance">No hay pronósticos con ese filtro. Prueba con otro departamento, cultivo, año o área.</p>;
  if (!conPrioridad) {
    return <p className="prior-balance">Ninguno de los {plural(total, "pronóstico", "pronósticos")} con ese filtro tiene evidencia suficiente para darle una prioridad.</p>;
  }
  return (
    <>
      <p className="prior-balance">
        {revisar > 0 ? (
          <><strong>{plural(revisar, "pronóstico", "pronósticos")} de {fmtNum(total, 0)}</strong> {revisar === 1 ? "cumple" : "cumplen"} la
            regla de «{STATES.revisar.label}»: ni el extremo alto de su <Termino id="rango">rango</Termino> alcanza el último rendimiento que aceptó el modelo.</>
        ) : (
          <><strong>{total === 1 ? "El único pronóstico" : `Ninguno de los ${fmtNum(total, 0)} pronósticos`}</strong> con ese
            filtro {total === 1 && "no "}cumple la regla de «{STATES.revisar.label}». {filas[0].cambio_pct < 0
              ? "La lista empieza por los que más bajarían." : "Tampoco se espera una caída frente a la referencia."}</>
        )}
      </p>
      <p className="body-text">
        Es un orden, no un puntaje ni una alerta: primero los que cumplen la regla y después los de mayor caída esperada. La regla está
        pendiente de validar con un técnico.
        {sin_evidencia > 0 && ` Otros ${fmtNum(sin_evidencia, 0)} no aparecen porque les falta evidencia.`}
      </p>
    </>
  );
}

function Dato({ nombre, children }) {
  return <div><dt>{nombre}</dt><dd>{children}</dd></div>;
}

function Fila({ f, hasta }) {
  const { nivel, referencia_t_ha: referencia, referencia_anio: anioReferencia } = f.prioridad_revision;
  const estado = STATES[nivel];
  const descartada = cifraDescartada(f.ultimo_real, anioReferencia, hasta);
  const destino = new URLSearchParams({ municipio: f.municipio.id, cultivo: f.cultivo.id, anio: f.anio }), { foto } = cultivoVisual(f.cultivo.nombre);
  return (
    <li className={`prior-fila ${nivel}`}>
      <div className="prior-quien">
        {foto ? <img src={foto} alt="" width="76" height="76" loading="lazy" /> : <Icon.sprout size={76} className="sin-foto" />}
        <h2>{f.cultivo.nombre} en {f.municipio.nombre}</h2>
        <p>{f.municipio.departamento}, <span className="junto">cosecha {f.anio}</span></p>
        <p className="prior-estado"><estado.icon /> {estado.label}</p>
      </div>
      <dl className="prior-datos">
        <Dato nombre="Pronóstico"><strong>{tHa(f.yhat)}&nbsp;t/ha</strong><small>entre {tHa(f.low)} y&nbsp;{tHa(f.high)}</small></Dato>
        <Dato nombre="Referencia"><strong>{tHa(referencia)}&nbsp;t/ha</strong><small>en {anioReferencia}</small></Dato>
        <Dato nombre="Cambio esperado">
          <strong className={f.cambio_pct < 0 ? "neg" : "pos"}>{f.cambio_pct == null ? "—" : `${signed(f.cambio_pct)}\u00a0%`}</strong>
          <small>frente a la referencia</small>
        </Dato>
        <Dato nombre="Área cosechada">
          {f.area ? <><strong>{numero(f.area.ha)}&nbsp;ha</strong><small>en {f.area.anio}</small></> : <small>Sin dato</small>}
        </Dato>
        <Dato nombre={<>Lluvia reciente <span className="junto">(<Termino id="spi">SPI-3</Termino>)</span></>}>
          {f.sequia
            ? <><strong>{f.sequia.clase}</strong><small>{signed(f.sequia.spi_3, 2)} en {mesCorto(f.sequia.anio, f.sequia.mes)}</small></>
            : <small>Sin dato</small>}
        </Dato>
      </dl>
      {descartada && <p className="prior-nota">{descartada}</p>}
      <Link href={`/prediccion?${destino}`} className="link-arrow small" aria-label={`Ver pronóstico de ${f.cultivo.nombre} en ${f.municipio.nombre}, ${f.anio}`}>
        Ver pronóstico <Icon.arrow className="arrow" />
      </Link>
    </li>
  );
}

/* Los que cuenta el texto que va sobre cada lista. */
const cuantosHay = ({ revisar, monitorear, total }, lista) => (lista === "sequia" ? revisar + monitorear : total);

const RECORDAR = { recordar: true };
const SIEMPRE = { datos: true };     // opciones que no dependen de la API

/* Los filtros y el límite viven en la dirección: recargar, compartir o volver desde un pronóstico los conserva. */
export default function PagePrioridades() {
  const municipios = useConsulta("/api/municipios", undefined, RECORDAR);
  const cultivos = useConsulta("/api/cultivos", undefined, RECORDAR);
  const modelo = useConsulta("/api/modelo", undefined, RECORDAR);
  const cobertura = useConsulta("/api/resumen", undefined, RECORDAR);

  const listas = {
    departamento: { consulta: municipios, cosa: "un departamento", opciones: [...new Map((municipios.datos ?? []).map((m) => [m.id.slice(0, 2), m.departamento]))].sort(porNombre) },
    cultivo: { consulta: cultivos, cosa: "un cultivo", opciones: (cultivos.datos ?? []).map((c) => [c.id, c.nombre]) },
    anio: { consulta: modelo, cosa: "un año", opciones: (modelo.datos?.anios ?? []).map((a) => [a.anio, a.anio]) },
    area_min: { consulta: SIEMPRE, cosa: "un área", opciones: areasCon(useSearchParams().get("area_min")) },
    lista: { consulta: SIEMPRE, cosa: "una lista", opciones: LISTAS.map((l) => [l.id, l.label]) },
  };
  const { direccion, filtros, aviso, listo, filtrar } = useFiltros(listas, "pronóstico");
  const lista = filtros.lista === "sequia" ? "sequia" : "prioridad";
  const limite = direccion.get("limite") === String(MAXIMO) ? MAXIMO : PRIMERAS;

  const ruta = (n) => `/api/prioridades?${new URLSearchParams({ ...filtros, limite: n })}`;
  const consulta = useConsulta(listo && ruta(limite), undefined, RECORDAR);
  /* Mientras llegan las cien, o lo del filtro nuevo, se queda lo que había: vaciar la lista movería la página. Los textos son los de la
     lista con que se pidieron los datos, no los de la que se acaba de elegir. */
  const datos = consulta.datos || (limite > PRIMERAS && recordada(ruta(PRIMERAS)));
  const visto = useAnterior({ datos: datos && { ...datos, lista, departamento: filtros.departamento, anio: filtros.anio }, error: consulta.error });
  const { conteo, filas, lluvia_hasta: lluvia } = visto ?? {}, deSequia = visto?.lista === "sequia";
  const anios = visto?.anio ? [Number(visto.anio)] : deSequia ? undefined : modelo.datos?.anios?.map((a) => a.anio);      // los que hay en la lista
  const faltanFilas = filas && filas.length < Math.min(conteo.revisar + conteo.monitorear, MAXIMO);

  const resultados = (
    <>
      <div id="resultados" tabIndex={-1} role="status" className="prior-resumen">
        {conteo && (deSequia
          ? <BalanceSequia conteo={conteo} filas={filas} lluvia={lluvia} departamento={visto.departamento} />
          : <Balance conteo={conteo} filas={filas} />)}
      </div>
      {filas?.length > 0 && (
        <>
          <ol className="prior-lista" aria-busy={!consulta.datos && !consulta.error}>
            {filas.map((f) => <Fila key={`${f.municipio.id}-${f.cultivo.id}-${f.anio}`} f={f} hasta={entrenadoHasta(modelo.datos)} />)}
          </ol>
          {faltanFilas && (limite < MAXIMO
            ? <button type="button" className="btn-outline" onClick={() => ponerDireccion({ ...filtros, limite: MAXIMO })}>Ver hasta {MAXIMO}</button>
            : !consulta.datos && <Estado consulta={consulta} cargando="Cargando más pronósticos…" fallo="No pudimos cargar el resto de la lista." />)}
          <p className="fine-print">
            La referencia es el último rendimiento observado que aceptó el modelo. {porQueAnio(modelo.datos, anios)}
            {!deSequia && conteo.monitorear > 0 && ` Una caída grande puede quedar en «${STATES.monitorear.label}» si su rango es tan ancho que incluye la referencia.`} {deSequia
              ? "«Priorizar revisión» depende solo del pronóstico: la sequía y el área no entran en esa regla."
              : "El área y la lluvia reciente son contexto: no cambian el orden ni entran en la regla."} La lluvia es la del último mes con datos, no la del
            año pronosticado; el SPI-3 compara la de tres meses con la habitual, y los valores negativos indican menos lluvia.
          </p>
          <Descarga href={`/api/prioridades?${new URLSearchParams({ ...filtros, formato: "csv" })}`}>Descargar toda la lista (CSV)</Descarga>
          <Source>Evaluaciones Agropecuarias Municipales <span className="junto">(<Termino id="eva">EVA</Termino>),</span> UPRA&nbsp;· CHIRPS v3.0&nbsp;· pronósticos de Alpa</Source>
        </>
      )}
    </>
  );

  return (
    <section className="section page-top">
      <div className="container">
        <Cabeza foto="caminante" title="Qué revisar primero">
          Los pronósticos de todo el país, ordenados para decidir dónde mirar antes. Filtra por departamento, cultivo, año o área y
          abre cada uno para ver su evidencia.
        </Cabeza>

        <Pestanas activa={lista} onCambio={(id) => filtrar({ lista: id === "sequia" ? id : "" })}>
          <Tabs etiqueta="Cómo ordenar" opciones={LISTAS} />

          <Filtros puestos={["departamento", "cultivo", "anio", "area_min"].map((k) => [filtros[k], listas[k].opciones])} hallados={consulta.datos && plural(cuantosHay(consulta.datos.conteo, lista), "pronóstico", "pronósticos")}>
            <Filtro id="p-depto" etiqueta="Departamento" todos="Todo el país" valor={filtros.departamento} opciones={listas.departamento.opciones}
              nota={sinPronostico(cobertura.datos)} onCambio={(departamento) => filtrar({ departamento })} />
            <Filtro id="p-cultivo" etiqueta="Cultivo" todos="Todos los cultivos" valor={filtros.cultivo}
              opciones={listas.cultivo.opciones} onCambio={(cultivo) => filtrar({ cultivo })} />
            <Filtro id="p-anio" etiqueta="Año del pronóstico" valor={filtros.anio} opciones={listas.anio.opciones}
              todos={lista === "sequia" && modelo.datos?.anio_proximo ? `El más cercano (${modelo.datos.anio_proximo})` : "Todos los años"}
              onCambio={(anio) => filtrar({ anio })} />
            <Filtro id="p-area" etiqueta="Área cosechada" todos="Cualquier área" valor={filtros.area_min} opciones={listas.area_min.opciones}
              onCambio={(area_min) => filtrar({ area_min })} />
          </Filtros>

          {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
          {!filas && <Estado consulta={consulta} cargando="Buscando qué revisar primero…" fallo="No pudimos cargar las prioridades." />}
          {LISTAS.map(({ id }) => <Panel key={id} id={id}>{resultados}</Panel>)}
        </Pestanas>
      </div>
    </section>
  );
}
