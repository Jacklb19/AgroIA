"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { PILOTO } from "./contenido";
import { mesDe, plural } from "./lecturas";
import { marcar, nombreDeCuadro, useAvance, useSecuencia } from "./secuencia";
import useConsulta from "./useConsulta";
import { fmtNum, tHa } from "@/lib/format";
import { TIPOS, proyectar, ubicar } from "@/lib/maqueta";
import acostado from "@/public/relieve/vuelo.json";
import dePie from "@/public/relieve/vuelo-alto.json";

const TOMAS = { "vuelo": acostado, "vuelo-alto": dePie };
const VACIO = [];

/* Los cuadros del vuelo con los municipios encima. Al acercarse quedan solo los del Tolima y, al final, El Espinal. */
function Toma({ nombre, puntos, mandos, avance }) {
  const lienzo = useRef(null);
  const toma = TOMAS[nombre];
  mandos.current[nombre] = useSecuencia(lienzo, {
    ruta: `/relieve/${nombre}`, total: toma.m.length, m: toma.m, encaje: "cover",
    pintar(ctx, m, caja) {
      const t = avance.current;
      const talla = caja.escala * Math.min(1, Math.max(0.6, lienzo.current.clientWidth / 1200)) * (1 + 1.6 * t);
      for (const p of puntos) {
        const cerca = p.departamento === "Tolima";
        const alfa = p.id === PILOTO.municipio ? 1 : cerca ? Math.min(1, (0.92 - t) * 6) : Math.min(1, (0.55 - t) * 5);
        const lugar = alfa > 0 && proyectar(m, ubicar(p, toma));
        if (!lugar) continue;
        ctx.globalAlpha = alfa;
        const x = caja.x + lugar[0] * caja.ancho, y = caja.y + lugar[1] * caja.alto;
        marcar(ctx, p.nivel, x, y, TIPOS[p.nivel].r * talla);
        if (p.id === PILOTO.municipio && t > 0.3) {
          ctx.beginPath();
          ctx.arc(x, y, 11 * talla, 0, 2 * Math.PI);
          ctx.lineWidth = 2.5 * caja.escala;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    },
  });
  return (
    <div className={`vuelo-toma ${nombre}`} aria-hidden="true">
      <img src={`/relieve/${nombre}/${nombreDeCuadro(0)}`} alt="" loading="lazy" className="maqueta-base" />
      <canvas ref={lienzo} />
    </div>
  );
}

/* Del país a un cultivo: la cámara baja con la página hasta el municipio piloto y su pronóstico de maíz. */
export default function Vuelo({ mapa }) {
  const bloque = useRef(null), final = useRef(null), mandos = useRef({}), recorrido = useRef(0);
  const [parada, setParada] = useState(0);
  const cultivos = useConsulta(`/api/cultivos?muni=${PILOTO.municipio}`);
  const cultivo = cultivos.datos?.find?.((c) => PILOTO.cultivo.test(c.nombre));
  const { anio, sequia } = mapa.datos ?? {};
  const pronostico = useConsulta(cultivo && anio ? "/api/prediccion" : null, cultivo && anio ? { id_municipio: PILOTO.municipio, id_cultivo: cultivo.id, anio } : undefined).datos;

  useAvance(bloque, (avance) => {
    const t = recorrido.current = Math.min(1, avance / 0.82);
    for (const [nombre, ir] of Object.entries(mandos.current)) ir(t * (TOMAS[nombre].m.length - 1));
    final.current.style.opacity = Math.min(1, Math.max(0, (avance - 0.74) / 0.12));
    setParada(avance < 0.3 ? 0 : avance < 0.72 ? 1 : 2);
  });

  const puntos = sequia?.puntos ?? VACIO;
  const tolima = puntos.filter((p) => p.departamento === "Tolima");
  const secos = (lista) => lista.filter((p) => p.nivel === "extrema" || p.nivel === "sequia").length;
  return (
    <section ref={bloque} className="vuelo" aria-labelledby="vuelo-titulo">
      <div className="vuelo-escena" data-parada={parada}>
        {Object.keys(TOMAS).map((nombre) => <Toma key={nombre} nombre={nombre} puntos={puntos} mandos={mandos} avance={recorrido} />)}
        <div ref={final} className="vuelo-final">
          <img src="/relieve/valle.webp" alt="" width="1672" height="941" loading="lazy" />
          <p>Ilustración hecha con inteligencia artificial a partir de este relieve</p>
        </div>
        <h2 id="vuelo-titulo"><span>De todo un país</span> <span>a un solo cultivo</span></h2>
        <ol className="vuelo-paradas">
          <li>
            <strong>Colombia</strong>
            {sequia ? `${fmtNum(puntos.length, 0)} municipios. ${plural(secos(puntos), "tiene", "tienen")} sequía en ${mesDe(sequia.anio, sequia.mes)}.` : "Cada municipio, con su clima y su suelo."}
          </li>
          <li>
            <strong>Tolima</strong>
            {tolima.length > 0 ? `${plural(tolima.length, "municipio", "municipios")}. ${plural(secos(tolima), "tiene", "tienen")} sequía.` : "El departamento del municipio piloto."}
          </li>
          <li>
            <strong>Maíz en El Espinal</strong>
            {pronostico?.yhat != null
              ? `Se esperan ${tHa(pronostico.yhat)} toneladas por hectárea en ${anio}, entre ${tHa(pronostico.low)} y ${tHa(pronostico.high)}. `
              : "Aquí empezó Alpa. "}
            {cultivo && anio && <Link href={`/prediccion?municipio=${PILOTO.municipio}&cultivo=${cultivo.id}&anio=${anio}`}>Ver este pronóstico</Link>}
          </li>
        </ol>
      </div>
    </section>
  );
}
