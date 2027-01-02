# Diseño de la página

Cómo está hecha la página que se publicó el 1 de enero de 2027. Se trabajó en la rama `alpa/rediseno`, que ya está unida a `alpa/integracion`.

## La idea

La portada es Colombia en 3D, con su relieve real y la sequía medida en cada municipio encima. Se gira con la mano o con sus botones, y una brújula dice dónde queda el norte y lo deja como al comienzo. Al elegir un departamento, en la lista o tocándolo, los demás se hunden y se desvanecen mientras la cámara vuela hasta él; queda solo, modelado con más detalle, y a los lados aparece lo que más se cosecha. Al bajar, otra cámara vuela del país al Tolima y de ahí a El Espinal, el municipio piloto, y termina en su pronóstico de maíz.

Lo elegido queda en la dirección y se puede compartir: `/?departamento=73` abre en Tolima y `/?municipio=73268`, en El Espinal. «Atrás» vuelve a lo anterior; Escape, del municipio a su departamento y de ahí al país.

Todo sale de datos: la forma del terreno, de altitudes medidas; los puntos, del último dato que responde `/api/mapa`; los productos, de las cosechas que responde `/api/departamentos` (EVA). El color del suelo sale de la lluvia habitual en tierra baja; desde los 700 m pasa poco a poco a depender de la altitud: páramo, roca y nieve.

No todo es exacto, y la página lo dice junto al mapa y en «Cómo funciona»:

- La altura está exagerada para que se vea: 15 veces en el país y entre 4 y 15 en cada departamento, según qué tan alto y qué tan grande es. En el vuelo baja de 12 a 6.
- San Andrés y Providencia van cerca de la costa y seis veces más grandes que el resto, con su contorno y su relieve reales.
- El valle del final del vuelo y las figuras de productos y objetos son imágenes hechas con inteligencia artificial.

## Sistema de diseño

Cada medida y cada color tiene un nombre, un valor y un uso. Se ven todos, con las piezas funcionando, en la página `/sistema`.

| Archivo de `web/app/estilos/` | Qué tiene |
|---|---|
| `propiedades.css` | El único con valores sueltos: letra, espacio, tamaño de los controles, redondeo, color, fondos, sombra, movimiento y capas |
| `base.css` | Letra, enlaces, estructura, foco y movimiento reducido |
| `componentes.css` | Las piezas que se repiten: menú, botones, tarjetas, tablas, pestañas, campos, etiquetas, avisos y pie |
| `paginas.css`, `inicio.css` | Lo propio de cada página |

Para cambiar algo en toda la página se cambia su propiedad. Para agregar una, se escribe en `propiedades.css` con un comentario que diga para qué se usa: `/sistema` la muestra sola. `tests/diseno.test.mjs` falla si aparece una medida o un color suelto, si se usa un nombre que no existe, si sobra uno o si un texto no contrasta con su fondo.

