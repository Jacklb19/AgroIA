# Planteamiento del problema

## Contexto

La agricultura, la ganadería y la pesca aportaron el [9,3 % del PIB de Colombia en 2024](https://www.elespectador.com/economia/macroeconomia/la-agricultura-se-consolida-como-motor-de-la-economia-colombiana-en-2024/). En 2025, la EVA reportó 5,1 millones de hectáreas cosechadas de 157 cultivos, repartidas en casi todos los municipios, desde el nivel del mar hasta los páramos.

El clima de cada año no llega igual a todos. Con El Niño llueve cerca de un 19 % menos de lo normal en el Caribe y un 15 % menos en la región Andina, mientras que en la Amazonía casi no hay diferencia (239 meses, 2007-2026; se reproduce con `python -m validate.lluvia_enso`). A finales de 2026 hay un episodio que el [IDEAM clasifica entre fuerte y muy fuerte](https://www.portafolio.co/economia/gobierno/ideam-confirma-oficialmente-presencia-del-fenomeno-de-el-nino-en-colombia-con-intensidad-entre-fuerte-y-muy-fuerte-504147), y en noviembre 675 municipios estaban en sequía por la lluvia de los últimos tres meses (SPI-3 ≤ −1).

## El problema

Una entidad que asiste a productores tiene pocas personas para muchos municipios. Tiene que decidir **dónde ir primero**, y hoy lo hace con información que:

1. **Está dispersa.** La producción la publica la UPRA; los precios, el DANE; la lluvia y las normales, el IDEAM; El Niño, la NOAA. Cada una usa sus códigos, sus formatos y sus nombres de municipio. Nadie entrega las cosas juntas para un municipio y un cultivo.
2. **Mira hacia atrás.** La EVA describe la cosecha pasada. No dice qué esperar de la siguiente ni con cuánta incertidumbre.
3. **No trae su evidencia.** Cuando aparece una cifra, rara vez dice de qué fecha son los datos, de qué fuente ni qué tan confiable es. Quien justifica una visita o un recurso la necesita.

## Para quién

La persona usuaria es quien asesora técnicamente a productores en una alcaldía, una gobernación, una empresa de asistencia técnica o un gremio. El piloto es el maíz de **El Espinal, Tolima**, con Flandes y Saldaña como comparación.

## Objetivo general

Que esa persona pueda consultar, en un solo lugar, el rendimiento esperado de un cultivo en un municipio, su incertidumbre y su evidencia, y ordenar con eso qué revisar primero.

## Objetivos específicos

1. Integrar las fuentes públicas en una base con un solo código de municipio y de cultivo, y registrar la fecha y el origen de cada dato.
2. Pronosticar el rendimiento a uno y dos años con un rango probable, y medir el error en años que el modelo no conoció, siempre frente a repetir la última cifra.
3. Mostrar cada pronóstico con versión, fecha de corte, fuentes y una prioridad de revisión explicable.
4. Decir «sin dato» cuando no lo hay, en la página, la API y el asistente.
5. Desplegar la solución en Huawei Cloud de forma repetible, con la base en red privada.

## Preguntas que guían el trabajo

1. ¿Cuánto mejora un modelo la alternativa más simple, que es repetir el último rendimiento conocido?
2. ¿Qué información pesa más en el pronóstico: la historia del municipio, el suelo o el clima?
3. ¿Cuánto cambia la lluvia de cada región con El Niño, y se ve ese cambio en los rendimientos reportados?

Las respuestas están en [Conclusiones](conclusiones.md).

## Alcance

- **Municipios:** 1.102 con pronóstico, de 1.122 municipios y áreas no municipalizadas.
- **Cultivos:** 158 con pronóstico.
- **Periodo:** producción de 2019 a 2025; clima de 2007 a 2026, comparado con lo normal de 1991 a 2020.
- **Horizonte:** 2026 y 2027.
- **Fuera del alcance:** recomendaciones para una finca concreta, alertas oficiales, crédito y seguros.
