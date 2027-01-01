/* Íconos de Lucide con un nombre por su uso en Alpa. Todos aceptan `size` y cualquier propiedad de SVG; son decorativos: el texto va al lado. */
import {
  ArrowRight, BookOpen, Calendar, ChartColumn, Check, ChevronDown, CircleCheck, CloudRain, Code, Download, Droplet, ExternalLink, Info,
  Layers, Maximize, Menu, MessageCircle, Mic, Moon, Play, RotateCcw, Search, Send, ShieldCheck, Sparkles, Sprout, Square, Sun, Thermometer, TrendingDown,
  TrendingUp, TriangleAlert, Volume2, Wheat, Wind, X,
} from "lucide-react";

const icono = (Lucide, size = 16) => function Icono(props) { return <Lucide size={size} aria-hidden="true" {...props} />; };

/* Lucide no incluye marcas comerciales. */
function GitHub({ size = 16, ...resto }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...resto}>
      <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" />
    </svg>
  );
}

export const Icon = {
  alert: icono(TriangleAlert), arrow: icono(ArrowRight), barChart: icono(ChartColumn), book: icono(BookOpen), calendar: icono(Calendar), check: icono(Check),
  checkCircle: icono(CircleCheck), chevron: icono(ChevronDown), close: icono(X, 26), cloudRain: icono(CloudRain), code: icono(Code), download: icono(Download), drop: icono(Droplet), external: icono(ExternalLink), github: GitHub, info: icono(Info),
  layers: icono(Layers), maximize: icono(Maximize), menu: icono(Menu, 26), message: icono(MessageCircle), mic: icono(Mic, 18), moon: icono(Moon), play: icono(Play),
  refresh: icono(RotateCcw), search: icono(Search), send: icono(Send, 18), shield: icono(ShieldCheck), sparkles: icono(Sparkles), sprout: icono(Sprout),
  stop: icono(Square), sun: icono(Sun), thermo: icono(Thermometer), trend: icono(TrendingUp), trendDown: icono(TrendingDown), volume: icono(Volume2),
  wheat: icono(Wheat), wind: icono(Wind),
};