- **Espacio**: nueve pasos, de 4 a 96 px. Lo que va junto se separa con los pequeños y lo que cambia de tema, con los grandes.
- **Fondos**: ninguna pantalla es de un color plano. La página, las secciones y las fichas de color llevan una malla de degradados y un grano fino encima (`--grano`); las tarjetas blancas, solo una luz verde en una esquina (`--malla-tarjeta`). En lo oscuro la luz naranja va abajo (`--malla-campo`) o arriba (`--malla-noche`), donde no hay texto. La malla de la página está fija y el contenido pasa sobre ella.
- **Fichas**: en Inicio, «El problema», «Cuánto puedes confiar», los precios, «Con Alpa puedes» y «Para quién» son cuadrículas de fichas de distinto tamaño (`.bento` y `.ficha`). Las hay blancas, verdes, con foto y de los cuatro temas: `maiz`, `agua`, `cafe` y `cacao`. La más grande lleva lo más importante, y cada una muestra algo suyo: una cifra, una gráfica, una fecha o una figura.
- **Temas**: una página entera también toma el color de lo que trata: maíz en los precios, café en los insumos, agua en «Explorar datos» y cacao en el asistente. Cambian la luz del fondo y de la cabeza, la pestaña elegida y las cifras; el menú, los botones, los enlaces y el pie siguen en verde.
- **Cabeza de una página**: es baja, para que los datos empiecen en la primera pantalla. La foto va a la derecha y se funde con el verde, así el título siempre queda sobre un color parejo. En el teléfono queda detrás del texto y solo oscurece el fondo (`mix-blend-mode: multiply`), así que no le quita contraste. Donde hay una figura en vez de una foto, va en su propia columna y nunca queda sobre el texto. Si la página es larga, como «Cómo funciona», debajo va `Indice.jsx`, un índice de sus partes que acompaña al bajar y marca la que se está leyendo.
- **Filtros**: la pieza `Filtros` de `ui.jsx`. En el teléfono se guardan en un botón, al lado de la búsqueda, que dice cuántos hay puestos; debajo se lee cuáles. El último botón del panel dice cuántos resultados quedan («Ver 18 precios»), lo cierra y lleva a ellos. Al cambiar uno, la lista de antes sigue ahí y se atenúa si la respuesta tarda.
- **Tablas**: en las listas largas (precios, insumos y estado de los datos), los títulos de las columnas siguen a la vista al bajar. Hasta 900 px cada fila pasa a ser una ficha (`.fichas`) que dice qué es cada dato; en el teléfono, con el precio arriba. Las de «Ver los datos en una tabla» se corren hacia los lados con la primera columna fija.
- **Barras**: todas salen de `Barra.jsx`, sobre un canal hundido y con un brillo arriba. Crecen al entrar en la pantalla. Hay cuatro: sencilla, desde el centro, repartida en partes y de rango, con una perilla en el valor esperado.
- **Listas desplegables**: `Selector.jsx`. Se abren con una lista que aparece desde el campo, con búsqueda cuando hay muchas opciones, y se manejan con el teclado. Al escribir, la lista vuelve a empezar: lo que se elige con Enter está a la vista. Si junto al campo no caben tres opciones, como en un teléfono acostado o con el teclado abierto, la lista va encima y usa todo el alto que se ve. Del mismo archivo sale `Sugerencias`, el campo de los productos: ofrece los que hay, con su foto, mientras se escribe.
- **Figuras**: cada producto lleva su foto recortada (`web/public/cultivos/`) en Inicio, precios, prioridades, predicción y datos. `web/lib/cultivos.js` dice cuál le toca a cada nombre; del que no tiene se ve una canasta, en precios, o un brote.
- **Profundidad**: una tarjeta se distingue por su sombra, no por un borde. Con el cursor encima sube 4 px (`--alza`) y la sombra crece. Solo pasa donde hay un cursor de verdad; con «reducir movimiento» cambia la sombra y nada se mueve.
- **Dentro de una tarjeta** no hay otra con borde. Las tablas solo llevan renglones.
- **Estados**: ícono, texto y color juntos, en una etiqueta.
- **Anchos en que cambia la página**: 1100, 900 y 640 px. La portada conserva el mapa al lado desde 1000 px si la pantalla es más ancha que alta, y cabe entera en un portátil pequeño: se aprieta por debajo de 880 y de 740 px de alto. En un teléfono acostado también va al lado. Por debajo de 380, las tres cifras de un precio van una debajo de otra.

### Bibliotecas

Van dentro de la página al compilar, así que la política de seguridad ya no permite código, hojas ni letras de otros sitios.

