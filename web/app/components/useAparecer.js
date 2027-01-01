"use client";
import { useEffect, useRef } from "react";

/* Entrada de las partes de una página. Lo marcado con `data-aparece` sube al llegar a la pantalla, en orden si llegan
   varias a la vez, sin que las últimas esperen más de 0,6 s; lo marcado con `data-desliza` se mueve más despacio que la página.
   Sin JavaScript, o si la persona pidió menos movimiento, todo está a la vista desde el principio. */
export default function useAparecer() {
  const pagina = useRef(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const partes = [...pagina.current.querySelectorAll("[data-aparece]")].filter((e) => e.getBoundingClientRect().top > window.innerHeight);
    partes.forEach((e) => e.classList.add("por-aparecer"));
    const mira = new IntersectionObserver((entradas) => {
      entradas.filter((e) => e.isIntersecting).forEach(({ target }, i, llegan) => {
        target.style.transitionDelay = `${Math.round(i * Math.min(80, 600 / llegan.length))}ms`;
        target.classList.remove("por-aparecer");
        target.addEventListener("transitionend", () => { target.style.transitionDelay = ""; }, { once: true });   // el turno es solo para entrar
        mira.unobserve(target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    partes.forEach((e) => mira.observe(e));

    const lentas = [...pagina.current.querySelectorAll("[data-desliza]")];
    let pendiente = 0;
    const deslizar = () => {
      pendiente = 0;
      for (const e of lentas) {
        const { top, height } = e.parentElement.getBoundingClientRect();
        if (top > window.innerHeight || top + height < 0) continue;
        const t = (top + height / 2 - window.innerHeight / 2) / (window.innerHeight + height);
        e.style.transform = `translateY(${(t * -9).toFixed(2)}%)`;
      }
    };
    const pedir = () => { pendiente ||= requestAnimationFrame(deslizar); };
    deslizar();
    window.addEventListener("scroll", pedir, { passive: true });
    return () => { mira.disconnect(); cancelAnimationFrame(pendiente); window.removeEventListener("scroll", pedir); };
  }, []);
  return pagina;
}
