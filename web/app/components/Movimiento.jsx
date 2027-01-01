"use client";
import { MotionConfig } from "motion/react";

/* Todo lo que se anima con Motion respeta a quien pidió menos movimiento: lo que se desplaza o crece cambia de una vez y solo se funde. */
export default function Movimiento({ children }) {
  return <MotionConfig reducedMotion="user" transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>{children}</MotionConfig>;
}
