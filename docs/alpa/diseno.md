# Diseño de la página

Propuesta de rediseño en la rama `alpa/rediseno`. La página publicada no cambia hasta que Steven lo apruebe.

## La idea

La portada es el relieve real de Colombia, hecho en Blender, con la sequía medida en cada municipio encima. Se gira con la mano y se busca el municipio propio. Al bajar, la cámara vuela del país al Tolima y de ahí a El Espinal, el municipio piloto, y termina en su pronóstico de maíz.

La forma del continente sale de altitudes medidas y los puntos son el último dato que responde `/api/mapa`, a la altitud de su propio lugar. El color del suelo sale de la lluvia habitual en tierra baja; desde los 700 m pasa poco a poco a depender de la altitud: páramo, roca y nieve.

No todo es exacto, y la página lo dice junto a la maqueta y en «Cómo funciona»:

- La altura está exagerada 22 veces (13 en el cierre; en el vuelo baja de 22 a 6).
- San Andrés y Providencia van cerca de la costa y ampliadas. Su contorno es real; su relieve y su color son aproximados.
- El valle del final del vuelo es una imagen hecha con inteligencia artificial.

## Color

El verde es el color principal. El resto existe para que el verde se lea y para que la acción se vea.

| Color | Valor | Para qué |
|---|---|---|
| Campo | `#0b3d2a` | Fondo de la portada, el menú y las bandas. Verde de monte: oscuro, sirve de escenario para el relieve |
| Campo hondo | `#072a1d` | Fichas sobre foto y pie |
| Campo claro | `#14523a` | Filas alternas y cierre |
| Hoja | `#1a7045` | Cifras y enlaces sobre fondo claro |
| Fondo y panel | `#f0f6ed`, `#dfebda` | Blancos con un poco de verde, para que las tablas no se sientan de otra página |
| Maíz | `#f7b733` | La acción principal y el dato que encabeza una lista. En pequeño, señales de que algo se puede usar: el subrayado de los enlaces, el control de giro y la página activa del menú del teléfono. También el brote del logo y los puntos de la cinta de fuentes |
| Naranja | `#ff6a1f`, `#d0670a` | Sequía y atención |
| Azul | `#7cc8ff`, `#2873ab` | Lluvia |

- **Armonía**: verde y amarillo son vecinos en el círculo cromático (análogos), por eso el botón destaca sin pelear. El naranja de la sequía está casi enfrente del azul de la lluvia (complementarios): son lo contrario y se ven como lo contrario.
- **Proporción**: cerca de 60 % verdes y claros, 30 % fotos y relieve, 10 % maíz. En cada pantalla hay un solo botón de color maíz: con dos, ninguno se ve.
- **Nada depende solo del color**: cada nivel de sequía tiene también su forma (triángulo hacia abajo, rombo, círculo, triángulo hacia arriba), para quien no distingue el rojo del verde.

Contraste medido entre texto y fondo. La norma WCAG AA pide 4,5:

| Texto y fondo | Contraste |
|---|---|
| Claro sobre campo | 11,4 |
| Claro sobre campo claro | 8,5 |
| Tinta sobre fondo | 15,6 |
| Tinta sobre maíz | 9,6 |
| Hoja sobre fondo | 5,5 |

## Letras

Newsreader para los títulos e Inter para todo lo demás. Los títulos de Inicio y los de cada página caben en dos líneas desde 360 px de ancho, y nada que se lea baja de 13 px.

## Movimiento

Todo está escrito a mano en CSS y JavaScript, sin librerías: la política de seguridad de la página no deja cargar código de otros sitios.

- La maqueta tiene 41 imágenes; el vuelo, 31. `web/lib/maqueta.js` ajusta cada una al punto intermedio con la cámara exacta que usó Blender, así el giro no va a saltos. En el teléfono se carga la mitad.
- Las imágenes se piden al acercarse a ellas. De la maqueta se cargan primero las del vaivén y el resto solo si alguien la gira más.
- El giro automático tiene botón de pausa. En pausa, la página no vuelve a dibujar nada.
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

Las otras tomas son `vuelo` (31 imágenes, 1600), `vuelo-alto` (31, 720) y `cierre` (1, 2000). La mazorca sale de `arte/relieve/mazorca.py`.

Si cambia la cámara, el tamaño o el relieve, `maqueta.py` vuelve a dibujar los cuadros aunque ya existan. Si solo cambian las coordenadas de los municipios, basta `python -m arte.relieve.empacar alturas`.

## Imágenes

**Con inteligencia artificial**: solo `web/public/relieve/valle.webp`, el final del vuelo. Se hizo con el generador de imágenes de ChatGPT a partir del último cuadro del relieve y la página lo dice sobre la imagen.

**Fotografías**: todas son de Neil Palmer para el CIAT, tomadas en Colombia, con licencia [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/deed.es). Están recortadas y comprimidas, y esas versiones se comparten con la misma licencia. El crédito está en el pie de todas las páginas, y el enlace a cada original, en «Cómo funciona».

| Archivo | Original | Dónde se usa |
|---|---|---|
| `tormenta` | [NP Llanos65](https://commons.wikimedia.org/wiki/File:NP_Llanos65_lo_(5853396061).jpg) | Inicio |
| `apuntes` | [Biofortified Rice 12](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_12_lo_(5038151860).jpg) | Inicio, Insumos |
| `espigas` | [NP Llanos5](https://commons.wikimedia.org/wiki/File:NP_Llanos5_lo_(5853381845).jpg) | Inicio |
| `caminante` | [NP Llanos11](https://commons.wikimedia.org/wiki/File:NP_Llanos11_lo_(5853934368).jpg) | Inicio, Qué revisar primero |
| `mazorcas` | [NP 2DU colombia 17](https://commons.wikimedia.org/wiki/File:NP_2DU_colombia_17_lo_(5244850992).jpg) | Precios |
| `manos` | [QPM harvest7](https://commons.wikimedia.org/wiki/File:QPM_harvest7_(4426465439).jpg) | Predicción |
| `maizal` | [NP Llanos67](https://commons.wikimedia.org/wiki/File:NP_Llanos67_lo_(5853948240).jpg) | Explorar datos |
| `dos` | [Biofortified Rice 15](https://commons.wikimedia.org/wiki/File:Biofortified_Rice_15_lo_(5038154432).jpg) | Inicio, Asistente |
| `palmas` | [Rice 18](https://commons.wikimedia.org/wiki/File:Rice_18_lo_(5038157502).jpg) | Cómo funciona |
