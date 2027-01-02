"use client";
import LluviaEnso from "./charts/LluviaEnso";
import { CITA, DOCS_URL, FOTOS, LIMITACIONES, REPO_URL, TRABAJO_FUTURO } from "./contenido";
import { Icon } from "./icons";
import { aniosDePrueba, balance, cifrasEnteras, coberturaPorAnio, comparacion, enLista, entrenadoHasta, fechaDe, lecturaLluvia, numero, periodoLegible, plural, sobreRepetidas } from "./lecturas";
import Termino from "./Termino";
import Indice from "./Indice";
import { Estado, Cabeza, SectionHead } from "./ui";
import useConsulta from "./useConsulta";
import { fmtCompact, fmtNum } from "@/lib/format";
import { GLOSARIO } from "@/lib/glosario";
import { labelFeature } from "@/lib/labels";
import { SIN_CONCLUIR } from "@/lib/lluvia";
import lluvia from "@/public/lluvia_enso.json";

/* Los años salen de las métricas del modelo; si faltan, el texto se lee igual sin ellos. */
const proceso = ([desde, hasta], prueba) => [
  {
    titulo: "Reunimos",
    texto: `Producción agrícola oficial${desde ? ` de ${desde} a ${hasta}` : ""} (Evaluaciones Agropecuarias Municipales), clima (IDEAM, NASA POWER y CHIRPS), aptitud del suelo y precios de insumos (UPRA), precios mayoristas (DANE) y el índice de El\u00a0Niño / La\u00a0Niña (NOAA).`,
  },
  {
    titulo: "Limpiamos y unimos",
    texto: <>Cada registro se asocia a su municipio con el código oficial <Termino id="divipola" />. El rendimiento se calcula como producción ÷ área cosechada y se descartan valores imposibles.</>,
  },
  {
    titulo: "Entrenamos el modelo",
    texto: "XGBoost parte del último rendimiento registrado en cada municipio y aprende cuánto suele cambiar según el cultivo, la región, el suelo y el área. El\u00a0Niño y La\u00a0Niña se calculan aparte, como escenarios.",
  },
  {
    titulo: "Validamos",
    texto: `Para ${prueba.length ? enLista(prueba) : "cada año de prueba"}, el modelo se entrena solo con los años anteriores y se compara con lo que realmente pasó. No es una prueba completamente ciega: esos resultados estaban a la vista mientras se comparaban diseños.`,
  },
];

const VARIABLES = [
  { t: "Historia del municipio", d: "Rendimiento de los años anteriores, su promedio y cuánto ha variado." },
  { t: "Cultivo y región", d: "Cómo le va al cultivo en el país y en el departamento, y dónde queda el municipio." },
  { t: "Suelo", d: "Aptitud del suelo para el cultivo según la UPRA." },
  { t: "Clima habitual", d: "Lluvia y temperatura normales del municipio, no las de la próxima temporada." },
  { t: "El\u00a0Niño / La\u00a0Niña", d: "No entra en el pronóstico central: se suma aparte el efecto que tuvo en las cosechas registradas." },
  { t: "Escala de producción", d: "Área cosechada del último año registrado." },
];

