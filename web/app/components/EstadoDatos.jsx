"use client";
import Link from "next/link";
import { Icon } from "./icons";
import { cifrasEnteras, enLista, fechaCorta, mesCorto, plural } from "./lecturas";
import { Estado } from "./ui";
import useConsulta from "./useConsulta";

const CADA = { diaria: "Cada día hábil", mensual: "Cada mes", anual: "Cada año", unica: "No se repite" };
const ORDEN = ["diaria", "mensual", "anual", "unica"];
const lugar = (f) => (f.estado === "atrasada" ? -1 : ORDEN.includes(f.frecuencia) ? ORDEN.indexOf(f.frecuencia) : ORDEN.length);

/* Hasta cuándo llega el dato, con el detalle que tiene esa fuente. */
function ultimoDato({ frecuencia, dato_hasta: hasta, periodo }) {
  if (!hasta) return periodo ?? "Sin fecha";
  if (frecuencia === "diaria") return fechaCorta(hasta);
  if (frecuencia === "mensual") return mesCorto(...hasta.split("-"));
  return frecuencia === "unica" ? periodo : hasta.slice(0, 4);
}

function Marca({ estado }) {
  if (estado === "al_dia") return <span className="marca-estado"><Icon.checkCircle size={15} /> Al día</span>;
  if (estado === "atrasada") return <span className="marca-estado atrasada"><Icon.alert size={15} /> Atrasada</span>;
  return <span className="muted">No aplica</span>;
}

function Lectura({ fuentes }) {
  const atrasadas = fuentes.filter((f) => f.estado === "atrasada"), alDia = fuentes.filter((f) => f.estado === "al_dia").length;
  if (atrasadas.length > 0) {
    return (
      <p className="prior-balance">
        <strong>{plural(atrasadas.length, "fuente está atrasada", "fuentes están atrasadas")}</strong>: {enLista(atrasadas.map((f) => cifrasEnteras(f.titulo)))}.
        Mira la fecha de esas cifras antes de decidir.
      </p>
    );
  }
  if (!alDia) return null;
  return (
    <p className="prior-balance">
      <strong>Todo está al día.</strong> {alDia === 1 ? "La fuente que se actualiza tiene" : `Las ${alDia} fuentes que se actualizan tienen`} el
      dato más reciente que se podía esperar.
    </p>
  );
}

/* De cuándo es cada fuente y si ya debería haber un dato más nuevo. */
export default function EstadoDatos() {
  const consulta = useConsulta("/api/estado");
  if (!consulta.datos) return <Estado consulta={consulta} cargando="Revisando las fuentes…" fallo="No pudimos revisar de cuándo son los datos." />;
  const fuentes = [...consulta.datos.fuentes].sort((a, b) => lugar(a) - lugar(b) || a.titulo.localeCompare(b.titulo, "es"));
  if (!fuentes.length) return <p className="panel-empty">Todavía no hay un registro de cuándo se cargó cada fuente.</p>;
  return (
    <div className="fade-in">
      <Lectura fuentes={fuentes} />
      <div className="card table-scroll">
        <table role="table" className="data-table compact fichas pares">
          <caption className="solo-lector">Último dato de cada fuente</caption>
          <thead role="rowgroup">
            <tr role="row">{["Fuente", "Último dato", "Se actualiza", "La consultamos", "Estado"].map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}</tr>
          </thead>
          <tbody role="rowgroup">
            {fuentes.map((f) => (
              <tr key={f.id} role="row">
                <th role="rowheader" scope="row">{cifrasEnteras(f.titulo)}<small>{f.entidad}</small></th>
                <td role="cell" data-th="Último dato">{ultimoDato(f)}</td>
                <td role="cell" data-th="Se actualiza">{CADA[f.frecuencia] ?? "Sin fecha fija"}</td>
                <td role="cell" data-th="La consultamos">{f.consultada ? fechaCorta(f.consultada) : "Sin registro"}</td>
                <td role="cell" data-th="Estado"><Marca estado={f.estado} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine-print">
        «Atrasada» quiere decir que ya debería haber un dato más nuevo: pasaron más de tres días hábiles sin precios de cada día,
        tres meses desde el último mes publicado o, con las cosechas, terminó septiembre sin las del año anterior. A veces la
        demora es de la entidad que publica. <Link href="/metodologia#fuentes">Ver el enlace de cada fuente</Link>
      </p>
    </div>
  );
}
