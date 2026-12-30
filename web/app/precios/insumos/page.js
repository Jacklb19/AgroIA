import PageInsumos from "../../components/PageInsumos";

export const metadata = {
  title: "Precios de insumos",
  description: "Cuánto cuestan en pesos los fertilizantes, agroquímicos, herramientas, jornales y arriendos en cada departamento de Colombia.",
};

export const dynamic = "force-dynamic";     // los filtros están en la dirección

export default function Page() {
  return <PageInsumos />;
}
