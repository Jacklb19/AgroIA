"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Barra, Cifra } from "./Barra";
import { Icon } from "./icons";
import { plural } from "./lecturas";
import { cultivoVisual } from "@/lib/cultivos";
import { fmtNum } from "@/lib/format";

export const MEDIDAS = {
  area: { nombre: "Por área", campo: "area_ha", lugar: "lugar_area", unidad: "ha" },
  toneladas: { nombre: "Por toneladas", campo: "toneladas", lugar: "lugar_toneladas", unidad: "t" },
};
export const PRODUCTOS = 6;

/* Los primeros productos de un departamento con esa medida, del mayor al menor. */
export const losPrimeros = ({ principales }, medida) => principales.filter((c) => c[MEDIDAS[medida].lugar] <= PRODUCTOS).sort((a, b) => a[MEDIDAS[medida].lugar] - b[MEDIDAS[medida].lugar]);

const entera = (v) => fmtNum(v, 0);

/* Una columna de fichas a un lado del mapa. Entran desde ese lado, una tras otra, y al cambiar de medida se reacomodan. */
export default function ProductosDepartamento({ departamento, medida, productos, mayor, lado, desde = 0 }) {
  const { campo, unidad } = MEDIDAS[medida], x = lado === "izquierda" ? -44 : 44;
  return (
    <ol className={`productos ${lado}`} start={desde + 1} aria-label={`Lo que más se cosecha en ${departamento.nombre}${desde ? ", continuación" : ""}`}>
      <AnimatePresence mode="popLayout">
        {productos.map((c, i) => {
          const { foto, color } = cultivoVisual(c.nombre), Caja = c.con_pronostico ? Link : "div";
          return (
            <motion.li key={`${departamento.id}-${c.id}`} layout initial={{ opacity: 0, x, scale: 0.94 }} animate={{ opacity: 1, x: 0, scale: 1, transition: { delay: 0.35 + i * 0.08, type: "spring", stiffness: 210, damping: 26 } }}
              exit={{ opacity: 0, x: x / 2, scale: 0.96, transition: { duration: 0.2 } }} transition={{ layout: { type: "spring", stiffness: 260, damping: 30 } }}>
              <Caja className="producto" style={{ "--color": color ?? "var(--brote)" }} {...(c.con_pronostico && { prefetch: false, href: `/prioridades?departamento=${departamento.id}&cultivo=${c.id}` })}>
                <span className="producto-foto">{foto ? <img src={foto} alt="" width="104" height="104" onLoad={(e) => { e.currentTarget.dataset.lista = "si"; }} /> : <Icon.sprout size={40} />}</span>
                <span className="producto-datos">
                  <strong>{c.nombre}</strong>
                  <span className="producto-cifra"><Cifra valor={c[campo]} formato={entera} />&nbsp;{unidad}</span>
                  <Barra parte={c[campo] / mayor} color={color ?? undefined} turno={i} />
                  <small>{plural(c.municipios, "municipio", "municipios")} {c.con_pronostico > 0 && <Icon.arrow className="arrow" size={14} />}</small>
                  {c.con_pronostico > 0 && <span className="solo-lector">Ver sus pronósticos en {departamento.nombre}</span>}
                </span>
              </Caja>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}
