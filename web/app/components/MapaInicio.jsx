"use client";
import { useState } from "react";
import Link from "next/link";
import ColombiaMap from "./charts/ColombiaMap";
import { Icon } from "./icons";
import { mesDe, plural } from "./lecturas";
import { Panel, Tabs } from "./Tabs";
import Termino from "./Termino";
import { Estado } from "./ui";
import useConsulta from "./useConsulta";
import { fmtNum, signed } from "@/lib/format";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";

const VISTAS = [{ id: "sequia", label: "Sequía", icon: Icon.drop }, { id: "pronostico", label: "Pronóstico", icon: Icon.trend }];
const NIVELES = [["extrema", "Sequía extrema"], ["sequia", "Moderada o severa"], ["normal", "Normal"], ["lluvia", "Más lluvia"]];
const TENDENCIAS = [["sube", "Sube"], ["estable", "Estable"], ["baja", "Baja"]];

/* El mapa con su leyenda y su lectura. Sin datos, dice qué falta o que se está cargando. */
function Mapa({ consulta, datos, vacio, tipos, detalle, etiqueta, children }) {
  if (!datos?.resumen.total) {
    return (
      <div className="map-frame">
        <div className="map-loading">
          {consulta.datos ? <p>{vacio}</p> : <Estado consulta={consulta} cargando="Cargando mapa…" fallo="El mapa no está disponible." />}
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="map-frame"><ColombiaMap puntos={datos.puntos.map((p) => ({ ...p, ...detalle(p) }))} etiqueta={etiqueta} height={260} /></div>
      <div className="stack-legend">
        {tipos.map(([k, nombre]) => <span key={k}><i className={`marca-${k}`} /> {nombre} <strong>{fmtNum(datos.resumen[k], 0)}</strong></span>)}
      </div>
      <p className="hero-panel-note">{children}</p>
    </>
  );
}

function Sequia({ consulta }) {
  const datos = consulta.datos?.sequia;
  const { extrema, sequia, normal, lluvia, total } = datos?.resumen ?? {};
  const secos = extrema + sequia;
  const mes = datos && mesDe(datos.anio, datos.mes);
  return (
    <>
      <h2 className="hero-panel-title">{datos ? `Sequía en ${mes}` : "Sequía por municipio"}</h2>
      <p className="hero-panel-sub">
        Lluvia de los últimos tres meses frente a la habitual en cada municipio (<Termino id="spi">SPI-3</Termino>). Es lluvia observada, no un pronóstico.
      </p>
      <Mapa consulta={consulta} datos={datos} vacio="Todavía no hay datos de lluvia para dibujar el mapa." tipos={NIVELES}
        detalle={(p) => ({ tipo: p.nivel, detalle: `SPI-3 de ${signed(p.spi_3, 2)}` })}
        etiqueta={datos && `Mapa de Colombia con la lluvia de ${total} municipios en ${mes}: ${extrema} en sequía extrema, ${sequia} en sequía moderada o severa, ${normal} con lluvia normal y ${lluvia} con más lluvia de la habitual`}>
        <strong>{plural(secos, "municipio", "municipios")} de {fmtNum(total, 0)}</strong> {secos === 1 ? "está" : "están"} en sequía: su SPI-3 es de −1 o menos.
        {" "}<Link href="/prioridades?lista=sequia">Ver sus cultivos</Link>.
      </Mapa>
    </>
  );
}

function Pronostico({ consulta, nota }) {
  const { anio, puntos, resumen } = consulta.datos ?? {};
  const pct = (k) => Math.round((resumen[k] / resumen.total) * 100);
  return (
    <>
      <h2 className="hero-panel-title">Pronóstico de cosecha {anio}</h2>
      <p className="hero-panel-sub">Cambio mediano de los cultivos de cada municipio frente al último rendimiento que aceptó el modelo. {nota}</p>
      <Mapa consulta={consulta} datos={resumen && { puntos, resumen }} vacio="Todavía no hay pronósticos cargados para dibujar el mapa." tipos={TENDENCIAS}
        detalle={(p) => ({ tipo: p.tendencia, detalle: p.cambio != null && `cambio esperado ${signed(p.cambio)} %` })}
        etiqueta={resumen && `Mapa de Colombia con ${resumen.total} municipios: el rendimiento esperado sube en ${resumen.sube}, se mantiene en ${resumen.estable} y baja en ${resumen.baja}`}>
        {resumen?.total > 0 && (pct("estable") >= 60
          ? `${resumen.estable === resumen.total ? "En todos los municipios" : `En el ${pct("estable")} % de los municipios`} el cambio mediano es pequeño (hasta ±${CAMBIO_ESTABLE_PCT} %).`
          : `El cambio mediano es al alza en el ${pct("sube")} % de los municipios y a la baja en el ${pct("baja")} %.`)}
        {" "}Los cultivos con mayor caída esperada están en <Link href="/prioridades">Qué revisar primero</Link>.
      </Mapa>
    </>
  );
}

/* Abre en sequía, que es lo que distingue a un municipio de otro; el cambio esperado del rendimiento está al lado. */
export default function MapaInicio({ nota }) {
  const consulta = useConsulta("/api/mapa");
  const [vista, setVista] = useState("sequia");
  return (
    <div className="hero-panel">
      <Tabs grupo="mapa" etiqueta="Qué muestra el mapa" opciones={VISTAS} activa={vista} onCambio={setVista} />
      <Panel grupo="mapa" id="sequia" activa={vista}>{vista === "sequia" && <Sequia consulta={consulta} />}</Panel>
      <Panel grupo="mapa" id="pronostico" activa={vista}>{vista === "pronostico" && <Pronostico consulta={consulta} nota={nota} />}</Panel>
    </div>
  );
}
