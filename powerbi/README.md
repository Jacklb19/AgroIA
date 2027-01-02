# Informe de Power BI

Son dos informes con el mismo modelo y las mismas once páginas: **Alpa**, para pantallas anchas, y **AlpaTelefono**, en vertical. Se escriben con código: el modelo, las medidas, el tema y las páginas salen de `modelo.py`, `piezas.py` e `informe.py`. `Alpa.pbip` y `AlpaTelefono.pbip` son el resultado y se abren con Power BI Desktop. Si se edita a mano en Desktop, el próximo `python -m powerbi.informe` borra esos cambios.

## Cómo llegan los datos

```
base de datos → powerbi.exportar_datos → web/public/datos/*.parquet → página publicada → Power BI
```

Power BI lee los archivos de la página, que son datos públicos. Por eso se actualiza desde powerbi.com sin puerta de enlace y sin guardar la contraseña de la base. Los archivos no están en git: se generan antes de publicar la página.

## Tareas frecuentes

```bash
python -m powerbi.exportar_datos    # genera los archivos de datos (necesita la base)
python -m powerbi.informe           # vuelve a escribir los dos informes y su modelo
python -m powerbi.validar           # compara 70 cifras y conteos del informe con SQL (informe abierto en Desktop)
python -m powerbi.medir             # cada objeto trae datos y tarda menos de 3 s, también al filtrar y al hacer clic (informe abierto en Desktop)
python -m powerbi.medir --listas 30 # ningún valor de un filtro deja vacía otra lista de su página
```

Para probar cambios sin publicar la página:

```bash
python -m powerbi.exportar_datos --destino prueba/datos
python -m http.server 8765 --directory prueba
python -m powerbi.informe --servidor http://localhost:8765 --destino prueba/informe
```

Después se abre `prueba/informe/Alpa.pbip`, se eligen credenciales anónimas y se pulsa **Actualizar**.

## Publicar en powerbi.com

1. Publicar la página con los archivos de datos recién generados.
2. Abrir `powerbi/Alpa.pbip` en Desktop, pulsar **Actualizar** y guardar como `.pbix`.
3. Subir el `.pbix` a «Mi área de trabajo» y programar la actualización diaria del modelo con credenciales anónimas.
4. En el informe: **Archivo → Insertar → Publicar en la web (público)**. La dirección va en `web/app/components/tableros.js`.
5. Repetir los pasos 2 a 4 con `AlpaTelefono.pbip`. Su dirección va en `urlTelefono`, en el mismo archivo.

Para cambiar un informe ya publicado se sube otra vez el `.pbix` con el mismo nombre y se elige **Reemplazar**: el enlace público y la programación se conservan. Un cambio puede tardar cerca de una hora en verse en el enlace público.

## Cambios de año

Al llegar un año nuevo de la EVA hay que actualizar `ULTIMO` y `PRIMERO` en `informe.py`. El clima, los precios y los insumos avanzan solos: sin año elegido muestran el último con datos. `powerbi.validar` falla si no coinciden con los datos.

## Reglas de las medidas

- El rendimiento es la producción total entre el área cosechada total, y solo se muestra con un cultivo elegido.
- Un pronóstico se muestra para un municipio y un cultivo. Sin escenario elegido se usa el neutral.
- Los precios se muestran con un producto elegido: mezclar productos cambia la cifra sin que cambien los precios.
- Una celda sin dato queda vacía. No se rellena con cero.

## En el teléfono

Hay dos diseños, porque Power BI no muestra el mismo en todas partes:

| Dónde se abre | Qué se ve |
|---|---|
| La página de Alpa en un teléfono vertical | El informe **AlpaTelefono** |
| La aplicación móvil de Power BI, con una cuenta | El diseño para teléfono de **Alpa** |

`Pagina.vertical()`, en `piezas.py`, arma cada página de AlpaTelefono a partir de la página ancha: mismos filtros, cifras, gráficos y clics, en una columna de 360 de ancho que se ajusta a la pantalla. Las tablas llevan solo las columnas que caben, que se eligen con `vertical=` en `informe.py`. El botón **Menú** abre una página oculta con la lista de las demás.

`Pagina.telefono()`, en `piezas.py`, coloca cada objeto en el lienzo de 324 de ancho: título, filtros, cifras de a dos y un gráfico por fila. Sale en `mobile.json`, junto al `visual.json` de cada objeto.

Un navegador, y con él «Publicar en la web», no usa ese diseño y muestra siempre la página de escritorio: [Microsoft tiene abierta la petición](https://community.fabric.microsoft.com/idea/fbc_ideas/support-mobile-layouts-for-publish-to-web-power-bi-reports/4913240). Por eso existe el segundo informe.

## Mapa

`recursos/municipios_colombia.json` sale de los límites municipales del DANE que publica OCHA en [HDX](https://data.humdata.org/dataset/cod-ab-col) (CC BY-IGO). `hacer_mapa.py` los simplifica, acerca San Andrés y Providencia al continente y dibuja como un punto a Nuevo Belén de Bajirá, que es posterior a esos límites.
