import { hayModelo } from "@/lib/asistente/clave";
import PageAsistente from "../components/PageAsistente";

export const metadata = {
  title: "Asistente",
  description: "Pregunta en lenguaje natural por rendimientos, escenarios de El Niño y La Niña y clima de los municipios de Colombia.",
};

export const dynamic = "force-dynamic";     // la clave se comprueba al abrir la página, no al compilar

export default function Page() {
  return <PageAsistente disponible={hayModelo()} />;
}
