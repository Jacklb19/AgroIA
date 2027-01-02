"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { enlaceSinDatos, leerDireccion, ponerDireccion } from "./direccion";

/* Filtros que viven en la dirección. `listas` es { clave: { consulta, cosa, opciones: [[valor, nombre]] } }; `datos` dice
   qué tiene lo que se puede elegir ("pronóstico"), para el aviso, y `libres` son las claves que no salen de una lista.
   Lo que llega en un enlace se comprueba contra las listas antes de consultar; si una lista falla, no se puede. */
export default function useFiltros(listas, datos, libres = []) {
  const direccion = useSearchParams();
  const [aviso, setAviso] = useState("");
  const claves = [...libres, ...Object.keys(listas)];
  const filtros = leerDireccion(direccion, claves);

  const pedidos = Object.keys(listas).filter((k) => filtros[k]);
  const comprobando = pedidos.some((k) => !listas[k].consulta.datos && !listas[k].consulta.error);
  const ajenos = comprobando ? [] : pedidos.filter((k) => listas[k].consulta.datos && !listas[k].opciones.some(([v]) => String(v) === filtros[k]));
  useEffect(() => {
    if (!ajenos.length) return;
    setAviso(`${enlaceSinDatos(ajenos.map((k) => listas[k].cosa), datos)} Quitamos ${ajenos.length === 1 ? "ese filtro" : "esos filtros"}.`);
    ponerDireccion(Object.fromEntries(Object.entries(filtros).filter(([k]) => !ajenos.includes(k))));
  }, [ajenos.join()]);

  const filtrar = (cambio) => {
    setAviso("");
    /* Lo que hay ahora en la dirección, que puede haber cambiado desde que se dibujó. Siempre en el mismo orden. */
    const actuales = leerDireccion(new URLSearchParams(window.location.search), claves);
    ponerDireccion({ ...Object.fromEntries(claves.map((k) => [k, ""])), ...actuales, ...cambio });
  };
  return { direccion, filtros, aviso, listo: !comprobando && !ajenos.length, filtrar };
}
