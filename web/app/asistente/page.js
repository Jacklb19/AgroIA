import { hayModelo } from "@/lib/asistente/clave";
import PageAsistente from "../components/PageAsistente";

export const generateMetadata = () => (hayModelo()
  ? { title: "Asistente", description: "Pregunta en lenguaje natural por rendimientos, precios, insumos, sequía y clima de los municipios de Colombia." }
  : { title: "Asistente (todavía no está activo)", description: "Pronto podrás preguntar en lenguaje natural por rendimientos, precios, insumos, sequía y clima." });

export const dynamic = "force-dynamic";     // la clave se comprueba al abrir la página, no al compilar

export default function Page() {
  return <PageAsistente disponible={hayModelo()} />;
}
