"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { TIPOS, ajusteEntre, avanceDe, camaraEn, masCercano, ordenDeCarga } from "@/lib/maqueta";

export const nombreDeCuadro = (i) => `${String(i).padStart(3, "0")}.webp`;

const FUNDIDO = 110;     // milisegundos
const MENOS_MOVIMIENTO = "(prefers-reduced-motion: reduce)";
const alCambiar = (avisar) => {
  const media = window.matchMedia(MENOS_MOVIMIENTO);
  media.addEventListener("change", avisar);
  return () => media.removeEventListener("change", avisar);
};

/* Verdadero si la persona pidió menos movimiento. En el servidor todavía no se sabe y es `null`: nada se mueve ni se pide. */
export const useQuieto = () => useSyncExternalStore(alCambiar, () => window.matchMedia(MENOS_MOVIMIENTO).matches, () => null);

/* Una imagen 3D hecha de cuadros sobre un <canvas>. Con las cámaras `m`, la imagen se ajusta a los puntos intermedios; sin ellas, al
   cambiar de cuadro el anterior se funde con el nuevo.
   `pintar(ctx, camara, caja)` dibuja encima; `caja` dice dónde quedó la imagen. Los cuadros se piden al acercarse a la
   pantalla: primero los de `rango` y el resto si hace falta; con `fijo`, solo el primero. Devuelve `ir(cuadro)`, que acepta
   decimales. */
export function useSecuencia(lienzo, { ruta, total, m, encaje = "contain", desde = 0, hasta = total - 1, fijo = false, pintar }) {
  const estado = useRef({ cuadro: desde, dibujar: () => {} });
  const encima = useRef(pintar);
  encima.current = pintar;

  useEffect(() => {
    if (fijo === null) return;
    const canvas = lienzo.current;
    const ctx = canvas.getContext("2d");
    const cargados = new Array(total);
    let pendiente = 0, cerrado = false, cargando = 0, visto = -1, previo = -1, cambio = 0;

    /* En el teléfono, o con ahorro de datos, basta la mitad de los cuadros: el ajuste cubre los de en medio. */
    const ligera = window.innerWidth < 700 || navigator.connection?.saveData;
    const todos = fijo ? [0] : ordenDeCarga(total).filter((i) => !ligera || i % 2 === 0);
    const orden = todos.filter((i) => i >= desde && i <= hasta), resto = todos.filter((i) => i < desde || i > hasta);
    const cargar = async () => {
      cargando++;
      while (!cerrado && orden.length) {
        const i = orden.shift();
        const imagen = new Image();
        imagen.src = `${ruta}/${nombreDeCuadro(i)}`;
        try { await imagen.decode(); } catch { continue; }
        cargados[i] = imagen;
        if (!cerrado) pedirDibujo();
      }
      cargando--;
    };
    const pedirCuadros = () => { while (cargando < 4 && orden.length) cargar(); };

    const dibujar = () => {
      pendiente = 0;
      const pedido = Math.min(total - 1, Math.max(0, estado.current.cuadro));
      if (resto.length && (pedido < desde || pedido > hasta)) { orden.push(...resto.splice(0)); pedirCuadros(); }
      const k = masCercano(cargados, Math.round(pedido));
      const { width: W, height: H } = canvas;
      if (k < 0 || !W || !H) return;
      const { naturalWidth: w, naturalHeight: h } = cargados[k];
      const escala = (encaje === "cover" ? Math.max : Math.min)(W / w, H / h);
      const caja = { x: (W - w * escala) / 2, y: (H - h * escala) / 2, ancho: w * escala, alto: h * escala, escala: W / canvas.clientWidth };
      ctx.clearRect(0, 0, W, H);
      const camara = m && camaraEn(m, pedido), t = m && k !== pedido && ajusteEntre(m[k], camara);
      if (t) ctx.setTransform(t[0] * caja.ancho, t[1] * caja.alto, t[2] * caja.ancho, t[3] * caja.alto, caja.x + t[4] * caja.ancho, caja.y + t[5] * caja.alto);
      else ctx.setTransform(caja.ancho, 0, 0, caja.alto, caja.x, caja.y);
      if (k !== visto) { previo = visto; visto = k; cambio = performance.now(); }
      const parte = m || previo < 0 ? 1 : Math.min(1, (performance.now() - cambio) / FUNDIDO);
      if (parte < 1) {
        ctx.globalAlpha = 1 - parte;
        ctx.drawImage(cargados[previo], 0, 0, 1, 1);
        ctx.globalCompositeOperation = "lighter";
        pedirDibujo();
      }
      ctx.globalAlpha = parte;
      ctx.drawImage(cargados[k], 0, 0, 1, 1);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      encima.current?.(ctx, camara, caja);
      canvas.dataset.listo = "si";
    };
    const pedirDibujo = () => { pendiente ||= requestAnimationFrame(dibujar); };
    estado.current.dibujar = pedirDibujo;

    /* Cambiar el tamaño borra el lienzo: se vuelve a dibujar enseguida, sin esperar al siguiente cuadro. */
    const medir = new ResizeObserver(() => {
      const densidad = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * densidad);
      canvas.height = Math.round(canvas.clientHeight * densidad);
      dibujar();
    });
    medir.observe(canvas);

    const cerca = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      cerca.disconnect();
      pedirCuadros();
    }, { rootMargin: "60% 0px" });
    cerca.observe(canvas);

    return () => { cerrado = true; cancelAnimationFrame(pendiente); medir.disconnect(); cerca.disconnect(); };
  }, [lienzo, ruta, total, m, encaje, desde, hasta, fijo]);

  /* Los datos que van encima pueden cambiar sin que cambie el cuadro. */
  useEffect(() => estado.current.dibujar());

  const ir = useRef((cuadro) => {
    estado.current.cuadro = cuadro;
    estado.current.dibujar();
  });
  return ir.current;
}

