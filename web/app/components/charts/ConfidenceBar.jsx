"use client";
import { tHa } from "@/lib/format";
import useAncho from "./useAncho";

/* Barra del rango estimado: extremos (low/high) y valor central (mid). */
export default function ConfidenceBar({ low, mid, high, vmin, vmax }) {
  const [ref, w] = useAncho(360);
  const h = 64, pad = 18;
  const lo = vmin ?? low * 0.8, hi = vmax ?? high * 1.08;
  const scale = (v) => pad + ((v - lo) / (hi - lo || 1)) * (w - pad * 2);
  const xLow = scale(low), xMid = scale(mid), xHigh = scale(high);
  return (
    <div className="serie-chart" ref={ref}>
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h}
        role="img" aria-label={`Rango estimado entre ${tHa(low)} y ${tHa(high)}, valor esperado ${tHa(mid)}`}>
        <line x1={pad} x2={w - pad} y1={h / 2} y2={h / 2} stroke="var(--linea)" strokeWidth="1.5" />
        <rect x={xLow} y={h / 2 - 9} width={Math.max(2, xHigh - xLow)} height="18" fill="var(--hoja)" fillOpacity="0.22" rx="4" stroke="var(--hoja)" strokeOpacity="0.4" />
        <line x1={xLow} x2={xLow} y1={h / 2 - 12} y2={h / 2 + 12} stroke="var(--hoja)" strokeWidth="2" />
        <line x1={xHigh} x2={xHigh} y1={h / 2 - 12} y2={h / 2 + 12} stroke="var(--hoja)" strokeWidth="2" />
        <circle cx={xMid} cy={h / 2} r="7" fill="var(--hoja)" stroke="var(--tarjeta)" strokeWidth="2.5" />
        <text x={xLow} y={h / 2 - 17} textAnchor="middle" fill="var(--tinta-suave)">{tHa(low)}</text>
        <text x={xHigh} y={h / 2 - 17} textAnchor="middle" fill="var(--tinta-suave)">{tHa(high)}</text>
        <text x={xMid} y={h / 2 + 27} textAnchor="middle" fontWeight="600" fill="var(--tinta)">{tHa(mid)}</text>
      </svg>
    </div>
  );
}
