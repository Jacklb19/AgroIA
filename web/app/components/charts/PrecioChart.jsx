"use client";
import { useState } from "react";
import { diaCorto, fechaCorta, mesDeIso } from "../lecturas";
import { TablaDatos } from "../ui";
import { escala } from "./SerieChart";
import useAncho from "./useAncho";
import { cop } from "@/lib/format";

const UN_DIA = 86_400_000;
/* Con más días que estos sin precio la línea se corta: unir los dos extremos inventaría lo que pasó entre ellos. Entre un precio
   diario y el siguiente, en 99,9 % de los casos pasan 21 días o menos. Los insumos se reportan mes de por medio: ahí, medio año. */
const HUECO_DIARIO = 21 * UN_DIA, HUECO_MENSUAL = 200 * UN_DIA;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const MES = (t) => fechaCorta(iso(t)).slice(2);     // «1 oct 2026» → «oct 2026»

/* Fechas del eje: cada tantas semanas, el primero de cada tantos meses o cada tantos años, lo más seguido que quepa. */
function marcas(desde, hasta, caben) {
  for (const semanas of [1, 2]) {
    const paso = semanas * 7 * UN_DIA;
    if ((hasta - desde) / paso <= caben) {
      return Array.from({ length: Math.floor((hasta - desde) / paso) + 1 }, (_, i) => hasta - i * paso).map((t) => ({ t, texto: diaCorto(iso(t)) }));
    }
  }
  for (const meses of [1, 2, 3, 6, 12, 24, 48]) {
    const lista = [];
    const inicio = new Date(desde);
    for (let m = inicio.getUTCFullYear() * 12; ; m += meses) {
      const t = Date.UTC(Math.floor(m / 12), m % 12);
      if (t > hasta) break;
      if (t >= desde) lista.push({ t, texto: meses >= 12 ? iso(t).slice(0, 4) : MES(t) });
    }
    if (lista.length <= caben) return lista;
  }
  return [];
}

/* Precio de un producto en un mercado: lo observado (línea continua) y el pronóstico (punteada) con su rango. Con
   `mensual`, el de un insumo en un departamento: un promedio por mes ({ fecha, precio, marcas }), sin rango ni pronóstico.
   Se recorre con el mouse, el dedo o las flechas del teclado. serie: [{ fecha, precio, minimo, maximo }];
   pronostico: [{ fecha, precio, low, high, sin_cambio }], con sin_cambio en los días que solo repiten el último precio. */
