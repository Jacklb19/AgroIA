import PagePrecios from "../components/PagePrecios";

export const metadata = {
  title: "Precios mayoristas",
  description: "Precio por kilo de cada producto en las centrales de abastos de Colombia, cuánto cambió y el informe de cada día.",
};

export const dynamic = "force-dynamic";     // los filtros están en la dirección

export default function Page() {
  return <PagePrecios />;
}
