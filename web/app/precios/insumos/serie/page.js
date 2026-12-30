import PageInsumoSerie from "../../../components/PageInsumoSerie";

export const metadata = {
  title: "Precio de un insumo",
  description: "Historia mensual del precio de un insumo agrícola en un departamento y comparación con los demás.",
};

export const dynamic = "force-dynamic";     // el insumo y el departamento están en la dirección

export default function Page() {
  return <PageInsumoSerie />;
}
