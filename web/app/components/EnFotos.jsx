"use client";
import { useEffect, useRef, useState } from "react";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Icon } from "./icons";
import { FotoProducto } from "./precios";
import { useQuieto } from "./secuencia";

const iguales = (a, b = "") => a.localeCompare(b, "es", { sensitivity: "base" }) === 0;

/* Los productos en una fila de fotos, para elegir uno sin escribir; tocar el elegido vuelve a mostrarlos todos. Con el ratón se recorre
   con las flechas de los lados. Con el teclado la fila es una sola parada: las flechas pasan de un producto a otro. */
export default function EnFotos({ productos, elegido, onElegir }) {
  const fila = useRef(null), quieto = useQuieto();
  const [hay, setHay] = useState({ antes: false, despues: false });
  const [todas, setTodas] = useState(false);      // al acercar el ratón se piden las fotos que faltan: al pasar con las flechas ya están
  const mirar = () => {
    const { scrollLeft, clientWidth, scrollWidth } = fila.current;
    setHay({ antes: scrollLeft > 4, despues: scrollLeft + clientWidth < scrollWidth - 4 });
  };
  const correr = (lado) => fila.current.scrollBy({ left: lado * fila.current.clientWidth * 0.8, behavior: quieto ? "instant" : "smooth" });

  /* Si el producto llega en la dirección, o se escribe, su foto queda a la vista. */
  useEffect(() => {
    const suya = fila.current.querySelector("[aria-pressed=true]"), { scrollLeft, clientWidth } = fila.current, borde = parseFloat(getComputedStyle(fila.current).scrollPaddingLeft);
    if (suya && (suya.offsetLeft < scrollLeft + borde || suya.offsetLeft + suya.offsetWidth > scrollLeft + clientWidth - borde)) fila.current.scrollLeft = suya.offsetLeft - (clientWidth - suya.offsetWidth) / 2;
  }, [elegido, productos.length]);
  useEffect(() => {
    const medidas = new ResizeObserver(mirar);
    medidas.observe(fila.current);
    return () => medidas.disconnect();
  }, [productos.length]);

  return (
    <div className="en-fotos" data-antes={hay.antes || undefined} data-despues={hay.despues || undefined} onPointerEnter={() => setTodas(true)}>
      <ToggleGroup ref={fila} className="en-fotos-fila" aria-label="Elegir un producto" onScroll={mirar}
        value={productos.filter((nombre) => iguales(nombre, elegido))} onValueChange={([nombre = ""]) => onElegir(nombre)}>
        {productos.map((nombre) => <Toggle key={nombre} value={nombre}><FotoProducto producto={{ nombre }} lado={48} pronta={todas} />{nombre}</Toggle>)}
      </ToggleGroup>
      {hay.antes && <button type="button" className="antes" aria-label="Ver los productos anteriores" tabIndex={-1} onClick={() => correr(-1)}><Icon.chevron size={18} /></button>}
      {hay.despues && <button type="button" className="despues" aria-label="Ver más productos" tabIndex={-1} onClick={() => correr(1)}><Icon.chevron size={18} /></button>}
    </div>
  );
}
