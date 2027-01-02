"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export const enOtraPestana = (e) => e.ctrlKey || e.metaKey || e.shiftKey;

/* Un enlace del menú o del pie. El de la página en la que ya se está sube al comienzo, como si se llegara a ella: Next solo sube al cambiar
   de página. */
export default function EnlacePagina({ href, onClick, ...resto }) {
  const aqui = usePathname() === href;
  const alPulsar = (e) => {
    onClick?.(e);
    if (aqui && !enOtraPestana(e)) window.scrollTo(0, 0);
  };
  return <Link href={href} onClick={alPulsar} {...resto} />;
}
