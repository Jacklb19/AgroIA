import PagePrioridades from "../components/PagePrioridades";

export const metadata = {
  title: "Qué revisar primero",
  description: "Pronósticos de rendimiento ordenados por prioridad de revisión, por departamento, cultivo y año, con su referencia y su evidencia.",
};

export const dynamic = "force-dynamic";     // los filtros están en la dirección

export default function Page() {
  return <PagePrioridades />;
}
