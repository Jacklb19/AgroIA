"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PrecioChart from "./charts/PrecioChart";
import { ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { cifrasEnteras, mesDeIso, plural } from "./lecturas";
import { Cambio, Comparacion, Recorte, rutaInsumo } from "./precios";
import { Filtro } from "./Selector";
import { Cabeza, Descarga, Estado, Source } from "./ui";
import useConsulta, { useAnterior } from "./useConsulta";
import useTitulo from "./useTitulo";
import { cop } from "@/lib/format";

const RECORDAR = { recordar: true };
const VOLVER = ["/precios/insumos", "Todos los insumos"];

/* `children` dice qué falta en el enlace. */
function SinSerie({ children }) {
  return (
    <>
      <Cabeza title="Precio de un insumo">
        {children} En la lista puedes buscar fertilizantes, agroquímicos, herramientas, jornales o arriendos y abrir la historia de su precio.
      </Cabeza>
      <Link href="/precios/insumos" className="btn-primary">Buscar un insumo <Icon.arrow className="arrow" /></Link>
    </>
  );
}

/* El insumo en el departamento elegido: su último precio, el cambio en un año y su historia. */
function EnDepartamento({ nombre, datos: { ultimo, serie, recorte_meses: recorte }, ruta, actualizando }) {
  const { departamento, mes, marcas, cambio_anual: anual } = ultimo;
  return (
    <>
      <div className="card precio-hoy">
        <div>
          <p className="precio-grande">{cop(ultimo.precio)}</p>
          <p className="body-text">{marcas > 1 ? `Promedio de ${marcas} precios` : "Un solo precio"} en {departamento.nombre}, {mesDeIso(mes)}</p>
        </div>
        <dl className="precio-cambios uno">
          <div>
            <dt>En un año</dt>
            <dd><Cambio cambio={anual} /><small>{anual ? `desde ${mesDeIso(anual.mes)}` : "No hay precio del mismo mes del año anterior"}</small></dd>
          </div>
        </dl>
      </div>
      <div className="card">
        <div className="card-head"><h2>Cómo ha cambiado en {departamento.nombre}</h2></div>
        <div className="card-body" aria-busy={actualizando}>
          <PrecioChart titulo={`${nombre} en ${departamento.nombre}`} serie={serie.map((s) => ({ ...s, fecha: `${s.mes}-01` }))} mensual />
          <div className="precio-pie">
            <p className="panel-foot">
              {plural(serie.length, "mes con precio", "meses con precio")}. Son pesos de cada mes, sin descontar la inflación. <Recorte meses={recorte} />
            </p>
            <Descarga href={`${ruta}&formato=csv`} />
          </div>
        </div>
      </div>
    </>
  );
}

function Serie({ insumo, departamento }) {
  const ruta = `/api/insumos/serie?${new URLSearchParams({ insumo, ...(departamento && { departamento }) })}`;
  const consulta = useConsulta(ruta, undefined, RECORDAR);
  const datos = useAnterior(consulta);
  useTitulo(datos?.insumo ? `${datos.insumo.nombre}${datos.ultimo ? ` en ${datos.ultimo.departamento.nombre}` : ""}` : "Precio de un insumo");
  if (!datos) {
    return (
      <>
        <Cabeza title="Precio de un insumo" volver={VOLVER}>Aquí verás su precio en cada departamento y cómo ha cambiado mes a mes, en pesos de cada mes y sin descontar la inflación.</Cabeza>
        <Estado consulta={consulta} cargando="Cargando el precio…" fallo="No pudimos cargar este insumo." />
      </>
    );
  }
  if (datos.sin_datos) return <SinSerie>No hay precios de ese insumo: el enlace puede estar incompleto o ser antiguo.</SinSerie>;

  const { insumo: { nombre, presentacion, tipo }, departamentos, ultimo, comparacion } = datos;
  const cuantos = plural(departamentos.length, "departamento", "departamentos");
  /* Un precio viejo no se compara con los de este mes: va al final. */
  const mesReciente = comparacion.map((c) => c.mes).sort().at(-1), deEseMes = comparacion.filter((c) => c.mes === mesReciente), viejos = comparacion.filter((c) => c.mes !== mesReciente);
  return (
    <>
      <Cabeza objeto="/objetos/insumos.webp" title={cifrasEnteras(nombre)} volver={VOLVER}>
        Precio promedio{presentacion && <> al por menor de la presentación de <strong>{cifrasEnteras(presentacion)}</strong></>}, en pesos, según lo que se reporta en cada departamento.
      </Cabeza>

      <div className="card prior-filtros insumo-depto">
        <Filtro id="is-depto" etiqueta="Departamento" todos="Elige un departamento" valor={departamento}
          opciones={departamentos.map((d) => [d.id, d.nombre])} onCambio={(id) => ponerDireccion({ insumo, departamento: id })} />
        <p className="field-hint" role="status">
          {!ultimo && (departamento && consulta.datos
            ? "Ese departamento no ha reportado este insumo. Elige otro de la lista."
            : `Hay precios de ${cuantos}. Elige uno para ver su historia.`)}
        </p>
      </div>

      {ultimo && <EnDepartamento nombre={nombre} datos={datos} ruta={ruta} actualizando={!consulta.datos} />}

      <div className="card">
        <div className="card-head">
          <div>
            <h2>{ultimo ? "En otros departamentos" : "Precio en cada departamento"}</h2>
            {mesReciente && (
              <p className="panel-sub">
                Del más barato al más caro en {mesDeIso(mesReciente)}{viejos.length > 0 && "; al final van los que no lo reportaron ese mes, con su último precio"}.
                {presentacion && " Cada promedio junta las marcas que se encontraron allí: si cambian, el promedio también."}
              </p>
            )}
          </div>
        </div>
        <Comparacion aqui={ultimo && { id: ultimo.departamento.id, precio: ultimo.precio, mes: ultimo.mes }} cosas="departamentos"
          vacio="Ningún otro departamento reportó este insumo en el último año."
          lugares={[...deEseMes, ...viejos].map(({ departamento: d, mes, precio }) => ({ id: d.id, nombre: d.nombre, href: rutaInsumo(insumo, d.id), detalle: mesDeIso(mes), precio, mes }))} />
        <div className="card-body"><Descarga href={`/api/insumos/serie?insumo=${insumo}&formato=csv`}>Descargar todos los departamentos (CSV)</Descarga></div>
      </div>
      <Source>Precios de insumos y factores de producción <span className="junto">(SIPSA-I),</span> DANE</Source>
    </>
  );
}

/* Un insumo y, si se elige, su historia en un departamento. Los dos van en la dirección. */
export default function PageInsumoSerie() {
  const direccion = useSearchParams();
  const insumo = direccion.get("insumo") ?? "", pedido = direccion.get("departamento") ?? "";
  const departamento = /^\d{2}$/.test(pedido) ? pedido : "";
  return (
    <section className="section page-top cafe">
      <div className="container">
        {/^[1-9]\d{0,8}$/.test(insumo)
          ? <Serie key={insumo} insumo={insumo} departamento={departamento} />
          : <SinSerie>Falta elegir el insumo.</SinSerie>}
      </div>
    </section>
  );
}
