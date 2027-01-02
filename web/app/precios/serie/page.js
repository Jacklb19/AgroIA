import PagePrecioSerie from "../../components/PagePrecioSerie";

export const metadata = {
  title: "Precio de un producto",
  description: "Historia del precio mayorista de un producto en una central de abastos, su pronóstico y su precio en otros mercados.",
};

export const dynamic = "force-dynamic";     // el producto y el mercado están en la dirección

export default function Page() {
  return <PagePrecioSerie />;
}
