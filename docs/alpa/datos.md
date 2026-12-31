# Datos: cómo se cargan y qué tan completos están

Las fuentes, sus licencias y sus fechas están en [Fuentes de datos](../fuentes_datos.md). El significado de cada columna, en el [diccionario](../diccionario_datos.md).

## Actualizar

```bash
python -m load.migrate                         # deja la base al día; el ETL no migra una base con datos
python run_pipeline.py --once                  # descarga todo, carga y entrena
python run_pipeline.py --once --mode extended  # solo clima, precios, insumos, suelo y censo
python run_prices.py                           # precios de cada día, su pronóstico y el informe
python -m validate.auditar_nulos               # comprueba que no queden huecos
```

GitHub corre estos comandos solo, salvo la migración y el entrenamiento: ver [Actualización automática](actualizacion.md).

La primera vez descarga cerca de 40 años de clima y tarda más. Después reutiliza lo guardado en `data/raw/`. La lluvia por estación es lo más lento: datos.gov.co agota el tiempo en algunos meses. Si ese paso falla, se repite el comando y solo pide los meses que faltan.

- Cada fuente es un paso independiente. Si una falla, su tabla queda como estaba y el comando termina con código 1.
- Cada tabla se reemplaza en una sola transacción, y solo se escriben las filas que cambian. Si la carga trae menos del 80 % de las filas que había, se rechaza y la tabla queda como estaba.
- La primera carga sobre una base de una versión anterior sí trae menos filas, porque aquella incluía datos simulados. Solo esa vez se agrega `--aceptar-menos`.
- Un cultivo o municipio que no se reconoce detiene la carga con su nombre. Un producto nuevo del SIPSA queda fuera, con un aviso en `logs/etl_run.log`.
- **No se genera ningún dato simulado.** Lo que ninguna fuente publica queda vacío y dice por qué.

Una actualización de prueba conviene hacerla en una base local. Cargar en la base de producción es una decisión del equipo.

## Qué hay cargado (30 de diciembre de 2026)

| Tabla | Filas | Hasta |
|---|---:|---|
| Producción agrícola | 109.878 | 2025 |
| Clima de cada municipio | 268.158 | noviembre de 2026 |
| Lluvia medida en estaciones | 23.381 | octubre de 2026 |
| El Niño / La Niña (ONI) | 1.190 | octubre de 2026 |
| Precios mayoristas de cada día | 723.717 | 29 de diciembre de 2026 |
| Precios mayoristas por mes | 141.255 | noviembre de 2026 |
| Abastecimiento | 118.177 | noviembre de 2026 |
| Precios de insumos en pesos | 367.057 | noviembre de 2026 |
| Índice de precios de insumos | 26.275 | octubre de 2026 |
| Aptitud del suelo | 22.420 | mapas vigentes |
| Censo agropecuario | 1.121 | 2014 |

## Cómo se llega a cada dato

### Producción (EVA)

Se suman los semestres y las variedades de un mismo cultivo y año. El rendimiento es la producción entre el área cosechada, y queda vacío si no hubo cosecha. La carga anterior recortaba el área cosechada para que no superara la sembrada. En cultivos de dos cosechas al año eso inflaba el rendimiento de 2022 a 2024: el maíz de Saldaña aparecía con 16,7 t/ha en 2022 cuando la EVA reporta 5,6.

La EVA repite muchas cifras de un año a otro: el 56 % de los rendimientos de 2025 es idéntico al anterior. Es una característica de la fuente y afecta lo que un modelo puede aprender. Ver [Modelo de pronóstico](../modelo_pronostico.md).

