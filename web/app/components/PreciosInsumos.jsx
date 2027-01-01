"use client";
import Link from "next/link";
import { useState } from "react";
import useAncho from "./charts/useAncho";
import { Icon } from "./icons";
import { cifrasEnteras, mesDe, plural } from "./lecturas";
import { Estado, Source, TablaDatos } from "./ui";
import useConsulta from "./useConsulta";
import { buscarEn } from "@/lib/buscar";
import { cop, fmtNum, signed } from "@/lib/format";

const GRUPOS = ["Fertilizantes", "Agroquímicos"];

/* Índice mensual de precios de insumos (fertilizantes y agroquímicos). `serie` trae al menos dos meses con dato. */
function IndiceChart({ serie }) {
  const [ref, ancho] = useAncho(900);
  const w = ancho, h = ancho < 500 ? 220 : 280, pad = { l: 40, r: 16, t: 26, b: 28 };
  const vals = serie.flatMap((d) => [d.fertilizantes, d.agroquimicos]).filter((v) => v != null);
  const minY = Math.floor(Math.min(...vals) / 20) * 20;
  const maxY = Math.max(minY + 20, Math.ceil(Math.max(...vals) / 20) * 20);
  const x = (i) => pad.l + (i * (w - pad.l - pad.r)) / (serie.length - 1);
  const y = (v) => pad.t + (1 - (v - minY) / (maxY - minY)) * (h - pad.t - pad.b);
  const path = (k) => serie
    .map((d, i) => (d[k] == null ? "" : `${i && serie[i - 1][k] != null ? "L" : "M"}${x(i).toFixed(1)} ${y(d[k]).toFixed(1)}`))
    .join(" ");
  const pico = serie.reduce((a, d, i) => ((d.fertilizantes ?? -1) > (serie[a].fertilizantes ?? -1) ? i : a), 0);
  const maximo = serie[pico].fertilizantes;
  const mitad = 105;     // medio ancho de la etiqueta del máximo: así nunca se sale de la gráfica
  const ticks = [];
  for (let v = minY; v <= maxY; v += 20) ticks.push(v);
  const meses = serie.map((d) => mesDe(d.anio, d.mes));
  return (
    <div className="serie-chart" ref={ref}>
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img"
        aria-label={`Índice de precios de fertilizantes y agroquímicos, de ${meses[0]} a ${meses.at(-1)}. Los valores están en la tabla siguiente.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} stroke="var(--linea)" strokeDasharray="2 4" />
            <text x={pad.l - 8} y={y(v) + 3} fill="var(--tinta-suave)" textAnchor="end">{v}</text>
          </g>
        ))}
        {serie.map((d, i) => d.mes === 1 && (w > 500 || serie.length < 48 || d.anio % 2 === 0) && (
          <text key={d.periodo} x={x(i)} y={h - 8} fill="var(--tinta-suave)" textAnchor="middle">{d.anio}</text>
        ))}
        <path d={path("agroquimicos")} stroke="var(--hoja)" strokeWidth="2" strokeDasharray="6 3" fill="none" />
        <path d={path("fertilizantes")} stroke="var(--atencion-viva)" strokeWidth="2.5" fill="none" />
        {maximo != null && (
          <>
            <circle cx={x(pico)} cy={y(maximo)} r="4.5" fill="var(--atencion-viva)" stroke="var(--tarjeta)" strokeWidth="1.5" />
            <text x={Math.max(mitad, Math.min(x(pico), w - mitad))} y={y(maximo) - 10} fontWeight="600" fill="var(--atencion)" textAnchor="middle">
              Máximo: {fmtNum(maximo, 0)} ({meses[pico]})
            </text>
          </>
        )}
      </svg>
      <div className="chart-legend">
        <span><i className="lg-fert" /> Fertilizantes</span>
        <span><i className="lg-agro" /> Agroquímicos</span>
      </div>
      <TablaDatos titulo="Índice de precios de insumos por mes" columnas={["Mes", ...GRUPOS]}
        filas={serie.map((d, i) => [meses[i], fmtNum(d.fertilizantes), fmtNum(d.agroquimicos)])} />
    </div>
  );
}

/* Último mes de los fertilizantes y promedios del primer año y del más caro; null si no hay dato. Solo se promedian los
   años con sus doce meses: la serie empieza en diciembre de 2018 y ese mes no representa el año. */
function resumenDe(serie) {
  const conDato = serie.filter((d) => d.fertilizantes != null);
  if (!conDato.length) return null;
  const promedios = [...new Set(conDato.map((d) => d.anio))].flatMap((anio) => {
    const v = conDato.filter((d) => d.anio === anio).map((d) => d.fertilizantes);
    return v.length === 12 ? [{ anio, v: v.reduce((s, x) => s + x, 0) / 12 }] : [];
  });
  return { base: promedios[0], pico: promedios.reduce((a, p) => (a && a.v >= p.v ? a : p), null), ultimo: conDato.at(-1) };
}

const cambio = (a, b) => `${signed(((a - b) / b) * 100, 0)}\u00a0%`;

/* ── Precios mayoristas ──────────────────────────────────────────────── */
const VISIBLES = 15;

function Mayoristas({ periodo, ciudades, productos }) {
  const [busqueda, setBusqueda] = useState("");
  const [todos, setTodos] = useState(false);
  const encontrados = buscarEn(productos, busqueda, (p) => `${p.producto} ${p.cultivo ?? ""}`);
  const visibles = todos ? encontrados : encontrados.slice(0, VISIBLES);

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Precios en centrales de abastos</h2>
          <p className="panel-sub">
            {productos.length
              ? `Precio mayorista por kilo en ${periodo.toLowerCase().replaceAll(" ", "\u00a0")}, el último mes cargado${ciudades.length ? `, en ${plural(ciudades.length, "ciudad", "ciudades")}` : ""}.`
              : "Todavía no hay precios mayoristas cargados."}
          </p>
        </div>
        <Link href="/precios" className="link-arrow small">Ver los de cada día <Icon.arrow className="arrow" /></Link>
      </div>
      {productos.length > 0 && (
        <>
          <div className="buscador">
            <label htmlFor="buscar-producto">Buscar un producto o cultivo</label>
            <input id="buscar-producto" type="search" value={busqueda} placeholder="Por ejemplo: papa"
              onChange={(e) => { setBusqueda(e.target.value); setTodos(false); }} />
            <p role="status">{encontrados.length ? `${visibles.length} de ${plural(encontrados.length, "producto", "productos")}` : `No hay productos que coincidan con «${busqueda.trim()}».`}</p>
          </div>
          {encontrados.length > 0 && (
            <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla de precios mayoristas">
              <table className="data-table compact tabla-justa de-nombres">
                <thead><tr><th scope="col">Producto</th><th scope="col">Precio promedio</th><th scope="col">Mínimo – máximo</th><th scope="col">Centrales</th></tr></thead>
                <tbody>
                  {visibles.map((p) => (
                    <tr key={p.producto}>
                      <th scope="row">{p.producto}</th>
                      <td className="num"><strong>{cop(p.promedio)}</strong></td>
                      <td className="num">{p.centrales > 1 ? `${cop(p.minimo)} – ${cop(p.maximo)}` : "—"}</td>
                      <td className="num">{p.centrales}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {encontrados.length > VISIBLES && (
            <button type="button" className="btn-link ver-mas" aria-expanded={todos} onClick={() => setTodos(!todos)}>
              {todos ? "Ver menos" : `Ver los ${encontrados.length} productos`}
            </button>
          )}
        </>
      )}
      <div className="card-body"><Source>SIPSA, DANE</Source></div>
    </div>
  );
}

export default function PreciosInsumos() {
  const [grupo, setGrupo] = useState(GRUPOS[0]);
  const consulta = useConsulta("/api/economia");
  if (!consulta.datos) return <Estado consulta={consulta} cargando="Cargando precios…" fallo="Los precios no están disponibles." />;

  const { indice, insumos, mayoristas } = consulta.datos;
  const serie = indice.filter((d) => d.fertilizantes != null || d.agroquimicos != null);
  const resumen = resumenDe(serie);
  const delGrupo = insumos.filter((i) => i.grupo === grupo);

  return (
    <div className="fade-in">
      <div className="card">
        <div className="card-head">
          <div>
            <h2>¿Cómo cambia el precio de los insumos?</h2>
            <p className="panel-sub">
              Índice de precios de insumos agrícolas: muestra cuánto cambia el precio frente a enero de 2021, que vale 100. No es el precio en pesos.
            </p>
          </div>
          <Link href="/precios/insumos" className="link-arrow small">Ver precios en pesos <Icon.arrow className="arrow" /></Link>
        </div>
        <div className="card-body">
          {resumen && (
            <div className="kpi-row">
              <div className="kpi">
                <div className="v">{fmtNum(resumen.ultimo.fertilizantes, 0)}</div>
                <div className="l">Índice de fertilizantes en {mesDe(resumen.ultimo.anio, resumen.ultimo.mes)}</div>
              </div>
              {resumen.base && (
                <div className="kpi">
                  <div className="v">{cambio(resumen.ultimo.fertilizantes, resumen.base.v)}</div>
                  <div className="l">Ese mes frente al promedio de {resumen.base.anio}</div>
                </div>
              )}
              {resumen.base && resumen.pico !== resumen.base && (
                <div className="kpi">
                  <div className="v">{cambio(resumen.pico.v, resumen.base.v)}</div>
                  <div className="l">Promedio de {resumen.pico.anio}, el año más caro, frente al de {resumen.base.anio}</div>
                </div>
              )}
            </div>
          )}
          {/* Con menos de dos meses no hay línea que dibujar. */}
          {serie.length > 1
            ? <IndiceChart serie={serie} />
            : <p className="panel-empty">Todavía no hay suficientes meses del índice para dibujar la gráfica.</p>}
          <div className="chip-row spaced" role="group" aria-label="Grupo de insumos">
            {GRUPOS.map((g) => (
              <button key={g} type="button" aria-pressed={g === grupo} className={`chip ${g === grupo ? "active" : ""}`} onClick={() => setGrupo(g)}>{g}</button>
            ))}
          </div>
          <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla de insumos">
            <table className="data-table compact tabla-justa de-nombres">
              <thead><tr><th scope="col">Insumo</th><th scope="col">Último índice</th><th scope="col">Cambio en 12&nbsp;meses</th><th scope="col">Frente a su máximo</th></tr></thead>
              <tbody>
                {!delGrupo.length && <tr><td colSpan={4} className="vacia">No hay {grupo.toLowerCase()} con datos cargados.</td></tr>}
                {delGrupo.map((i) => (
                  <tr key={i.clave}>
                    <th scope="row">{cifrasEnteras(i.nombre)}</th>
                    <td className="num">{fmtNum(i.actual)}</td>
                    <td className={`num ${i.cambio_12m > 0 ? "neg" : i.cambio_12m < 0 ? "pos" : ""}`}>
                      {i.cambio_12m == null ? "—" : `${signed(i.cambio_12m)}\u00a0%`}
                    </td>
                    <td className="num">{i.desde_maximo == null ? "—" : i.desde_maximo === 0 ? "En su máximo" : `${signed(i.desde_maximo)}\u00a0%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Source>Índice de precios de insumos agrícolas (IPIA), UPRA&nbsp;· datos.gov.co</Source>
        </div>
      </div>

      <Mayoristas {...mayoristas} />
    </div>
  );
}