| Biblioteca | Licencia | Qué hace |
|---|---|---|
| [three.js](https://threejs.org) | MIT | El mapa 3D de la portada |
| [Motion](https://motion.dev) (antes Framer Motion) | MIT | Barras, cifras, listas, pestañas y cambios de página que se mueven |
| [Base UI](https://base-ui.com) | MIT | Las listas desplegables, el campo de productos y la fila de fotos de Precios: teclado, foco y lectores de pantalla |
| [Radix Primitives](https://www.radix-ui.com/primitives) | MIT | Las pestañas y el menú del teléfono |
| [Radix Colors](https://www.radix-ui.com/colors) | MIT | Grises, líneas y fondos de los estados: `sage`, `green` y `orange` |
| [Phosphor](https://phosphoricons.com) | MIT | Los íconos, en dos tonos. `web/scripts/iconos.mjs` saca del paquete solo los que se usan |
| [Archivo](https://github.com/Omnibus-Type/Archivo) | OFL 1.1 | La letra de la lectura y los datos |
| [Manuale](https://github.com/Omnibus-Type/Manuale) | OFL 1.1 | La letra de los títulos |

Se dejaron las del navegador en los bloques que se despliegan y en la guía paso a paso.

## Color

El verde manda y va del más hondo al casi blanco. El naranja es la acción. Cuatro colores del campo dicen de qué trata una ficha: maíz, para precios y producción; agua, para el clima y los datos; café, para insumos y experiencia, y cacao, para el asistente y la investigación.

| Color | Valor | Para qué |
|---|---|---|
| Campo hondo | `#0b2f22` | Pie de página y parte más oscura de las secciones oscuras |
| Campo | `#14432f` | Menú, portada y pestaña activa de las páginas sin tema |
| Campo claro | `#1f5a41` | Luces de una sección oscura |
| Hoja | `#1c6647` | Cifras, enlaces y datos observados |
| Brote | `#6fb892` | Luz verde de las mallas |
| Rocío y panel | `#bfe0cc`, `#e1f1e7` | Fichas suaves y botones secundarios |
| Fondo y tarjeta | `#f6fbf8`, `#ffffff` | Página y fichas blancas |
| Naranja | `#f58a33` | La acción principal, las flechas y los subrayados |
| Naranja claro y durazno | `#ffab66`, `#ffe3cc` | Luz cálida en una esquina de las mallas |
| Maíz, agua, café y cacao | `#e0a211`, `#2b87b3`, `#bd5a31`, `#954c72` | Tema de una ficha o de una página. Cada uno tiene un fondo claro y un tono hondo para su título |
| Naranjas de los datos | `#d0670a`, `#9a4205` | Caídas y El Niño: la marca y su texto |
| Marcas del mapa | `#ff6a1f`, `#ffcf9e`, `#dcebdd`, `#ffffff` | Sequía extrema, moderada o severa, lluvia normal y más lluvia (`web/lib/maqueta.js`) |

- **Proporción**: cerca de 60 % blanco y verdes claros, 30 % verdes oscuros, fotos y fichas de tema, 10 % naranja. En cada pantalla hay un solo botón naranja: con dos, ninguno se ve.
- **Subir o bajar de precio** no es bueno ni malo, depende de si se compra o se vende: lleva colores de tema, no verde y rojo.
- **El color de cada producto** sale de su foto (`arte/cultivos/colores.py`), aclarado lo justo para que su barra se vea sobre el verde oscuro.
- **Mapas y gráficas**: el naranja es lo que hay que mirar y el verde, lo observado o estable. Los cuatro niveles de sequía y las tres series de las gráficas se distinguen también con daltonismo; se comprobó con un simulador.
- **Nada depende solo del color**: cada nivel de sequía tiene también su forma (triángulo hacia abajo, rombo, círculo, triángulo hacia arriba).

Contraste entre texto y fondo. La norma WCAG AA pide 4,5:

| Texto y fondo | Contraste |
|---|---|
| Claro sobre campo | 10,6 |
| Claro sobre campo claro | 7,6 |
| Tinta sobre fondo | 16,4 |
| Tinta sobre naranja | 7,0 |
| Hoja sobre fondo | 6,6 |
| Hoja sobre rocío | 4,9 |

## Letras

Dos familias de Omnibus-Type, de Buenos Aires, con el mismo origen y proporciones parecidas:

- **Manuale**, con remates: títulos y cifras grandes.
- **Archivo**, sin remates: lectura, datos, botones y menú. En las tablas se estrecha un poco (96 %) y sus cifras tienen el mismo ancho, por eso las columnas de precios quedan alineadas.

Las sirve la propia página (`next/font`) y no se pide nada a Google. Los signos que Archivo no trae (▲, ▼, ≥, ≤, →, ₂) salen con la letra del sistema.

Son nueve tamaños. Los títulos caben en dos líneas y nada que se lea baja de 13 px, desde 320 px de ancho. El nombre de un departamento largo se achica lo justo para caber en su columna.

Una fecha, un precio o una cifra con lo que cuenta («7 años», «400 metros») nunca queda en dos renglones: sus espacios son fijos (`&nbsp;`). Las fechas y los plurales ya salen así de `lecturas.js`, y un texto que llega hecho de la API pasa por `cifrasEnteras`. `tests/diseno.test.mjs` falla si una cifra queda suelta.

## Movimiento

Lo mueven CSS y Motion, con los tiempos y la curva de `propiedades.css`.

- **El mapa** se dibuja en el equipo de quien mira (`escena3d.js`; el cálculo de la cámara está en `web/lib/mapa3d.js`). Solo trabaja cuando algo se mueve, a 30 cuadros por segundo en reposo, y baja la resolución si el equipo no alcanza. Al abrir se descargan unos 800 KB, 500 en el teléfono; el detalle de un departamento, unos 180 KB más, se pide cuando el cursor, o la flecha en la lista, se detiene en él. En memoria quedan los últimos ocho.
- **Mientras carga**, o si el equipo no puede dibujar en 3D, se ve una imagen del mismo mapa (`web/public/mapa3d/portadas/`). La lista y los productos funcionan igual, y los nombres de los departamentos no dependen de la base (`web/lib/departamentos.js`). Del mismo programa salen las piezas pequeñas del cierre de Inicio (`web/public/mapa3d/piezas/`), que llevan a ver cada departamento en la portada.
- **La mazorca** de los precios es pequeña, se abre una sola vez al llegar a ella y no ocupa la pantalla: son 46 fotogramas.
- **El vuelo** hasta El Espinal son 31 imágenes de Blender. `web/lib/maqueta.js` ajusta cada una al punto intermedio con la cámara exacta con que se hizo, así no va a saltos. En el teléfono se carga la mitad.
- Las imágenes se piden al acercarse a ellas.
- El mapa se mece solo y tiene botón de pausa, que también detiene la malla de la portada. Nada más se mueve solo en Inicio: los nombres de las fuentes y las figuras de las fichas avanzan con la página.
- Los tres pasos (reunir, aprender, decidir) comparten una pantalla fija: al bajar se enciende cada uno.
- Con «reducir movimiento» activado en el equipo nada se mueve solo ni sigue la página, y se lee todo. El mapa se puede girar con la mano, y al elegir un departamento se pasa a él sin vuelo.

## Lo que falta

El video de Inicio muestra la página y el logotipo de antes. Por ahora solo se cambió su portada (`web/public/video/alpa.jpg`), que es un cuadro del mismo video sin subtítulo; habría que grabarlo de nuevo.

## Cómo se rehace el relieve

El mapa de la portada:

```bash
python arte/relieve/limites.py <límites del DANE en humdata.org>
python arte/relieve/altitudes.py            # altitudes del país (SRTM de la NASA, por opentopodata.org)
python arte/relieve/altitudes.py valle      # más detalle entre Ibagué y Bogotá
python arte/relieve/altitudes.py montana    # y en la montaña y los departamentos pequeños
python arte/relieve/altitudes.py islas      # y en San Andrés y Providencia
python arte/relieve/lluvia.py <carpeta con los CHIRPS mensuales>      # la lluvia habitual, que da el color de la tierra baja
python arte/relieve/mapa3d.py               # el país y los 33 departamentos; o solo algunos: mapa3d.py pais 73
cd web && npm run build && npm start        # y en otra ventana:
node scripts/portadas.mjs http://127.0.0.1:3000
```

El vuelo se dibuja en Blender con ese mismo mapa. Son dos tomas: `vuelo` (31 imágenes de 1600 px) y `vuelo-alto` (lo mismo de pie y de 720 px, para el teléfono).

```bash
python arte/relieve/preparar.py
blender -b --factory-startup -P arte/relieve/maqueta.py -- vuelo <carpeta> 31 1600 64
python arte/relieve/empacar.py <carpeta> vuelo 1600 72
```

Si cambia la cámara, el tamaño o el relieve, `maqueta.py` vuelve a dibujar los cuadros aunque ya existan. Si solo cambian las coordenadas de los municipios, basta `python arte/relieve/empacar.py alturas`.

## Imágenes

**Con inteligencia artificial**, hechas con el generador de imágenes de ChatGPT:

- `web/public/relieve/valle.webp`, el final del vuelo, a partir del último cuadro del relieve. La página lo dice sobre la imagen.
- `web/public/cultivos/` y `web/public/objetos/`, las figuras de 54 productos y cinco objetos. Salen de las láminas de `arte/cultivos/laminas/`, recortadas con `arte/cultivos/recortar.py`; a las que están apoyadas en una mesa (`APOYADAS`) les quita además la sombra. En filas y listas va la misma figura en 128 px, de `mini/`.
- `web/public/mazorca/`, la mazorca que se abre en los precios. Son dieciséis imágenes de estudio, cada una hecha editando sus vecinas. `arte/mazorca/fotogramas.py` las alinea, recorta el fondo y calcula los pasos de en medio. La página lo dice en «Cómo funciona».

**Fotografías**: todas son de Neil Palmer para el CIAT, tomadas en Colombia, con licencia [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/deed.es). Están recortadas y comprimidas, y esas versiones se comparten con la misma licencia. El crédito está en el pie de todas las páginas, y el enlace a cada original, en «Cómo funciona». Cada una tiene otra de 960 px en `web/public/fotos/chicas/`, que es la que baja el teléfono: una foto nueva necesita las dos.

| Archivo | Original | Dónde se usa |
|---|---|---|
| `tormenta` | [NP Llanos65](https://commons.wikimedia.org/wiki/File:NP_Llanos65_lo_(5853396061).jpg) | Inicio |
| `apuntes` | [Biofortified Rice 12](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_12_lo_(5038151860).jpg) | Inicio, Insumos |
| `espigas` | [NP Llanos5](https://commons.wikimedia.org/wiki/File:NP_Llanos5_lo_(5853381845).jpg) | Inicio |
| `caminante` | [NP Llanos11](https://commons.wikimedia.org/wiki/File:NP_Llanos11_lo_(5853934368).jpg) | Inicio, Qué revisar primero |
| `mazorcas` | [NP 2DU colombia 17](https://commons.wikimedia.org/wiki/File:NP_2DU_colombia_17_lo_(5244850992).jpg) | Precios |
| `manos` | [QPM harvest7](https://commons.wikimedia.org/wiki/File:QPM_harvest7_(4426465439).jpg) | Predicción |
| `maizal` | [NP Llanos67](https://commons.wikimedia.org/wiki/File:NP_Llanos67_lo_(5853948240).jpg) | Inicio, Explorar datos |
| `dos` | [Biofortified Rice 15](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_15_lo_(5038154432).jpg) | Inicio, Asistente |
| `palmas` | [Rice 18](https://commons.wikimedia.org/wiki/File:Rice_18_lo_(5038157502).jpg) | Cómo funciona |
