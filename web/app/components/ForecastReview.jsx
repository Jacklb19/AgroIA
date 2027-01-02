import { Icon } from "./icons";
import { cifrasEnteras, fechaDe } from "./lecturas";
import Termino from "./Termino";
import { antiguedad, revisionDe } from "./revision";
import { tHa } from "@/lib/format";

/* Cada estado se distingue por texto, icono y borde, no solo por color. */
export const STATES = {
  revisar:       { label: "Priorizar revisión",       icon: Icon.alert },
  monitorear:    { label: "Monitorear",               icon: Icon.checkCircle },
  sin_evidencia: { label: "Sin evidencia suficiente", icon: Icon.info },
};

export default function ForecastReview({ evidence, priority }) {
  const { nivel, motivo } = revisionDe(evidence, priority);
  const state = STATES[nivel];

  return (
    <section className={`result-chart forecast-review ${nivel}`} aria-labelledby="forecast-review-title">
      <h3 id="forecast-review-title" className="mini-title">Revisión municipal</h3>
      <p className="forecast-review-status"><state.icon size={16} /> {state.label}</p>
      <p>{cifrasEnteras(motivo)}</p>

      {nivel === "sin_evidencia"
        ? <p className="forecast-review-note">El pronóstico se puede consultar, pero sin esos datos no le asignamos una prioridad.</p>
        : <Evidence evidence={evidence} priority={priority} />}
    </section>
  );
}

function Evidence({ evidence, priority }) {
  const years = antiguedad(evidence, priority);
  return (
    <>
      <dl className="forecast-review-details">
        <div>
          <dt><Termino id="referencia" /></dt>
          <dd>{tHa(priority.referencia_t_ha)}&nbsp;{evidence.unidad} en {priority.referencia_anio}</dd>
        </div>
        <div>
          <dt><Termino id="corte" /></dt>
          <dd><time dateTime={evidence.fecha_corte}>{fechaDe(evidence.fecha_corte)}</time></dd>
        </div>
        <div>
          <dt>Versión del modelo</dt>
          <dd>{evidence.version_modelo}</dd>
        </div>
      </dl>
      <p className="forecast-review-note">
        La referencia es el último rendimiento observado que el modelo aceptó, y {priority.referencia_anio} es el año de esa cosecha.
        {years > 2 && ` Es ${years}\u00a0años anterior al corte de los datos: compárala con cuidado, porque no hay cifras más recientes que el modelo haya podido usar.`}
      </p>

      <h4>Fuentes de evidencia</h4>
      <ul className="forecast-review-sources">
        {evidence.fuentes.map((source, index) => (
          <li key={`${source.referencia}-${index}`}>
            {/^https?:\/\//.test(source.referencia)
              ? <a href={source.referencia} target="_blank" rel="noopener noreferrer">{cifrasEnteras(source.nombre)}</a>
              : <><strong>{cifrasEnteras(source.nombre)}</strong> ({source.referencia})</>}
            {source.fecha_es_consulta ? ", consultada el " : ", disponible el "}
            <time dateTime={source.fecha_disponible}>{fechaDe(source.fecha_disponible)}</time>
          </li>
        ))}
      </ul>
      <p className="forecast-review-note">
        La prioridad ordena qué revisar primero. No es una alerta agronómica ni una recomendación, y la regla está
        pendiente de validar con un técnico.
      </p>
    </>
  );
}