/* Aciertos del rango en cada año de prueba, si la versión del modelo los midió. */
function PorAnio({ cobertura: { filas, texto } }) {
  const pct = (v) => (v == null ? "—" : `${numero(v * 100)}\u00a0%`);
  return (
    <>
      <h4 className="mini-title spaced">Aciertos del rango por año</h4>
      <div className="table-scroll" tabIndex={0} role="group" aria-label="Aciertos del rango por año">
        <table className="data-table compact">
          <thead><tr><th scope="col">Año</th><th scope="col">Todas las cifras</th><th scope="col">Solo las que cambiaron</th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={`${f.horizonte}-${f.anio}`}><th scope="row">{f.anio}{f.horizonte > 1 && ", a dos años"}</th><td className="num">{pct(f.cobertura)}</td><td className="num">{pct(f.cobertura_actualizadas)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {texto && <p className="fine-print">{texto}</p>}
    </>
  );
}

function Precision({ consulta }) {
  if (!consulta.datos) return <Estado consulta={consulta} cargando="Cargando métricas del modelo…" fallo="Las métricas no están disponibles." />;
  const { metricas, version, anios: pronosticados } = consulta.datos, hasta = entrenadoHasta(consulta.datos);
  const m = metricas?.modelo;
  if (!m) return <p className="panel-empty">Todavía no hay un modelo entrenado con métricas en la base de datos.</p>;
  const siguiente = pronosticados.find((a) => a.anio > hasta)?.anio, lejano = pronosticados.find((a) => a.anio === hasta + 2)?.anio;
  const { modelo: dos, cobertura_rango_90: coberturaDos } = metricas.a_dos_anios ?? {};
  const grupos = comparacion(metricas);
  const anios = aniosDePrueba(metricas);
  const cambiaron = metricas.actualizadas?.modelo;
  const cobertura = coberturaPorAnio(metricas);
  const entrenado = fechaDe(String(version.fecha).slice(0, 10));
  return (
    <>
      <div className="metric-tiles">
        <div className="metric-tile">
          <div className="v">{numero(metricas.cobertura_rango_90 * 100)}&nbsp;%</div><div className="l">Aciertos del rango, a un año</div>
          <p>
            Veces que el valor real cayó dentro del rango estimado. Se busca el 90&nbsp;%.
            {coberturaDos != null && ` A dos años${lejano ? `, como el pronóstico de ${lejano}` : ""}, fueron el ${numero(coberturaDos * 100)}\u00a0%.`}
          </p>
        </div>
        <div className="metric-tile">
          <div className="v">{fmtNum((cambiaron ?? m).error_relativo_mediano * 100, 1)}&nbsp;%</div><div className="l">Error típico, a un año</div>
          <p>
            En la mitad de los casos{cambiaron && " en que la cifra cambió"}, el pronóstico se desvió menos que esto del valor real.
            {dos && ` A dos años, el error medio pasa de ${fmtNum(m.mae, 2)} a ${fmtNum(dos.mae, 2)}\u00a0t/ha.`}
          </p>
        </div>
        <div className="metric-tile">
          <div className="v">{fmtNum(m.r2, 2)}</div><div className="l">R², a un año</div>
          <p>
            El modelo explica el {fmtNum(m.r2 * 100, 0)}&nbsp;% de las diferencias de rendimiento entre municipios y cultivos
            {dos && `; a dos años, el ${fmtNum(dos.r2 * 100, 0)}\u00a0%`}. Es alto en parte porque cada cultivo tiene su propia escala.
          </p>
        </div>
      </div>
      <div className="model-grid">
        {grupos.length > 0 && (
          <div className="table-scroll" tabIndex={0} role="group" aria-label="Comparación con métodos simples">
            <table className="data-table compact">
              <thead><tr><th scope="col">Método</th><th scope="col"><Termino id="error_medio">Error medio (t/ha)</Termino></th><th scope="col"><Termino id="rmse">Error grande, RMSE (t/ha)</Termino></th></tr></thead>
              {grupos.map((g) => (
                <tbody key={g.titulo}>
                  <tr className="grupo"><th scope="rowgroup" colSpan={3}>{g.titulo}&nbsp;· {plural(g.n, "caso", "casos")}</th></tr>
                  {g.filas.map((f) => (
                    <tr key={f.metodo} className={f.propio ? "current" : ""}>
                      <th scope="row">{f.metodo}</th>
                      <td className="num">{fmtNum(f.mae, 2)}</td>
                      <td className="num">{fmtNum(f.rmse, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
        <div>
          {cobertura && <PorAnio cobertura={cobertura} />}
          <p className="fine-print">
            {anios.length > 0 && `Medido con cosechas de ${enLista(anios)}, después de entrenar solo con los años anteriores. Esos resultados estaban a la vista mientras se comparaban diseños, así que no es una prueba completamente ciega. `}
            {siguiente && `La primera será la EVA de ${siguiente}: el pronóstico ya quedó emitido, con su fecha de corte. `}
            {grupos.length > 0 && `${balance(grupos[0])} ${sobreRepetidas(metricas)} `}
            Lo que agrega el modelo es un rango con aciertos medidos, algo que repetir la cifra no da.
            Versión {version.id}{entrenado && `, entrenada el ${entrenado}`}.
          </p>
        </div>
      </div>
    </>
  );
}

/* Registros cargados de una fuente. `filas` es null cuando la base no responde: no se sabe, que no es lo mismo que cero. */
function Carga({ fuente: { filas, periodo } }) {
  if (filas == null) return <span className="status off">Sin conexión con la base</span>;
  if (!filas) return <span className="status off">Sin cargar</span>;
  return <><span className="status ok">{fmtCompact(filas)} {filas === 1 ? "registro" : "registros"}</span>{periodo && <span className="status-periodo">{periodoLegible(periodo)}</span>}</>;
}

/* Las partes de la página, para saltar a cada una. */
const PARTES = [["precision", "Qué tan preciso es"], ["evidencia", "El\u00a0Niño y La\u00a0Niña"], ["fuentes", "Fuentes"], ["limites", "Límites"], ["relieve", "Relieve y fotos"], ["glosario", "Glosario"]];

export default function PageMetodologia() {
  const catalogo = useConsulta("/api/catalogo");
  const calidad = useConsulta("/api/calidad");
  const modelo = useConsulta("/api/modelo");

  const { metricas, modelo_alertas: alertas } = modelo.datos ?? {};
  const importancia = (metricas?.importancia ?? []).slice(0, 3).map((f) => labelFeature(f.feature)).map((t) => t[0].toLowerCase() + t.slice(1));
  const fuentes = [...(catalogo.datos ?? [])].sort((a, b) => (b.filas > 0) - (a.filas > 0));
  const cargadas = fuentes.filter((f) => f.filas > 0).length;
  const reportes = calidad.datos?.reportes ?? [];
  const { periodo, mayor, dudosas } = lecturaLluvia(lluvia);

  return (
    <>
      {/* ── Proceso ──────────────────────────────────────────── */}
      <div className="container page-top">
        <Cabeza foto="palmas" title="Del dato público al pronóstico">
          Todo el proceso es público y reproducible: las fuentes, el código y las métricas se pueden auditar.
        </Cabeza>
      </div>
      <Indice partes={PARTES} />
      <section className="section">
        <div className="container">
          <ol className="process">
            {proceso(metricas?.anios_datos ?? [], aniosDePrueba(metricas)).map((p) => <li key={p.titulo}><h2>{p.titulo}</h2><p>{p.texto}</p></li>)}
          </ol>
        </div>
      </section>

      {/* ── El modelo ────────────────────────────────────────── */}
      <section className="section section-gray">
        <div className="container">
          <SectionHead title="Qué predice y qué tan bien lo hace">
            El modelo estima el rendimiento, en toneladas por hectárea, de un cultivo en un municipio para cada uno de los
            próximos años, con un rango estimado y los factores que más movieron el resultado.
          </SectionHead>

          <div className="model-bloques">
            <div>
              <h3 className="sub-title">Qué información usa</h3>
              <dl className="var-grid">{VARIABLES.map((v) => <div key={v.t}><dt>{v.t}</dt><dd>{v.d}</dd></div>)}</dl>
              <p className="callout">
                <Icon.info size={16} />
                <span>
                  {importancia.length > 0 && <>Lo que más pesa en el modelo actual: <strong>{enLista(importancia)}</strong>. </>}
                  Cada pronóstico muestra cuánto sumó o restó cada factor (contribuciones del propio modelo, equivalentes a SHAP), en
                  el panel “Por qué este resultado” de Predicción.
                </span>
              </p>
            </div>

            <div id="precision">
              <h3 className="sub-title">Qué tan preciso es</h3>
              <Precision consulta={modelo} />
            </div>
          </div>
        </div>
      </section>

      {/* ── Lluvia y El Niño ─────────────────────────────────── */}
      <section id="evidencia" className="section">
        <div className="container">
          <SectionHead title="Cuánto cambia la lluvia con El&nbsp;Niño y La&nbsp;Niña">
            {mayor} {dudosas}
          </SectionHead>
          <div className="lluvia-grid">
            <div>
              <h3 className="sub-title">Cómo lo medimos</h3>
              <p className="body-text">
                Sumamos la lluvia de los municipios de cada región en los meses de cada fase, de {periodo}, y la comparamos con la
                normal de esos mismos meses. Cada departamento se asigna completo a una región, aunque parte de su territorio
                quede en otra.
              </p>
              <h3 className="sub-title spaced">Qué indica el valor p</h3>
              <p className="body-text">
                Qué tan seguido saldría una diferencia así entre El&nbsp;Niño y La&nbsp;Niña si las fases hubieran ocurrido en otras fechas.
                Por debajo de {fmtNum(SIN_CONCLUIR, 2)} es difícil que sea casualidad. La cuenta respeta que un episodio dura muchos
                meses y que a los municipios vecinos les llueve parecido.
              </p>
              <h3 className="sub-title spaced">Qué pasa con las cosechas</h3>
              <p className="body-text">
                En los rendimientos reportados el efecto casi no se ve. Hay pocos años de cosechas y muchas cifras se repiten, así
                que El&nbsp;Niño y La&nbsp;Niña solo aparecen como escenarios.
              </p>
            </div>
            <LluviaEnso />
          </div>
        </div>
      </section>

      {/* ── Fuentes ──────────────────────────────────────────── */}
      <section id="fuentes" className="section section-gray">
        <div className="container">
          <SectionHead title="Datos abiertos que usa la plataforma">
            {cargadas > 0 && `${cargadas} de ${fuentes.length} fuentes tienen datos cargados en la base de datos.`}
          </SectionHead>
          {!catalogo.datos && <Estado consulta={catalogo} cargando="Cargando fuentes…" fallo="No pudimos cargar la lista de fuentes." />}
          {catalogo.datos && (
            <div className="card">
              <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla de fuentes">
                <table role="table" className="data-table fichas">
                  <thead role="rowgroup">
                    <tr role="row">{["Conjunto de datos", "Entidad", "Estado", "Enlace"].map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}</tr>
                  </thead>
                  <tbody role="rowgroup">
                    {fuentes.map((f) => (
                      <tr key={f.id} role="row">
                        <th role="rowheader" scope="row">{cifrasEnteras(f.titulo)}</th>
                        <td role="cell" className="ancha">{f.entidad}</td>
                        <td role="cell" className="doble"><Carga fuente={f} /></td>
                        <td role="cell">
                          {/^https?:\/\//.test(f.uri)
                            ? <a href={f.uri} target="_blank" rel="noopener noreferrer" className="ext-link" aria-label={`Ver fuente: ${f.titulo}`}>Ver fuente <Icon.external /></a>
                            : <span className="muted">Sin enlace público</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="fine-print">
            El clima de cada municipio es una estimación en su cabecera: la lluvia combina satélite y estaciones, y la temperatura
            ajusta por altitud las estaciones cercanas del IDEAM. Ningún dato es simulado. Cómo citar las fuentes: {CITA}
          </p>
        </div>
      </section>

      {/* ── Limitaciones y transparencia ─────────────────────── */}
      <section id="limites" className="section">
        <div className="container">
          <SectionHead title="Lo que el modelo no puede ver">
            Conocer los límites es parte de usar bien la herramienta. Estas son las principales y lo que planeamos para superarlas.
          </SectionHead>
          <div className="limits-grid">
            <div className="limits-list">
              {LIMITACIONES.map((l) => (
                <div key={l.titulo} className="limit-item">
                  <Icon.alert size={16} />
                  <div><strong>{l.titulo}</strong><p>{l.texto}</p></div>
                </div>
              ))}
            </div>
            <div>
              <div className="future-card">
                <h3><Icon.sparkles size={16} /> Próximos pasos</h3>
                <ul>{TRABAJO_FUTURO.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
              <div className="transp-card">
                <h3><Icon.shield size={16} /> Transparencia</h3>
                <p>
                  Al revisar los datos encontramos que el cargue original inflaba el rendimiento de parte de los registros:
                  sumaba el de los dos semestres y, en algunos años, recortaba el área cosechada. Lo corregimos y volvimos a cargar
                  los datos: el rendimiento es producción ÷ área cosechada, sin recortes.
                </p>
                {alertas?.exactitud != null && (
                  <p>
                    El modelo de alertas climáticas por municipio es experimental (exactitud {fmtNum(alertas.exactitud * 100, 0)}&nbsp;%) y no se usa
                    en los pronósticos.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── El relieve de Inicio y las fotos ─────────────────── */}
      <section id="relieve" className="section section-gray">
        <div className="container">
          <SectionHead title="El relieve y las fotos">
            El mapa de Inicio se hizo con altitudes medidas por la NASA (SRTM) y los límites oficiales del DANE. Es una ilustración: no entra en el pronóstico.
          </SectionHead>
          <div className="lluvia-grid">
            <div>
              <h3 className="sub-title">Qué es exacto y qué no</h3>
              <p className="body-text">
                La altura está exagerada para que se vea: 15&nbsp;veces en el país y entre 4 y 15 en cada departamento. En tierra baja, el color del suelo
                sale de la lluvia habitual; con la altura pasa a páramo, roca y nieve. Los municipios van en su sitio y con el último dato disponible.
              </p>
              <h3 className="sub-title spaced">Las islas</h3>
              <p className="body-text">
                San Andrés y Providencia están a unos 700&nbsp;km de la costa. En el mapa van cerca y seis veces más grandes que el resto, con su
                contorno y su relieve reales.
              </p>
              <h3 className="sub-title spaced">Las imágenes hechas con inteligencia artificial</h3>
              <p className="body-text">
                El valle donde termina el recorrido de Inicio, que se hizo a partir de este relieve, y las figuras de productos y objetos: el maíz, el
                café, la canasta o el sombrero son ilustraciones, no fotos de una cosecha real.
              </p>
              <h3 className="sub-title spaced">De dónde salen los mapas</h3>
              <p className="body-text">
                Altitudes: <a href="https://www.opentopodata.org/datasets/srtm/" target="_blank" rel="noopener noreferrer" className="enlace-serie">SRTM de la NASA, por Open Topo Data</a>.
                Límites: <a href="https://data.humdata.org/dataset/cod-ab-col" target="_blank" rel="noopener noreferrer" className="enlace-serie">DANE, publicados por OCHA</a> con
                licencia <a href="https://creativecommons.org/licenses/by/3.0/igo/deed.es" target="_blank" rel="noopener noreferrer" className="enlace-serie">CC BY-IGO</a>. Están simplificados.
              </p>
            </div>
            <div>
              <h3 className="sub-title">Fotos</h3>
              <p className="body-text">
                Todas son de Neil Palmer para el Centro Internacional de Agricultura Tropical (CIAT), tomadas en Colombia. Están recortadas y se
                comparten con la misma licencia, <a href="https://creativecommons.org/licenses/by-sa/2.0/deed.es" target="_blank" rel="noopener noreferrer" className="enlace-serie">CC BY-SA 2.0</a>.
              </p>
              <ul className="creditos">
                {FOTOS.map(([donde, titulo, archivo]) => (
                  <li key={archivo}><a href={`https://commons.wikimedia.org/wiki/File:${archivo}`} target="_blank" rel="noopener noreferrer" className="enlace-serie">{titulo}</a> <span>{donde}</span></li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ── Sostenibilidad + detalle técnico ─────────────────── */}
      <section className="section">
        <div className="container">
          <SectionHead title="Hecho para durar más allá del equipo original" />
          <div className="grid-3">
            <div className="razon">
              <h3>Código público</h3>
              <p>El pipeline de datos, los modelos y esta web están en GitHub, todavía sin una licencia de uso. El pronóstico se reentrena con un solo comando.</p>
            </div>
            <div className="razon">
              <h3>Solo datos públicos</h3>
              <p>No depende de datos privados. Cualquier entidad puede descargarlos si cita las fuentes y respeta sus licencias.</p>
            </div>
            <div className="razon">
              <h3>Bajo costo de operación</h3>
              <p>El modelo se entrena en un computador común y la web corre en servicios pequeños en la nube.</p>
            </div>
          </div>

          <details id="glosario" className="dev-details">
            <summary><Icon.book size={16} /> Palabras que usamos <Icon.chevron className="chev" /></summary>
            <dl className="dev-body glosario">
              {Object.entries(GLOSARIO).map(([id, { termino, definicion }]) => <div key={id}><dt>{termino}</dt><dd>{definicion}</dd></div>)}
            </dl>
          </details>
          <details className="dev-details">
            <summary><Icon.code size={16} /> Detalles técnicos para desarrolladores <Icon.chevron className="chev" /></summary>
            <div className="dev-body">
              <div className="dev-grid">
                <div>
                  <h3>Arquitectura</h3>
                  <ul>
                    <li>Pipeline ETL en Python: extracción de datos.gov.co, DANE, NOAA, CHIRPS y NASA, limpieza y carga (<code>run_pipeline.py</code>).</li>
                    <li>PostgreSQL con esquema estrella: dimensiones de municipio, cultivo y tiempo; hechos de producción, clima, ENSO, suelo y precios.</li>
                    <li>Pronóstico: <code>models/train_pronostico.py</code> → XGBoost sobre el cambio logarítmico frente al último rendimiento (pérdida absoluta{metricas?.alpha != null && `, atenuación ${numero(metricas.alpha)}`}), validado con años posteriores a los de entrenamiento y con un rango del 90&nbsp;%.</li>
                    <li>Resultados en <code>pred_pronostico</code> (backtest y pronósticos por escenario) y métricas en <code>model_version</code>.</li>
                    <li>Web en Next.js; asistente con Claude o Groq y consultas SQL mediante herramientas.</li>
                  </ul>
                </div>
                <div>
                  <h3>Recursos</h3>
                  <ul className="dev-links">
                    <li><a href={REPO_URL} target="_blank" rel="noopener noreferrer"><Icon.github /> Repositorio en GitHub</a></li>
                    <li><a href={DOCS_URL} target="_blank" rel="noopener noreferrer"><Icon.book /> Documentación (diccionario de datos, arquitectura, validación)</a></li>
                    <li><a href="/api/openapi" target="_blank" rel="noopener noreferrer"><Icon.code /> API pública (OpenAPI 3.1)</a></li>
                  </ul>
                  <h3 className="spaced">Reproducir</h3>
                  <pre className="code-block">{`python -m load.migrate
python run_pipeline.py --once
python -m validate.lluvia_enso
cd web && npm ci && npm run dev`}</pre>
                </div>
              </div>

              {calidad.error && <Estado consulta={calidad} fallo="No pudimos cargar la calidad de las fuentes." />}
              {reportes.length > 0 && (
                <>
                  <h3 className="spaced">Calidad por fuente (última extracción)</h3>
                  <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla de calidad por fuente">
                    <table className="data-table compact">
                      <thead><tr>{["Fuente", "Filas", "Columnas", "Completitud media", "Duplicados", "Extraído"].map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
                      <tbody>
                        {reportes.map((c) => (
                          <tr key={c.fuente}>
                            <th scope="row"><code>{c.fuente}</code></th>
                            <td className="num">{fmtNum(c.filas, 0)}</td>
                            <td className="num">{fmtNum(c.columnas, 0)}</td>
                            <td className="num">{numero(c.completitud_media)}&nbsp;%</td>
                            <td className="num">{fmtNum(c.duplicados, 0)}</td>
                            <td className="num">{fechaDe(String(c.extraido_at).slice(0, 10)) ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </details>
        </div>
      </section>
    </>
  );
}
