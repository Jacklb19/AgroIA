"use client";
import { useEffect, useRef, useState } from "react";
import { TIPOS, ajusteEntre, camaraEn, masCercano, ordenDeCarga } from "@/lib/maqueta";

export const nombreDeCuadro = (i) => `${String(i).padStart(3, "0")}.webp`;

/* Verdadero si la persona pidió menos movimiento. En el servidor y en el primer dibujo es `true`: el movimiento se suma. */
export function useQuieto() {
  const [quieto, setQuieto] = useState(true);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const leer = () => setQuieto(media.matches);
    leer();
    media.addEventListener("change", leer);
    return () => media.removeEventListener("change", leer);
  }, []);
  return quieto;
}

/* Una imagen 3D hecha de cuadros sobre un <canvas>. Con las cámaras `m`, la imagen se ajusta a los puntos intermedios.
   `pintar(ctx, camara, caja)` dibuja encima; `caja` dice dónde quedó la imagen. Los cuadros se piden al acercarse a la
   pantalla. Devuelve `ir(cuadro)`, que acepta decimales. */
export function useSecuencia(lienzo, { ruta, total, m, encaje = "contain", pintar }) {
  const estado = useRef({ cuadro: 0, dibujar: () => {} });
  const encima = useRef(pintar);
  encima.current = pintar;

  useEffect(() => {
    const canvas = lienzo.current;
    const ctx = canvas.getContext("2d");
    const cargados = new Array(total);
    let pendiente = 0, cerrado = false;

    const dibujar = () => {
      pendiente = 0;
      const pedido = Math.min(total - 1, Math.max(0, estado.current.cuadro));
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
      ctx.drawImage(cargados[k], 0, 0, 1, 1);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      encima.current?.(ctx, camara, caja);
      canvas.dataset.listo = "si";
    };
    const pedirDibujo = () => { pendiente ||= requestAnimationFrame(dibujar); };
    estado.current.dibujar = pedirDibujo;

    const medir = new ResizeObserver(() => {
      const densidad = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * densidad);
      canvas.height = Math.round(canvas.clientHeight * densidad);
      pedirDibujo();
    });
    medir.observe(canvas);

    /* En el teléfono, o con ahorro de datos, basta la mitad de los cuadros: el ajuste cubre los de en medio. */
    const ligera = m && (canvas.clientWidth < 700 || navigator.connection?.saveData);
    const orden = ordenDeCarga(total).filter((i) => !ligera || i % 2 === 0);
    const cargar = async () => {
      while (!cerrado && orden.length) {
        const i = orden.shift();
        const imagen = new Image();
        imagen.src = `${ruta}/${nombreDeCuadro(i)}`;
        try { await imagen.decode(); } catch { continue; }
        cargados[i] = imagen;
        if (!cerrado) pedirDibujo();
      }
    };
    const cerca = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      cerca.disconnect();
      for (let n = 0; n < 4; n++) cargar();
    }, { rootMargin: "160% 0px" });
    cerca.observe(canvas);

    return () => { cerrado = true; cancelAnimationFrame(pendiente); medir.disconnect(); cerca.disconnect(); };
  }, [lienzo, ruta, total, m, encaje]);

  /* Los datos que van encima pueden cambiar sin que cambie el cuadro. */
  useEffect(() => estado.current.dibujar());

  const ir = useRef((cuadro) => {
    estado.current.cuadro = cuadro;
    estado.current.dibujar();
  });
  return ir.current;
}

/* Llama a `alAvanzar(0..1)` con la parte recorrida de un bloque alto cuyo contenido queda fijo en la pantalla. */
export function useAvance(bloque, alAvanzar) {
  const llamar = useRef(alAvanzar);
  llamar.current = alAvanzar;
  useEffect(() => {
    let pendiente = 0;
    const medir = () => {
      pendiente = 0;
      const { top, height } = bloque.current.getBoundingClientRect();
      llamar.current(Math.min(1, Math.max(0, -top / Math.max(1, height - window.innerHeight))));
    };
    const pedir = () => { pendiente ||= requestAnimationFrame(medir); };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    return () => { cancelAnimationFrame(pendiente); window.removeEventListener("scroll", pedir); window.removeEventListener("resize", pedir); };
  }, [bloque]);
}

/* Dibuja la marca de un tipo de punto en el lienzo. */
export function marcar(ctx, tipo, x, y, r) {
  const { color, forma } = TIPOS[tipo];
  ctx.beginPath();
  if (forma === "circulo") ctx.arc(x, y, r, 0, 2 * Math.PI);
  else if (forma === "rombo") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); }
  else {
    const k = forma === "arriba" ? -r : r;
    ctx.moveTo(x, y + k); ctx.lineTo(x - r, y - k * 0.75); ctx.lineTo(x + r, y - k * 0.75);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
