# Diseño de la página

Propuesta de rediseño en la rama `alpa/rediseno`. La página publicada no cambia hasta que Steven lo apruebe.

## La idea

La portada es el relieve real de Colombia, hecho en Blender, con la sequía medida en cada municipio encima. Se gira con la mano y se busca el municipio propio. Al bajar, la cámara vuela del país al Tolima y de ahí a El Espinal, el municipio piloto, y termina en su pronóstico de maíz.

La forma del continente sale de altitudes medidas y los puntos son el último dato que responde `/api/mapa`, a la altitud de su propio lugar. El color del suelo sale de la lluvia habitual en tierra baja; desde los 700 m pasa poco a poco a depender de la altitud: páramo, roca y nieve.

No todo es exacto, y la página lo dice junto a la maqueta y en «Cómo funciona»:

- La altura está exagerada 22 veces (13 en el cierre; en el vuelo baja de 22 a 6).
- San Andrés y Providencia van cerca de la costa y ampliadas. Su contorno es real; su relieve y su color son aproximados.
- El valle del final del vuelo es una imagen hecha con inteligencia artificial.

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
- **Fichas**: en Inicio, «El problema», «Cuánto puedes confiar», «Con Alpa puedes» y «Para quién» son cuadrículas de fichas de distinto tamaño (`.bento` y `.ficha`). Hay cuatro: blanca, verde suave, verde noche y con foto. La más grande lleva lo más importante.
- **Profundidad**: una tarjeta se distingue por su sombra, no por un borde. Con el cursor encima sube 4 px (`--alza`) y la sombra crece. Solo pasa donde hay un cursor de verdad; con «reducir movimiento» cambia la sombra y nada se mueve.
- **Dentro de una tarjeta** no hay otra con borde. Las tablas solo llevan renglones.
- **Estados**: ícono, texto y color juntos, en una etiqueta.
- **Anchos en que cambia la página**: 1100, 900 y 640 px. Por debajo de 380, las tres cifras de un precio van una debajo de otra.

### Bibliotecas

Van dentro de la página al compilar, así que la política de seguridad ya no permite código, hojas ni letras de otros sitios.

