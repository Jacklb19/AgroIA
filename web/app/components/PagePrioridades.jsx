"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { STATES } from "./ForecastReview";
import { enlaceSinPronostico, leerDireccion, ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { cifraDescartada, mesDe, numero, plural, porQueAnio, sinPronostico } from "./lecturas";
import { AvisoEnlace, Estado, SectionHead, Source } from "./ui";
import useConsulta, { recordada } from "./useConsulta";
import { fmtNum, signed } from "@/lib/format";

const PRIMERAS = 20, MAXIMO = 100;

const tHa = (v) => fmtNum(v, 2);     // con un decimal, el rango y la referencia podrían verse iguales sin serlo
const porNombre = (a, b) => a[1].localeCompare(b[1], "es");

/* Lo que hay con ese filtro, sin adornos: cuántos cumplen la regla y qué se muestra si no hay ninguno. */
function Balance({ conteo: { revisar, monitorear, sin_evidencia, total }, filas }) {
  const conPrioridad = revisar + monitorear;
  if (!total) return <p className="prior-balance">No hay pronósticos con ese filtro. Prueba con otro departamento, cultivo o año.</p>;
  if (!conPrioridad) {
    return <p className="prior-balance">Ninguno de los {plural(total, "pronóstico", "pronósticos")} con ese filtro tiene evidencia suficiente para darle una prioridad.</p>;
  }
  return (
    <>
      <p className="prior-balance">
        {revisar > 0 ? (
          <><strong>{plural(revisar, "pronóstico", "pronósticos")} de {fmtNum(total, 0)}</strong> {revisar === 1 ? "cumple" : "cumplen"} la
            regla de «{STATES.revisar.label}»: ni el extremo alto de su rango alcanza el último rendimiento que aceptó el modelo.</>
        ) : (
          <><strong>{total === 1 ? "El único pronóstico" : `Ninguno de los ${fmtNum(total, 0)} pronósticos`}</strong> con ese
            filtro {total === 1 && "no "}cumple la regla de «{STATES.revisar.label}». {filas[0].cambio_pct < 0
              ? "La lista empieza por los que más bajarían." : "Tampoco se espera una caída frente a la referencia."}</>
        )}
      </p>
      <p className="body-text">
        Es un orden, no un puntaje ni una alerta: primero los que cumplen la regla y después los de mayor caída esperada.
        {monitorear > 0 && ` Una caída mayor puede quedar en «${STATES.monitorear.label}» si su rango es tan ancho que incluye la referencia.`}
        {" "}La regla está pendiente de validar con un técnico.
        {sin_evidencia > 0 && ` Otros ${fmtNum(sin_evidencia, 0)} no aparecen porque les falta evidencia.`}
      </p>
    </>
  );
}

function Dato({ nombre, children }) {
  return <div><dt>{nombre}</dt><dd>{children}</dd></div>;
}

function Fila({ f }) {
  const { nivel, referencia_t_ha: referencia, referencia_anio: anioReferencia } = f.prioridad_revision;
  const estado = STATES[nivel];
  const descartada = cifraDescartada(f.ultimo_real, anioReferencia);
  const destino = new URLSearchParams({ municipio: f.municipio.id, cultivo: f.cultivo.id, anio: f.anio });
  return (
    <li className={`prior-fila ${nivel}`}>
      <div className="prior-quien">
        <h2>{f.cultivo.nombre} en {f.municipio.nombre}</h2>
        <p>{f.municipio.departamento} · cosecha {f.anio}</p>
        <p className="prior-estado"><estado.icon size={14} /> {estado.label}</p>
      </div>
      <dl className="prior-datos">
        <Dato nombre="Pronóstico"><strong>{tHa(f.yhat)} t/ha</strong><small>entre {tHa(f.low)} y {tHa(f.high)}</small></Dato>
        <Dato nombre="Referencia"><strong>{tHa(referencia)} t/ha</strong><small>en {anioReferencia}</small></Dato>
        <Dato nombre="Cambio esperado">
          <strong className={f.cambio_pct < 0 ? "neg" : "pos"}>{f.cambio_pct == null ? "—" : `${signed(f.cambio_pct)} %`}</strong>
          <small>frente a la referencia</small>
        </Dato>
        <Dato nombre="Área cosechada">
          {f.area ? <><strong>{numero(f.area.ha)} ha</strong><small>en {f.area.anio}</small></> : <small>Sin dato</small>}
        </Dato>
        <Dato nombre="Lluvia reciente (SPI-3)">
          {f.sequia
            ? <><strong>{f.sequia.clase}</strong><small>{signed(f.sequia.spi_3)} en {mesDe(f.sequia.anio, f.sequia.mes)}</small></>
            : <small>Sin dato</small>}
        </Dato>
      </dl>
      {descartada && <p className="prior-nota">{descartada}</p>}
      <Link href={`/prediccion?${destino}`} className="link-arrow small" aria-label={`Ver el pronóstico de ${f.cultivo.nombre} en ${f.municipio.nombre}, ${f.anio}`}>
        Ver pronóstico <Icon.arrow className="arrow" />
      </Link>
    </li>
  );
}

function Filtro({ id, etiqueta, todos, valor, opciones, onCambio }) {
  return (
    <div className="field">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} value={opciones.some(([v]) => String(v) === valor) ? valor : ""} onChange={(e) => onCambio(e.target.value)}>
        <option value="">{todos}</option>
        {opciones.map(([v, nombre]) => <option key={v} value={v}>{nombre}</option>)}
      </select>
    </div>
  );
}

