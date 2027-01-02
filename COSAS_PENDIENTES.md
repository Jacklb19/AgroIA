# Cosas pendientes

Lo que falta revisar o terminar en Alpa, al 1 de enero de 2027. Quien termine algo lo borra de esta lista.

- **Página:** <https://alpa-colombia.vercel.app>
- **Código:** rama `alpa/integracion`, [PR 19](https://github.com/Jacklb19/AgroIA/pull/19)

## 1. Falta revisar

| Qué | Cómo |
|---|---|
| **La página en un teléfono de verdad**, iPhone y Android | Solo se probó en Chrome de computador, imitando el teléfono. Mirar el mapa en 3D al elegir un departamento, las listas con buscador cuando sale el teclado, la guía paso a paso y el teléfono acostado |
| **Safari y Firefox** | Sin probar |
| **Un lector de pantalla** | Las comprobaciones automáticas de accesibilidad pasan, pero nadie la ha recorrido con uno |
| **Los últimos arreglos** (1 de enero en la noche) | Las listas en ventanas bajas y las tablas en el teléfono pasaron las pruebas automáticas. Falta que otra persona los mire |
| **La regla «Priorizar revisión»** | Validarla con personal técnico del piloto. Hoy marca 8 de 32.538 pronósticos |
| **El video de Inicio** | Verlo completo, con sonido |

## 2. Falta terminar

- **Grabar de nuevo el video de Inicio.** Muestra la página y el logotipo de antes. Está en `web/public/video/`.
- **Informe de Power BI para el teléfono** (`powerbi/AlpaTelefono.*`). Está hecho, pero falta verlo en pantalla, publicarlo y poner su dirección en `urlTelefono`, en `web/app/components/tableros.js`. Mientras tanto el teléfono muestra el informe normal.
- **Asistente.** Falta poner en Vercel la clave de un modelo (`ANTHROPIC_API_KEY` o `GROQ_API_KEY`) y probar sus respuestas. Mientras tanto la página dice que no está activo.
- **Cargas programadas.** Faltan los secretos en GitHub ([guía](docs/alpa/actualizacion.md)). Solo corren desde `main` y todavía no han corrido allá: hasta entonces los datos se actualizan a mano.
- **Huawei Cloud.** Todo se ensayó en local ([ModelArts](docs/alpa/modelarts.md), [despliegue](docs/alpa/despliegue.md)). Falta la cuenta y la primera ejecución real.

## 3. Lo decide el equipo

- Revisar y fusionar el [PR 19](https://github.com/Jacklb19/AgroIA/pull/19) a `main`.
- Qué licencia lleva el repositorio.
- Si se borran las conversaciones antiguas del chat.

## 4. Ya se sabe y se dejó así

- El modelo no le gana a repetir la última cifra en el error medio del rendimiento, ni en algunos productos con precio diario. La página lo dice.
- En el teléfono, la tabla de «Informe del día» no cabe entera y se corre hacia un lado. A 320 px les pasa a todas las tablas de las gráficas.
- Si un pronóstico llega mientras hay una lista abierta y se cierra sin elegir nada, no hay un aviso de que ya llegó.
