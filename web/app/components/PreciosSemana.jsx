"use client";
import Link from "next/link";
import { Icon } from "./icons";
import { Movimientos } from "./InformePrecios";
import { fechaDe } from "./lecturas";
import { Boletin } from "./precios";
import { Estado, Source } from "./ui";
import useConsulta from "./useConsulta";

const VISIBLES = 3;

/* Un producto que cambia en todo el país llenaría la lista: de cada uno queda el mercado donde más cambió. */
const unoPorProducto = (cambios) => cambios.filter((c, i) => cambios.findIndex((x) => x.producto.nombre === c.producto.nombre) === i);

/* Lo que más cambió de precio en la última semana, en Inicio. Es un complemento: si no hay precios o fallan, no aparece. */
export default function PreciosSemana() {
  const consulta = useConsulta("/api/precios/informe");
  const { informe, actualizacion } = consulta.datos ?? {};
  const { subidas = [], bajadas = [] } = informe?.semana ?? {};
  if (consulta.error || (consulta.datos && !subidas.length && !bajadas.length)) return null;
  return (
    <section className="section-tight precios-semana" aria-labelledby="precios-semana">
      <div className="container">
        <div className="card">
          <div className="card-head">
            <div>
              <h2 id="precios-semana">Los precios que más cambiaron en la semana</h2>
              <p className="panel-sub">
                Precio por kilo en las centrales mayoristas{informe && `, entre los mercados que reportaron el ${fechaDe(informe.fecha)}`}. No es el que recibe quien produce. De cada producto sale el mercado donde más cambió.
              </p>
            </div>
            <Link href="/precios" className="link-arrow small">Ver todos los precios <Icon.arrow className="arrow" /></Link>
          </div>
          <div className="card-body">
            {!informe && <Estado consulta={consulta} cargando="Cargando los precios…" />}
            {informe && (
              <>
                <Boletin actualizacion={actualizacion} />
                <div className="movimientos-grid">
                  <Movimientos titulo="Subieron" vacio="Ningún precio subió." cambios={unoPorProducto(subidas)} visibles={VISIBLES} />
                  <Movimientos titulo="Bajaron" vacio="Ningún precio bajó." cambios={unoPorProducto(bajadas)} visibles={VISIBLES} />
                </div>
              </>
            )}
            <Source>SIPSA, DANE · cálculos de Alpa</Source>
          </div>
        </div>
      </div>
    </section>
  );
}