const RECORDAR = { recordar: true };

/* Los filtros y el límite viven en la dirección: recargar, compartir o volver desde un pronóstico los conserva. */
export default function PagePrioridades() {
  const direccion = useSearchParams();
  const [aviso, setAviso] = useState("");
  const municipios = useConsulta("/api/municipios", undefined, RECORDAR);
  const cultivos = useConsulta("/api/cultivos", undefined, RECORDAR);
  const modelo = useConsulta("/api/modelo", undefined, RECORDAR);
  const cobertura = useConsulta("/api/resumen", undefined, RECORDAR);

  const listas = {
    departamento: { consulta: municipios, cosa: "un departamento", opciones: [...new Map((municipios.datos ?? []).map((m) => [m.id.slice(0, 2), m.departamento]))].sort(porNombre) },
    cultivo: { consulta: cultivos, cosa: "un cultivo", opciones: (cultivos.datos ?? []).map((c) => [c.id, c.nombre]) },
    anio: { consulta: modelo, cosa: "un año", opciones: (modelo.datos?.anios ?? []).map((a) => [a.anio, a.anio]) },
  };
  const filtros = leerDireccion(direccion, Object.keys(listas));
  const limite = direccion.get("limite") === String(MAXIMO) ? MAXIMO : PRIMERAS;

  /* Lo que llega en un enlace se comprueba contra las listas antes de consultar; si una lista falla, no se puede. */
  const pedidos = Object.keys(filtros);
  const comprobando = pedidos.some((k) => !listas[k].consulta.datos && !listas[k].consulta.error);
  const ajenos = comprobando ? [] : pedidos.filter((k) => listas[k].consulta.datos && !listas[k].opciones.some(([v]) => String(v) === filtros[k]));
  useEffect(() => {
    if (!ajenos.length) return;
    setAviso(`${enlaceSinPronostico(ajenos.map((k) => listas[k].cosa))} Quitamos ${ajenos.length === 1 ? "ese filtro" : "esos filtros"}.`);
    ponerDireccion(Object.fromEntries(Object.entries(filtros).filter(([k]) => !ajenos.includes(k))));
  }, [ajenos.join()]);

  const ruta = (n) => `/api/prioridades?${new URLSearchParams({ ...filtros, limite: n })}`;
  const consulta = useConsulta(!comprobando && !ajenos.length && ruta(limite), undefined, RECORDAR);
  /* Mientras llegan las cien se quedan las primeras: vaciar la lista movería la página. */
  const { conteo, filas } = consulta.datos || (limite > PRIMERAS && recordada(ruta(PRIMERAS))) || {};
  const faltanFilas = filas && filas.length < Math.min(conteo.revisar + conteo.monitorear, MAXIMO);

  const filtrar = (cambio) => {
    setAviso("");
    ponerDireccion({ departamento: "", cultivo: "", anio: "", ...filtros, ...cambio });     // siempre en el mismo orden
  };

  return (
    <section className="section page-top">
      <div className="container">
        <SectionHead principal eyebrow="Prioridades" title="Qué revisar primero">
          Los pronósticos de todo el país, ordenados para decidir dónde mirar antes. Filtra por departamento, cultivo o año y abre
          cada uno para ver su evidencia.
        </SectionHead>

        <div className="card prior-filtros">
          <Filtro id="p-depto" etiqueta="Departamento" todos="Todo el país" valor={filtros.departamento} opciones={listas.departamento.opciones}
            onCambio={(departamento) => filtrar({ departamento })} />
          <Filtro id="p-cultivo" etiqueta="Cultivo" todos="Todos los cultivos" valor={filtros.cultivo}
            opciones={listas.cultivo.opciones} onCambio={(cultivo) => filtrar({ cultivo })} />
          <Filtro id="p-anio" etiqueta="Año del pronóstico" todos="Todos los años" valor={filtros.anio} opciones={listas.anio.opciones}
            onCambio={(anio) => filtrar({ anio })} />
          {sinPronostico(cobertura.datos) && <p className="field-hint">{sinPronostico(cobertura.datos)}</p>}
        </div>

        {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
        {!filas && <Estado consulta={consulta} cargando="Buscando qué revisar primero…" fallo="No pudimos cargar las prioridades." />}
        <div role="status">{conteo && <Balance conteo={conteo} filas={filas} />}</div>
        {filas?.length > 0 && (
          <>
            <ol className="prior-lista">
              {filas.map((f) => <Fila key={`${f.municipio.id}-${f.cultivo.id}-${f.anio}`} f={f} />)}
            </ol>
            {faltanFilas && (limite < MAXIMO
              ? <button type="button" className="btn-outline" onClick={() => ponerDireccion({ ...filtros, limite: MAXIMO })}>Ver hasta {MAXIMO}</button>
              : !consulta.datos && <Estado consulta={consulta} cargando="Cargando más pronósticos…" fallo="No pudimos cargar el resto de la lista." />)}
            <p className="fine-print">
              La referencia es el último rendimiento observado que aceptó el modelo. {porQueAnio(modelo.datos)} El área y la lluvia
              reciente son contexto: no cambian el orden ni entran en la regla. La lluvia es la del último mes con datos, no la del
              año pronosticado; el SPI-3 compara la de tres meses con la habitual, y los valores negativos indican menos lluvia.
            </p>
            <Source>Evaluaciones Agropecuarias Municipales (EVA), UPRA · CHIRPS v3.0 · pronósticos de Alpa</Source>
          </>
        )}
      </div>
    </section>
  );
}
