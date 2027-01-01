"use client";
import { TablaDatos } from "../ui";
import useAncho from "./useAncho";
import { fmtNum, tHa } from "@/lib/format";

/* Marcas "redondas" del eje Y (1, 2, 2,5 o 5 × 10^n). */
export function escala(min, max, n = 4) {
  const bruto = (max - min) / n || 1;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= bruto);
  const ini = Math.floor(min / paso) * paso;
  const out = [];
  for (let v = ini; v <= max + paso * 0.999; v += paso) out.push(+v.toFixed(6));
  return out;
}

/* Serie anual de rendimiento: real (línea continua), lo que el modelo habría
   predicho sin conocer ese año (puntos huecos) y pronóstico con su rango (banda). descartado es una cifra publicada que el
   modelo no usó: se dibuja aparte y no se une a la línea.
   titulo dice de qué es la serie; rows: [{ anio, real?, descartado?, backtest?, pronostico?, low?, high? }] */
export default function SerieChart({ titulo, rows, height, unidad = "t/ha" }) {
  const [ref, ancho] = useAncho();
  const data = rows.filter((r) => r.real != null || r.descartado != null || r.backtest != null || r.pronostico != null);
  if (data.length < 2) return <div className="chart-empty">No hay suficientes años para graficar.</div>;

  const w = ancho, h = height, pad = { l: 44, r: 16, t: 30, b: 30 };
  const vals = data.flatMap((d) => [d.real, d.descartado, d.backtest, d.pronostico, d.low, d.high]).filter((v) => v != null);
  const ticks = escala(Math.max(0, Math.min(...vals) * 0.9), Math.max(...vals) * 1.05);
  const minY = ticks[0], maxY = ticks[ticks.length - 1];
  const desde = data[0].anio, hasta = data.at(-1).anio;
  const x = (i) => pad.l + ((data[i].anio - desde) * (w - pad.l - pad.r)) / (hasta - desde);     // un año sin dato deja su hueco
  const y = (v) => pad.t + (1 - (v - minY) / (maxY - minY || 1)) * (h - pad.t - pad.b);
  const linea = (key) => {
    let d = "", pen = false;
    data.forEach((r, i) => {
      if (r[key] == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(r[key]).toFixed(1)} `;
      pen = true;
    });
    return d.trim();
  };

  const idxF = data.map((r, i) => (r.pronostico != null ? i : -1)).filter((i) => i >= 0);
  const lastReal = data.reduce((a, r, i) => (r.real != null ? i : a), -1);
  const banda = idxF.length
    ? idxF.map((i) => `${x(i)},${y(data[i].high)}`).join(" ") + " " +
      [...idxF].reverse().map((i) => `${x(i)},${y(data[i].low)}`).join(" ")
    : null;
  const unir = lastReal >= 0 && idxF.length ? `M${x(lastReal)} ${y(data[lastReal].real)} L${x(idxF[0])} ${y(data[idxF[0]].pronostico)}` : null;
  const decimales = Math.max(...ticks.map((v) => (String(v).split(".")[1] ?? "").length));     // los mismos en todo el eje
  const hayDescartadas = data.some((r) => r.descartado != null);

  return (
    <div className="serie-chart" ref={ref}>
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`Rendimiento por año de ${titulo}, de ${desde} a ${hasta}. Los valores están en la tabla siguiente.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} stroke="var(--linea)" strokeDasharray="2 4" />
            <text x={pad.l - 8} y={y(v) + 3} fill="var(--tinta-suave)" textAnchor="end">{fmtNum(v, decimales)}</text>
          </g>
        ))}
        {data.map((r, i) => (w > 420 || (hasta - r.anio) % 2 === 0) && (
          <text key={r.anio} x={x(i)} y={h - 9} fill={r.pronostico != null ? "var(--aviso)" : "var(--tinta-suave)"} textAnchor="middle" fontWeight={r.pronostico != null ? 600 : 400}>{r.anio}</text>
        ))}
        {banda && <polygon points={banda} fill="var(--aviso-vivo)" opacity="0.08" stroke="var(--aviso-vivo)" strokeOpacity="0.25" strokeDasharray="3 3" />}
        {unir && <path d={unir} stroke="var(--aviso-vivo)" strokeWidth="2" strokeDasharray="5 4" fill="none" />}
        <path d={linea("pronostico")} stroke="var(--aviso-vivo)" strokeWidth="2.2" strokeDasharray="5 4" fill="none" />
        <path d={linea("real")} stroke="var(--hoja)" strokeWidth="2.5" fill="none" strokeLinejoin="round" />
        {data.map((r, i) => (
          <g key={i}>
            {r.real != null && <circle cx={x(i)} cy={y(r.real)} r="3.6" fill="var(--hoja)" stroke="var(--tarjeta)" strokeWidth="1.2"><title>{`${r.anio}: real ${tHa(r.real)}\u00a0${unidad}`}</title></circle>}
            {r.descartado != null && <circle cx={x(i)} cy={y(r.descartado)} r="4.2" fill="var(--tarjeta)" stroke="var(--tinta-suave)" strokeWidth="2" strokeDasharray="2 2"><title>{`${r.anio}: ${tHa(r.descartado)}\u00a0${unidad}, cifra que el modelo no usó`}</title></circle>}
            {r.backtest != null && <circle cx={x(i)} cy={y(r.backtest)} r="4.2" fill="var(--tarjeta)" stroke="var(--atencion-viva)" strokeWidth="2"><title>{`${r.anio}: el modelo habría predicho ${tHa(r.backtest)}\u00a0${unidad}`}</title></circle>}
            {r.pronostico != null && <line x1={x(i)} x2={x(i)} y1={y(r.low)} y2={y(r.high)} stroke="var(--aviso-vivo)" strokeWidth="6" strokeLinecap="round" opacity="0.18" />}
            {r.pronostico != null && <circle cx={x(i)} cy={y(r.pronostico)} r="4" fill="var(--aviso-vivo)" stroke="var(--tarjeta)" strokeWidth="1.2"><title>{`${r.anio}: pronóstico ${tHa(r.pronostico)}\u00a0${unidad} (entre ${tHa(r.low)} y\u00a0${tHa(r.high)})`}</title></circle>}
          </g>
        ))}
      </svg>
      <div className="chart-legend">
        <span><i className="lg-real" /> Real</span>
        {hayDescartadas && <span><i className="lg-desc" /> Cifra que el modelo no usó</span>}
        {data.some((r) => r.backtest != null) && <span><i className="lg-back" /> Lo que el modelo habría predicho</span>}
        {idxF.length > 0 && <span><i className="lg-futuro" /> Pronóstico y rango estimado</span>}
      </div>
      <TablaDatos titulo={`Rendimiento por año de ${titulo} (${unidad})`}
        columnas={["Año", "Real", ...(hayDescartadas ? ["Sin usar"] : []), "Lo que el modelo habría predicho", "Pronóstico", "Rango estimado"]}
        filas={data.map((r) => [
          r.anio, ...[r.real, ...(hayDescartadas ? [r.descartado] : []), r.backtest, r.pronostico].map(tHa),
          r.pronostico != null ? `${tHa(r.low)} a ${tHa(r.high)}` : "—",
        ])} />
    </div>
  );
}
