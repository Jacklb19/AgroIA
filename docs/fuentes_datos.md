# Fuentes de datos

Todas son públicas y gratuitas. El registro vigente, con la fecha y la huella de cada descarga, está en la tabla `fuente_dato` y en `/api/catalogo`. Cómo se procesan: [Datos](alpa/datos.md).

## datos.gov.co

Licencia Creative Commons Atribución-CompartirIgual 4.0. `datos.gov.co/d/<id>` abre la ficha.

| Fuente | Entidad | Id | Detalle | Periodo | Tabla |
|---|---|---|---|---|---|
| Evaluaciones Agropecuarias Municipales (EVA) | UPRA | [`uejq-wxrr`](https://www.datos.gov.co/d/uejq-wxrr) | municipio y cultivo, anual | 2019-2025 | `fact_produccion_agricola` |
| División político-administrativa (DIVIPOLA) | DANE | [`gdxc-w37w`](https://www.datos.gov.co/d/gdxc-w37w) | 1.122 municipios y áreas no municipalizadas | vigente | `dim_municipio` |
| Precipitación de estaciones automáticas | IDEAM | [`s54a-sgyg`](https://www.datos.gov.co/d/s54a-sgyg) | estación, cada pocos minutos | 2018-2026, [con meses que faltan](alpa/datos.md#lluvia-medida-en-estaciones) | `fact_clima_mensual` |
| Catálogo nacional de estaciones | IDEAM | [`hp9r-jxuu`](https://www.datos.gov.co/d/hp9r-jxuu) | 9.935 estaciones | vigente | `dim_estacion_ideam` |
| Normales climatológicas | IDEAM | [`nsz2-kzcq`](https://www.datos.gov.co/d/nsz2-kzcq) | estación y mes | 1991-2020 | `fact_clima_municipio` |
| Índice de precios de insumos agrícolas (IPIA) | UPRA | [`gwbi-fnzs`](https://www.datos.gov.co/d/gwbi-fnzs) | insumo, mensual, nacional | 2018-12 a 2026-10 | `fact_precios_insumos` |
| Zonificación de aptitud del suelo | UPRA | 28 mapas, uno o varios por cultivo (`extract/extract_aptitud.py`) | polígonos, 20 cultivos | vigente | `fact_aptitud_suelo` |

## Otras fuentes

| Fuente | Entidad | Detalle | Periodo | Tabla | Condiciones |
|---|---|---|---|---|---|
| [SIPSA](https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa), precios mayoristas y abastecimiento por mes | DANE | mercado y producto | 2020-02 a 2026-11, [con meses que faltan](alpa/datos.md#precios-y-abastecimiento) | `fact_precios_mayoristas`, `fact_abastecimiento` | Se puede usar y transformar [citando la fuente](https://www.dane.gov.co/index.php/terrminos-y-condiciones-dane) |
| SIPSA, [boletín diario](alpa/precios.md) y servicio web | DANE | mercado, producto y día | desde 2020-02-01, al día | `fact_precio_diario` | Las mismas del DANE |
| [SIPSA-I](https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa/componente-insumos-1), precios de insumos | DANE | insumo, departamento y mes | 2018-01 a 2026-11 | `fact_precio_insumo_departamento` | Las mismas del DANE |
| [Censo Nacional Agropecuario 2014](https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/censo-nacional-agropecuario-2014) | DANE | municipio | 2014 | `fact_censo_agropecuario` | Las mismas del DANE |
| [Índice ONI](https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt) | NOAA | trimestre móvil | 1950-2026 | `fact_alerta_enso` | [Dominio público](https://www.weather.gov/disclaimer) |
| [CHIRPS v3.0](https://doi.org/10.15780/G2JQ0P) | Climate Hazards Center, UC Santa Bárbara | malla de 0,05°, mensual | 1991-2026 | `fact_clima_municipio` | CC BY 4.0 |
| [NASA POWER](https://power.larc.nasa.gov) | NASA Langley Research Center | malla de 0,5° y 1°, mensual | 1991-2026 | `fact_clima_municipio` | Libre, [citando el proyecto](https://power.larc.nasa.gov/docs/referencing/) |
| [Copernicus DEM GLO-90](https://doi.org/10.5270/ESA-c5d3d65) | Agencia Espacial Europea, vía Open-Meteo | 90 m | 2021 | `dim_municipio` | Libre, con atribución |
| [Open-Meteo](https://open-meteo.com) | Open-Meteo | clima de hoy y tres días | en vivo | no se guarda | CC BY 4.0; gratis para uso no comercial |

## Cómo citarlas

> Fuente: Departamento Administrativo Nacional de Estadística (DANE), dane.gov.co · UPRA e IDEAM, datos.gov.co (CC BY-SA 4.0) · NOAA Climate Prediction Center · CHIRPS v3.0, Climate Hazards Center, UC Santa Bárbara (CC BY 4.0) · Proyecto POWER del Langley Research Center de la NASA, con fondos de su División de Ciencias de la Tierra · Copernicus DEM © ESA.

Quien redistribuya la base debe conservar la licencia CompartirIgual de los conjuntos de datos.gov.co.

## Fuentes que el proyecto citaba y ya no usa

| Fuente | Por qué |
|---|---|
| Variables combinadas del IDEAM (`57sv-p2fu`) | No trae series mensuales utilizables de temperatura; se reemplazó por las normales del IDEAM y NASA POWER |
| Microdatos 776 del DANE | Los reemplazó el servicio web del SIPSA, con datos hasta el mes anterior |
| Precios de insumos simulados | Se retiraron. Los reemplazan los precios en pesos del SIPSA-I y el índice de la UPRA |
