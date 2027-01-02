import PageDatos from "../components/PageDatos";

export const metadata = {
  title: "Explorar datos",
  description: "Precisión del modelo, rendimiento por cultivo, precios de insumos y de cuándo es cada dato sobre el agro colombiano.",
};

export const dynamic = "force-dynamic";     // la pestaña está en la dirección

export default function Page() {
  return <PageDatos />;
}