export default function PrecioChart({ titulo, serie, pronostico = [], mensual = false }) {
  const [ref, ancho] = useAncho(900);
  const [activo, setActivo] = useState(null);
  const puntos = [
    ...serie.map((s) => ({ ...s, t: Date.parse(s.fecha), rango: s.minimo != null && s.maximo != null && s.minimo !== s.maximo ? [s.minimo, s.maximo] : null })),
    ...pronostico.map((p) => ({ ...p, t: Date.parse(p.fecha), rango: p.low == null || p.high == null ? null : [p.low, p.high], pronostico: true })),
  ];
  if (puntos.length < 2) return <p className="chart-empty">Solo hay un precio{mensual ? "" : " en este periodo"}: no alcanza para dibujar la gráfica.</p>;

  const valores = puntos.flatMap((p) => (p.pronostico && p.rango ? [p.precio, ...p.rango] : [p.precio]));
  const alturas = escala(Math.min(...valores) * 0.98, Math.max(...valores) * 1.02);
  const w = ancho, h = ancho < 500 ? 250 : 320, pad = { l: Math.max(56, 14 + 8 * cop(alturas.at(-1)).length), r: 18, t: 22, b: 30 };
  const [minY, maxY] = [alturas[0], alturas.at(-1)], [desde, hasta] = [puntos[0].t, puntos.at(-1).t];
  const x = (t) => pad.l + ((t - desde) * (w - pad.l - pad.r)) / (hasta - desde);
  const y = (v) => pad.t + (1 - (v - minY) / (maxY - minY)) * (h - pad.t - pad.b);
  const cortada = (lista, i) => !i || lista[i].t - lista[i - 1].t > (mensual ? HUECO_MENSUAL : HUECO_DIARIO);
  const linea = (lista) => lista.map((p, i) => `${cortada(lista, i) ? "M" : "L"}${x(p.t).toFixed(1)} ${y(p.precio).toFixed(1)}`).join(" ");

  const observados = puntos.filter((p) => !p.pronostico), futuros = puntos.filter((p) => p.pronostico);
  const ultimo = observados.at(-1);
  const sueltos = observados.filter((_, i) => cortada(observados, i) && (i === observados.length - 1 || cortada(observados, i + 1)));
  const conHuecos = observados.some((_, i) => i && cortada(observados, i));
  const conRango = futuros.filter((p) => p.rango);
  const banda = [ultimo && [ultimo.t, ultimo.precio], ...conRango.map((p) => [p.t, p.rango[1]]), ...conRango.toReversed().map((p) => [p.t, p.rango[0]])]
    .filter(Boolean).map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  const cuando = mensual ? mesDeIso : fechaCorta;
  const decir = (p) => `${cuando(p.fecha)}: ${cop(p.precio)}${p.sin_cambio ? " si no cambia" : p.pronostico ? " esperado" : ""}${p.rango ? `, entre ${cop(p.rango[0])} y\u00a0${cop(p.rango[1])}` : ""}`;
  const alPuntero = (e) => {
    const t = desde + ((e.clientX - e.currentTarget.getBoundingClientRect().left - pad.l) * (hasta - desde)) / (w - pad.l - pad.r);
    setActivo(puntos.reduce((cerca, p, i) => (Math.abs(p.t - t) < Math.abs(puntos[cerca].t - t) ? i : cerca), 0));
  };
  const alTeclado = (e) => {
    const i = activo ?? puntos.length - 1;
    const destino = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: puntos.length - 1 }[e.key];
    if (destino !== undefined) { e.preventDefault(); setActivo(Math.max(0, Math.min(puntos.length - 1, destino))); }
    if (e.key === "Escape") setActivo(null);
  };
  const extremo = (q, i) => { const v = q.rango?.[i] ?? [q.minimo, q.maximo][i]; return v == null ? "Sin dato" : cop(v); };
  const p = puntos[Math.min(activo ?? -1, puntos.length - 1)];
  const actual = p ?? ultimo ?? puntos.at(-1);

  return (
    <div className="serie-chart precio-chart" ref={ref}>
      <div className="precio-lienzo" role="slider" tabIndex={0} aria-label={`Precio por ${mensual ? "mes" : "día"} de ${titulo}. Usa las flechas para recorrerlo.`}
        aria-valuemin={0} aria-valuemax={puntos.length - 1} aria-valuenow={puntos.indexOf(actual)} aria-valuetext={decir(actual)}
        onPointerMove={alPuntero} onPointerDown={alPuntero} onPointerLeave={(e) => e.pointerType === "mouse" && setActivo(null)}
        onKeyDown={alTeclado} onBlur={() => setActivo(null)}>
        <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
          {alturas.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} stroke="var(--linea)" />
              <text x={pad.l - 8} y={y(v) + 3.5} fill="var(--tinta-suave)" textAnchor="end">{cop(v)}</text>
            </g>
          ))}
          {marcas(desde, hasta, Math.max(2, Math.floor((w - pad.l) / 78))).map((m) => (
            <text key={m.t} x={Math.max(pad.l, Math.min(x(m.t), w - 24))} y={h - 9} fill="var(--tinta-suave)" textAnchor="middle">{m.texto}</text>
          ))}
          {conRango.length > 0 && <polygon points={banda} fill="var(--aviso-vivo)" opacity="0.13" />}
          {futuros.length > 0 && <path d={linea([ultimo, ...futuros].filter(Boolean))} stroke="var(--aviso-vivo)" strokeWidth="2" strokeDasharray="5 4" fill="none" />}
          <path d={linea(observados)} stroke="var(--hoja)" strokeWidth="2" fill="none" strokeLinejoin="round" />
          {p && <line x1={x(p.t)} x2={x(p.t)} y1={pad.t} y2={h - pad.b} stroke="var(--contorno)" />}
          {[...sueltos, ultimo, p].filter(Boolean).map((q, i) => (
            <circle key={i} cx={x(q.t)} cy={y(q.precio)} r="4.5" fill={q.pronostico ? "var(--aviso-vivo)" : "var(--hoja)"} stroke="var(--tarjeta)" strokeWidth="2" />
          ))}
        </svg>
        {p && (
          <div className={`precio-lectura ${x(p.t) > w / 2 ? "izquierda" : ""}`} style={{ left: x(p.t) }} aria-hidden="true">
            <strong>{cop(p.precio)}</strong>
            <span>{cuando(p.fecha)}{p.pronostico && (p.sin_cambio ? "\u00a0· si no cambia" : "\u00a0· pronóstico")}</span>
            {p.rango && <span>entre {cop(p.rango[0])} y&nbsp;{cop(p.rango[1])}</span>}
          </div>
        )}
      </div>
      {futuros.length > 0 && (
        <div className="chart-legend">
          <span><i className="lg-real" /> Precio reportado</span>
          <span><i className="lg-futuro" /> {futuros.every((f) => f.sin_cambio) ? "Si el precio no cambia" : "Pronóstico"}</span>
          <span><i className="lg-rango" /> Rango esperado</span>
        </div>
      )}
      {conHuecos && <p className="panel-foot">La línea se corta donde pasaron más de {mensual ? "seis meses" : "tres semanas"} sin precio.</p>}
      {mensual
        ? <TablaDatos titulo={`Precio de ${titulo} por mes`} columnas={["Mes", "Precio", "Precios promediados"]}
            filas={puntos.toReversed().map((q) => [mesDeIso(q.fecha), cop(q.precio), q.marcas])} />
        : <TablaDatos titulo={`Precio por kilo de ${titulo}`} columnas={["Fecha", "Precio", "Mínimo", "Máximo", "Tipo"]}
            filas={puntos.toReversed().map((q) => [fechaCorta(q.fecha), cop(q.precio), extremo(q, 0), extremo(q, 1), q.sin_cambio ? "Repite el último precio" : q.pronostico ? "Pronóstico" : "Reportado"])} />}
    </div>
  );
}