/* Llama a `alAvanzar(0..1)` con la parte recorrida de un bloque alto cuyo contenido queda fijo en la pantalla. Si `pieza`, lo que
   acompaña al bloque, no va fija (en el teléfono), cuenta ella. Si la persona pidió menos movimiento, no sigue la página. */
export function useAvance(bloque, alAvanzar, quieto, pieza) {
  const llamar = useRef(alAvanzar);
  llamar.current = alAvanzar;
  useEffect(() => {
    if (quieto !== false) return;
    let pendiente = 0;
    const medir = () => {
      pendiente = 0;
      const suelta = pieza && getComputedStyle(pieza.current).position !== "sticky";
      llamar.current(avanceDe((suelta ? pieza : bloque).current.getBoundingClientRect(), window.innerHeight));
    };
    const pedir = () => { pendiente ||= requestAnimationFrame(medir); };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    return () => { cancelAnimationFrame(pendiente); window.removeEventListener("scroll", pedir); window.removeEventListener("resize", pedir); };
  }, [bloque, quieto, pieza]);
}

const TRAZOS = {
  circulo: (ctx, x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 2 * Math.PI); },
  rombo: (ctx, x, y, r) => { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); },
  arriba: (ctx, x, y, r) => { ctx.moveTo(x, y - r); ctx.lineTo(x - r, y + r * 0.75); ctx.lineTo(x + r, y + r * 0.75); ctx.closePath(); },
  abajo: (ctx, x, y, r) => { ctx.moveTo(x, y + r); ctx.lineTo(x - r, y - r * 0.75); ctx.lineTo(x + r, y - r * 0.75); ctx.closePath(); },
};

/* Dibuja de una vez todas las marcas de un tipo de punto: `lugares` trae las posiciones [x, y] en el lienzo. */
export function marcar(ctx, tipo, lugares, r) {
  const { color, forma } = TIPOS[tipo];
  ctx.beginPath();
  for (const [x, y] of lugares) TRAZOS[forma](ctx, x, y, r);
  ctx.fillStyle = color;
  ctx.fill();
}

/* El aro blanco que señala un municipio. */
export function rodear(ctx, x, y, r, grosor) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.lineWidth = grosor;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
}