| Biblioteca | Licencia | Qué hace |
|---|---|---|
| [Radix Primitives](https://www.radix-ui.com/primitives) | MIT | Las pestañas y el menú del teléfono: teclado, foco y lectores de pantalla |
| [Radix Colors](https://www.radix-ui.com/colors) | MIT | Grises, líneas y fondos de los estados: `sage`, `green` y `orange` |
| [Lucide](https://lucide.dev) | ISC | Los íconos, en `web/app/components/icons.js` |
| [Archivo](https://github.com/Omnibus-Type/Archivo) | OFL 1.1 | La letra de la lectura y los datos |
| [Manuale](https://github.com/Omnibus-Type/Manuale) | OFL 1.1 | La letra de los títulos |

Se dejaron las del navegador donde ya eran mejores: las listas desplegables (en el teléfono abren el selector del sistema), el control de giro, los bloques que se despliegan y la guía paso a paso.

## Color

La paleta es monocromática: un solo verde, del más hondo al casi blanco. El naranja es el único color distinto, y por eso se ve.

| Color | Valor | Para qué |
|---|---|---|
| Campo hondo | `#0b2f22` | Pie de página y parte más oscura de las secciones oscuras |
| Campo | `#14432f` | Menú, portada y pestaña activa |
| Campo claro | `#1f5a41` | Luces de una sección oscura |
| Hoja | `#1c6647` | Cifras, enlaces y datos observados |
| Brote | `#6fb892` | Luz verde de las mallas |
| Rocío y panel | `#bfe0cc`, `#e1f1e7` | Fichas suaves y botones secundarios |
| Fondo y tarjeta | `#f6fbf8`, `#ffffff` | Página y fichas blancas |
| Naranja | `#f58a33` | La acción principal, las flechas y los subrayados |
| Naranja claro y durazno | `#ffab66`, `#ffe3cc` | Luz cálida en una esquina de las mallas |
| Naranjas de los datos | `#9a3a06`, `#e07a1f`, `#d0670a` | Sequía, caídas y El Niño |

- **Proporción**: cerca de 60 % blanco y verdes claros, 30 % verdes oscuros y fotos, 10 % naranja. En cada pantalla hay un solo botón naranja: con dos, ninguno se ve.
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

Son nueve tamaños. Los títulos caben en dos líneas y nada que se lea baja de 13 px, desde 320 px de ancho.

## Movimiento

Está escrito a mano en CSS y JavaScript. Los tiempos y la curva son propiedades; los de las piezas de Radix también.

- La maqueta tiene 41 imágenes; el vuelo, 31. `web/lib/maqueta.js` ajusta cada una al punto intermedio con la cámara exacta que usó Blender, así el giro no va a saltos. En el teléfono se carga la mitad.
- La mazorca de los precios se abre al bajar: son 46 fotogramas de 900 px (2 MB en total), con un fundido corto de uno a otro. El teléfono baja la mitad, y ahí se abre mientras cruza la pantalla.
- Las imágenes se piden al acercarse a ellas. De la maqueta se cargan primero las del vaivén y el resto solo si alguien la gira más.
- El giro automático tiene botón de pausa. En pausa también se detiene la malla de la portada y la página no vuelve a dibujar nada.
- Los tres pasos (reunir, aprender, decidir) comparten una pantalla fija: al bajar se enciende cada uno.
- Con «reducir movimiento» activado en el equipo nada se mueve solo ni sigue la página, y se lee todo. La maqueta se puede girar con la mano, y solo entonces se descargan sus otros cuadros.

## Cómo se rehace el relieve

```bash
python arte/relieve/altitudes.py            # altitudes del país (SRTM de la NASA, por opentopodata.org)
python arte/relieve/altitudes.py valle      # más detalle entre Ibagué y Bogotá
python arte/relieve/preparar.py <carpeta con los CHIRPS mensuales>
blender -b --factory-startup -P arte/relieve/maqueta.py -- giro <carpeta> 41 1240 48
python -m arte.relieve.empacar <carpeta> giro 960 74      # necesita la base local: de ahí salen las coordenadas
```

Las otras tomas son `vuelo` (31 imágenes, 1600), `vuelo-alto` (31, 720) y `cierre` (1, 2000).

Si cambia la cámara, el tamaño o el relieve, `maqueta.py` vuelve a dibujar los cuadros aunque ya existan. Si solo cambian las coordenadas de los municipios, basta `python -m arte.relieve.empacar alturas`.

## Imágenes

**Con inteligencia artificial**, hechas con el generador de imágenes de ChatGPT:

- `web/public/relieve/valle.webp`, el final del vuelo, a partir del último cuadro del relieve. La página lo dice sobre la imagen.
- `web/public/mazorca/`, la mazorca que se abre en los precios. Son dieciséis imágenes de estudio, cada una hecha editando sus vecinas. `arte/mazorca/fotogramas.py` las alinea, recorta el fondo y calcula los pasos de en medio. La página lo dice en «Cómo funciona».

**Fotografías**: todas son de Neil Palmer para el CIAT, tomadas en Colombia, con licencia [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/deed.es). Están recortadas y comprimidas, y esas versiones se comparten con la misma licencia. El crédito está en el pie de todas las páginas, y el enlace a cada original, en «Cómo funciona». Cada una tiene otra de 960 px en `web/public/fotos/chicas/`, que es la que baja el teléfono: una foto nueva necesita las dos.

| Archivo | Original | Dónde se usa |
|---|---|---|
| `tormenta` | [NP Llanos65](https://commons.wikimedia.org/wiki/File:NP_Llanos65_lo_(5853396061).jpg) | Inicio |
| `apuntes` | [Biofortified Rice 12](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_12_lo_(5038151860).jpg) | Inicio, Insumos |
| `espigas` | [NP Llanos5](https://commons.wikimedia.org/wiki/File:NP_Llanos5_lo_(5853381845).jpg) | Inicio |
| `caminante` | [NP Llanos11](https://commons.wikimedia.org/wiki/File:NP_Llanos11_lo_(5853934368).jpg) | Inicio, Qué revisar primero |
| `mazorcas` | [NP 2DU colombia 17](https://commons.wikimedia.org/wiki/File:NP_2DU_colombia_17_lo_(5244850992).jpg) | Inicio, Precios |
| `manos` | [QPM harvest7](https://commons.wikimedia.org/wiki/File:QPM_harvest7_(4426465439).jpg) | Predicción |
| `maizal` | [NP Llanos67](https://commons.wikimedia.org/wiki/File:NP_Llanos67_lo_(5853948240).jpg) | Inicio, Explorar datos |
| `dos` | [Biofortified Rice 15](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_15_lo_(5038154432).jpg) | Inicio, Asistente |
| `palmas` | [Rice 18](https://commons.wikimedia.org/wiki/File:Rice_18_lo_(5038157502).jpg) | Cómo funciona |