**Las cosechas de antes de 2019 no se unen a esta serie.** El Ministerio de Agricultura publica aparte las de 2006 a 2018 ([`2pnw-mmge`](https://www.datos.gov.co/d/2pnw-mmge), 206.068 filas), con otra metodología. Medido el 31 de diciembre de 2026 con los 10.852 casos que están en los dos años del empalme:

| Paso | Rendimientos que cambian más de 25 % |
|---|---:|
| 2016 a 2017, dentro de la serie vieja | 28 % |
| 2017 a 2018, dentro de la serie vieja | 10 % |
| **2018 a 2019, de una serie a otra** | **48 %** |
| 2019 a 2020, dentro de la nueva | 27 % |

Hay cultivos que saltan casi todos a la vez: la mediana del café sube 16 %; la del fríjol, 14 %; la del maíz, 12 %, y la de la arveja, 34 %. Un salto así, justo en el cambio de fuente, apunta al método y no al campo: unirlas confundiría una cosa con la otra.

### Clima de cada municipio

El IDEAM publica en abierto lluvia de estaciones automáticas, que cubren pocos municipios, y las normales de 1991 a 2020. No publica series mensuales de temperatura. Por eso el clima municipal es una **estimación** en la cabecera, y así se presenta:

- **Lluvia:** CHIRPS v3, que combina satélite y estaciones.
- **Temperatura, humedad y sol:** la normal del IDEAM de las estaciones cercanas, llevada a la altitud de la cabecera, más cuánto se apartó ese mes de lo normal según NASA POWER. POWER no sirve sola: sus celdas de 50 km promedian montaña y valle.
- **Sequía:** Índice Estandarizado de Precipitación de tres meses (SPI-3) frente a 1991-2020, con las clases de la Organización Meteorológica Mundial.

Error medio, medido en cada estación sin usarla en el cálculo:

| Variable | Error |
|---|---|
| Temperatura media | 0,60 °C |
| Temperatura máxima | 0,91 °C |
| Temperatura mínima | 0,77 °C |
| Humedad relativa | 3,9 puntos |
| Brillo solar | 0,58 horas al día |
| Lluvia (CHIRPS frente a las normales) | 19,3 mm al mes, con correlación de 0,979 |

El error es el de los valores normales. El de un mes concreto puede ser mayor.

### Lluvia medida en estaciones

Solo quedan los meses con al menos el 90 % de los días y de las lecturas. Se descartan los pluviómetros descompuestos (el de Malpelo llegó a marcar 455.000 mm en un mes) y los tapados, comparándolos con el satélite. La temperatura de esa tabla es estimada y `temperatura_estimada` lo indica.

La fuente tiene dos trampas que inflan la lluvia, y las dos se corrigen: algunos meses repite todas las lecturas, y 28 estaciones tienen dos sensores que miden lo mismo. Se usa uno por mes: el que cubre más días y, si empatan, el más cercano al satélite. Entre enero de 2018 y febrero de 2019 no se separaron, porque ninguna de esas 28 pasa entonces de las 144 lecturas diarias de un solo sensor, y el segundo aparece desde septiembre de 2023.

**Meses sin ninguna estación:** enero de 2021; marzo, noviembre y diciembre de 2022; febrero de 2024; febrero y mayo de 2025; julio, agosto y noviembre de 2026. En ellos el IDEAM perdió varios días y ninguna llega al 90 %. El clima de cada municipio no tiene ese hueco.

**Meses con menos de 50 estaciones**, cuando la mitad de los meses tiene más de 250: diciembre de 2023 (1), abril de 2024 (2), agosto de 2022 (3), septiembre de 2023 (7), septiembre de 2022 (23), febrero de 2022 (25), mayo de 2021 (26), mayo de 2023 (30) y octubre de 2024 (36). Su promedio nacional no representa al país.

Cada estación queda en el municipio que declara el IDEAM. Si el nombre no está en DIVIPOLA ni en `config/synonyms_municipios.csv`, queda en la cabecera más cercana y se avisa.

### Regiones

Cada departamento pertenece completo a su región predominante, porque no hay una clasificación oficial y abierta por municipio. Es una simplificación: Pasto y Popayán salen en Pacífico, y Turbo, en Andina. Afecta sobre todo a la lluvia del Pacífico con El Niño: es −8,6 % así, y −5,3 % si sus 106 municipios de más de 1.000 metros se cuentan en la región Andina.

### Precios y abastecimiento

Los precios de cada día y su pronóstico tienen [su propia página](precios.md). Esta sección es sobre los que se resumen por mes.

Los precios mayoristas por mes juntan dos consultas del SIPSA: la diaria (36 productos desde 2020) y la mensual (unos 360 desde **febrero de 2023**). El DANE no publicó abril de 2023, agosto de 2024 ni abril de 2025 en la mensual, y en diciembre de 2024 la repite con cifras distintas; esos meses solo tienen los productos de la diaria. Cada producto apunta al cultivo de la EVA que le corresponde. Los importados y procesados se excluyen. Un mínimo que el DANE entrega en cero, o por encima del promedio, queda vacío: son 579 filas.

Por eso el promedio de un cultivo salta en febrero de 2023, cuando entran 162 productos más, y en los meses incompletos: cambia la mezcla, no el precio. El maíz sube de 1.535 a 2.667 pesos por kilogramo en febrero de 2023. En abril el maíz pasa de 2.652 a 1.706 pesos por kilogramo solo porque queda un producto de siete. Las series se comparan **por producto**.

Tres mercados cambiaron de nombre y quedan con el actual, para que su serie no se corte: Santa Helena pasó a Santa Elena (Cali, febrero de 2022), San Vicente a San Vicente Ferrer (Antioquia, noviembre de 2023) y La 41 a La 41-Impala (Pereira, julio de 2025). El DANE nunca reporta el nombre viejo y el nuevo en la misma fecha.

**Abastecimiento, meses que faltan:** diciembre de 2020, todo 2021, enero, abril, agosto y diciembre de 2022, enero, abril, agosto y diciembre de 2023, y abril, agosto y diciembre de 2024 y de 2025. El DANE no los publica o entrega una parte mínima: abril de 2024 trae 19.544 toneladas frente a unas 480.000 habituales. Los incompletos se omiten.

### Insumos

Hay dos fuentes, y no se mezclan:

- **En pesos, por departamento y mes** (SIPSA-I, DANE): fertilizantes, plaguicidas y coadyuvantes desde 2018; empaques, elementos, material de propagación, servicios, jornales y arriendos desde 2023. Son 1.989 insumos en 25 departamentos. Jornales llega hasta septiembre de 2026 y material de propagación hasta octubre, porque el DANE los publica menos seguido.
- **Índice nacional** (IPIA, UPRA; enero de 2021 = 100): sirve para comparar el cambio en el tiempo, no para saber cuánto cuesta algo.

El DANE da el precio de cada marca. Aquí se guarda el promedio simple de las marcas de una misma presentación, y `numero_articulos` dice cuántas fueron. Si de un mes a otro cambian las marcas, el promedio cambia aunque ningún precio lo haya hecho. Cada presentación va aparte: un bulto de 50 kilos no se promedia con uno de un kilo. Son precios al por menor y en pesos corrientes, sin descontar la inflación.

No se cargan las hojas de ganadería ni una fila de la hoja 3.6, que trae una nota donde debería ir el año.

### Aptitud del suelo

Son los mapas de la UPRA que hay en datos.gov.co para 20 cultivos. Se suma el área de cada clase por municipio. Varios evalúan una sola variedad o sistema, y `alcance` lo dice: el de arroz es el secano mecanizado, así que **no describe el arroz con riego** del Tolima.

## Valores vacíos

`python -m validate.auditar_nulos` busca vacíos, tablas sin datos, meses que faltan o están a medias y filas repetidas, y falla si aparece algo sin explicación. Los únicos vacíos aceptados son:

| Dónde | Por qué |
|---|---|
| `fact_produccion_agricola.rendimiento_t_ha` (2.258 filas) | Ese año no hubo cosecha: no hay rendimiento que calcular |
| Valor real y error de los años pronosticados | Todavía no ocurren |
| Referencia y factores de los años de validación | Solo se usan en los años por venir |
| Mínimo de 10.427 precios diarios de 2021 | El DANE lo entrega en cero |
| Mínimo de 579 precios mensuales | El DANE lo entrega en cero, o por encima del promedio |
| Mínimo y máximo de los precios del último día | El boletín solo trae el promedio. Se llenan cuando el servicio web los publica |
| Cambio frente al precio anterior en `v_precio_actual` | La serie no tiene un precio anterior |
| Cultivo de la manzana royal gala | Es importada: la EVA no la tiene |
| Commit o ejecución de una versión del modelo | Se entrenó con cambios sin guardar o en un equipo propio |

En las vistas de Power BI no hay más vacíos que el valor real de los años por venir, los mínimos que el DANE no publicó y el cambio de una serie que apenas empieza. Los meses que las fuentes no publicaron no aparecen como filas vacías, sino que no están: conviene saberlo al graficar una serie.

**Lo que no se pudo completar:** Nuevo Belén de Bajirá (27493) no está en el Censo de 2014 ni en los mapas de la UPRA, que son anteriores a su creación. No tiene fila en esas dos tablas. Barrancominas (94343) sí: usa los datos de Mapiripana, el código que tenía antes.

## Trazabilidad

`fuente_dato` guarda de cada fuente la fecha de versión, la de descarga, las filas, una huella SHA-256, la licencia y la completitud. De ahí salen `/api/catalogo`, `/api/calidad` y las fuentes que cita cada versión del modelo.
