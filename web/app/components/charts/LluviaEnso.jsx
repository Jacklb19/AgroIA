"use client";
import { motion } from "motion/react";
import { lecturaLluvia } from "../lecturas";
import { Source, TablaDatos } from "../ui";
import { fmtNum, signed } from "@/lib/format";
import { SIN_CONCLUIR } from "@/lib/lluvia";
import datos from "@/public/lluvia_enso.json";   // lo escribe validate/lluvia_enso.py

const FASES = [["el_nino", "El\u00a0Niño"], ["la_nina", "La\u00a0Niña"]];
const pct = (v) => `${signed(v)}\u00a0%`;

/* Cuánto se aparta la lluvia de cada región de lo normal con El Niño y con La Niña. Las barras salen del centro, que es
   la lluvia normal: a la izquierda llueve menos y a la derecha, más. */
export default function LluviaEnso() {
  const { regiones, meses } = datos;
  const { periodo } = lecturaLluvia(datos);
  const tope = Math.max(...regiones.flatMap((r) => FASES.map(([k]) => Math.abs(r[`${k}_pct`]))), 1);
  return (
    <figure className="card lluvia">
      <figcaption>
        <h3>Lluvia de cada región frente a lo normal</h3>
        <div className="chart-legend">
          {FASES.map(([k, nombre]) => <span key={k}><i className={k} /> {nombre} ({meses[k]}&nbsp;meses)</span>)}
        </div>
      </figcaption>
      <div role="img" aria-label={regiones.map((r) => `${r.region}: ${FASES.map(([k, nombre]) => `${pct(r[`${k}_pct`])} con ${nombre}`).join(" y ")}`).join("; ")}>
        <div className="lluvia-escala"><span>Menos lluvia</span><span>Normal</span><span>Más lluvia</span></div>
        {regiones.map((r, i) => (
          <div key={r.region} className="lluvia-fila">
            <div className="lluvia-region">{r.region}{r.valor_p >= SIN_CONCLUIR && <small>No concluyente</small>}</div>
            <div className="lluvia-eje">
              {FASES.map(([k, nombre]) => {
                const v = r[`${k}_pct`];
                return (
                  <div key={k} className={`lluvia-barra ${v < 0 ? "menos" : "mas"}`} style={{ "--parte": Math.abs(v) / tope }}
                    title={`${r.region} con ${nombre}: ${pct(v)} frente a lo normal, en ${meses[k]}\u00a0meses`}>
                    <motion.i className={k} initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true, amount: 0.4 }} transition={{ type: "spring", stiffness: 70, damping: 16, delay: i * 0.09 }} /><span>{pct(v)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <TablaDatos titulo="Lluvia de cada región frente a lo normal, según la fase" columnas={["Región", "El Niño", "La Niña", "Neutro", "Valor p"]}
        filas={regiones.map((r) => [r.region, pct(r.el_nino_pct), pct(r.la_nina_pct), pct(r.neutro_pct), fmtNum(r.valor_p, 3)])} />
      <Source>lluvia estimada de CHIRPS v3.0 y fases del índice ONI de la NOAA, de {periodo}. Normal: 1991 a 2020.</Source>
    </figure>
  );
}
