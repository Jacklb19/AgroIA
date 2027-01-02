# Diccionario de datos — Alpa

Definición completa de cada variable en las tablas de la base de datos PostgreSQL.  
Motor: **PostgreSQL** (probado en 15, 16 y 17) · Esquema: **estrella**

«Nulo: Sí» dice lo que permite la columna, no que falten datos: `python -m validate.auditar_nulos` comprueba cuáles tienen vacíos y por qué. Una prueba (`tests/test_diccionario.py`) verifica que este documento liste las mismas tablas, columnas y vistas que la base.

---

## Tablas de Dimensión

---

### `dim_region_natural`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_region` | SERIAL (PK) | No | Identificador único de la región natural |
| `nombre_region` | VARCHAR(50) | No | Nombre de la región: Andina, Caribe, Pacífico, Orinoquía, Amazonía |

**Valores posibles:**

| id_region | nombre_region |
|-----------|--------------|
| 1 | Andina |
| 2 | Caribe |
| 3 | Pacífico |
| 4 | Orinoquía |
| 5 | Amazonía |

---

### `dim_municipio`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_municipio` | CHAR(5) (PK) | No | Código DIVIPOLA oficial del municipio (ej. `11001` para Bogotá) |
| `nombre_municipio` | VARCHAR(100) | No | Nombre oficial del municipio |
| `id_departamento` | CHAR(2) | No | Primeros 2 dígitos del código DIVIPOLA (código del departamento) |
| `nombre_departamento` | VARCHAR(100) | No | Nombre oficial del departamento |
| `id_region` | INT (FK) | Sí | Referencia a `dim_region_natural.id_region` |
| `latitud_centroide` | DOUBLE PRECISION | Sí | Latitud de la cabecera municipal según DIVIPOLA (WGS84) |
| `longitud_centroide` | DOUBLE PRECISION | Sí | Longitud de la cabecera municipal según DIVIPOLA (WGS84) |
| `altitud_msnm` | DOUBLE PRECISION | Sí | Altitud de la cabecera, en metros (Copernicus DEM de 90 m) |

---

### `dim_tiempo`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_tiempo` | SERIAL (PK) | No | Identificador secuencial único del período |
| `fecha` | DATE | No | Primer día del mes (ej. `2024-01-01`) — UNIQUE |
| `anio` | SMALLINT | No | Año (ej. `2024`) |
| `mes` | SMALLINT | No | Mes 1–12 |
| `trimestre` | SMALLINT | No | Trimestre 1–4 |
| `semestre` | CHAR(1) | No | `A` (Ene–Jun) o `B` (Jul–Dic) |
| `nombre_mes` | VARCHAR(20) | No | Nombre del mes en español (ej. `Enero`) |
| `es_anio_nino` | BOOLEAN | No | `TRUE` si ese año fue clasificado como El Niño según NOAA |
| `es_cierre_anual` | BOOLEAN | No | `TRUE` en diciembre: el período al que se asignan los datos anuales |

---

### `dim_cultivo`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_cultivo` | SERIAL (PK) | No | Identificador único del cultivo |
| `nombre_cultivo` | VARCHAR(100) | No | Nombre del cultivo tal como viene de la fuente |
| `nombre_normalizado` | VARCHAR(100) | No | Nombre en mayúsculas sin tildes — UNIQUE (ej. `MAIZ`) |
| `tipo_ciclo` | VARCHAR(20) | Sí | `transitorio` o `permanente` |
| `familia_botanica` | VARCHAR(100) | Sí | Grupo de cultivo (ej. `Cereales`, `Frutas`) |

---

### `dim_estacion_ideam`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_estacion` | VARCHAR(20) (PK) | No | Código único de la estación IDEAM |
| `nombre_estacion` | VARCHAR(150) | Sí | Nombre oficial de la estación |
| `tipo_estacion` | VARCHAR(50) | Sí | Categoría: `Climatológica`, `Pluviométrica`, `Hidrológica`, etc. |
| `latitud` | DOUBLE PRECISION | Sí | Latitud geográfica de la estación (WGS84) |
| `longitud` | DOUBLE PRECISION | Sí | Longitud geográfica de la estación (WGS84) |
| `altitud_msnm` | DOUBLE PRECISION | Sí | Altitud en metros sobre el nivel del mar |
| `id_municipio` | CHAR(5) (FK) | Sí | Municipio que declara el IDEAM; si el nombre no se reconoce, el de la cabecera más cercana |
| `estado_activa` | BOOLEAN | Sí | `TRUE` si la estación está activa actualmente |

---

### `dim_central_abastos`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_central` | SERIAL (PK) | No | Identificador único de la central de abastos |
| `nombre_central` | VARCHAR(150) | No | Nombre del mercado en el SIPSA (ej. `Bogotá, D.C., Corabastos`) |
| `ciudad` | VARCHAR(100) | No | Ciudad donde se ubica |
| `id_municipio` | CHAR(5) (FK) | Sí | Municipio asociado |
| `id_departamento` | CHAR(2) | Sí | Código del departamento, copiado de `dim_municipio` para filtrar mercados sin otro cruce |
| `nombre_departamento` | VARCHAR(100) | Sí | Nombre del departamento, copiado de `dim_municipio` |

---

## Tablas de Hechos (Fact Tables)

---

### `fact_produccion_agricola`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_municipio` | CHAR(5) (FK) | No | Municipio de la cosecha |
| `id_cultivo` | INT (FK) | No | Cultivo cosechado |
| `id_tiempo` | INT (FK) | No | Período (año del registro) |
| `area_sembrada_ha` | DOUBLE PRECISION | Sí | Hectáreas sembradas ese año |
| `area_cosechada_ha` | DOUBLE PRECISION | Sí | Hectáreas efectivamente cosechadas |
| `produccion_total_ton` | DOUBLE PRECISION | Sí | Producción total en toneladas |
| `rendimiento_t_ha` | DOUBLE PRECISION | Sí | Producción entre área cosechada, en t/ha. Vacío si ese año no hubo cosecha |
| `fuente_origen` | VARCHAR(50) | Sí | Fuente del dato |

**Restricción única**: `(id_municipio, id_cultivo, id_tiempo)`

---

### `fact_clima_mensual`

Lluvia **medida** en estaciones automáticas del IDEAM. Solo están los meses completos y creíbles.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_estacion` | VARCHAR(20) (FK) | No | Estación del IDEAM |
| `id_municipio` | CHAR(5) (FK) | No | Municipio de la estación |
| `id_tiempo` | INT (FK) | No | Mes |
| `precipitacion_mm` | DOUBLE PRECISION | Sí | Lluvia medida, en milímetros |
| `temperatura_media_c` | DOUBLE PRECISION | Sí | Temperatura media **estimada** en el punto de la estación, en °C |
| `temperatura_max_c` | DOUBLE PRECISION | Sí | Máxima media estimada, en °C |
| `temperatura_min_c` | DOUBLE PRECISION | Sí | Mínima media estimada, en °C |
| `humedad_relativa_pct` | DOUBLE PRECISION | Sí | Humedad relativa estimada (%) |
| `brillo_solar_horas_dia` | DOUBLE PRECISION | Sí | Horas de sol al día, estimadas |
| `temperatura_estimada` | BOOLEAN | No | `TRUE`: temperatura, humedad y brillo solar son estimados, no medidos |

**Restricción única**: `(id_estacion, id_tiempo)`

---

### `fact_clima_municipio`

Clima mensual completo en la cabecera de cada municipio. Es una **estimación**: [Datos](alpa/datos.md) explica el método y su error.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_municipio` | CHAR(5) (PK, FK) | No | Municipio |
| `id_tiempo` | INT (PK, FK) | No | Mes |
| `precipitacion_mm` | DOUBLE PRECISION | No | Lluvia del mes, en milímetros (CHIRPS v3) |
| `precipitacion_normal_mm` | DOUBLE PRECISION | No | Lluvia promedio de ese mes entre 1991 y 2020 |
| `spi_3` | DOUBLE PRECISION | No | Índice Estandarizado de Precipitación de tres meses: por debajo de −1 hay sequía |
| `clase_spi` | VARCHAR(30) | No | Clase del SPI según la OMM, de `Sequía extrema` a `Extremadamente húmedo` |
| `percentil_lluvia_3m` | DOUBLE PRECISION | No | De cada 100 años normales, en cuántos llueve eso o menos en los mismos tres meses |
| `temperatura_media_c` | DOUBLE PRECISION | No | Temperatura media, en °C |
| `temperatura_max_c` | DOUBLE PRECISION | No | Promedio de las máximas diarias, en °C |
| `temperatura_min_c` | DOUBLE PRECISION | No | Promedio de las mínimas diarias, en °C |
| `anomalia_temperatura_c` | DOUBLE PRECISION | No | Diferencia con la temperatura normal de ese mes (1991-2020) |
| `humedad_relativa_pct` | DOUBLE PRECISION | No | Humedad relativa media (%) |
| `brillo_solar_horas_dia` | DOUBLE PRECISION | No | Horas de sol al día |

---

### `dim_producto_mayorista`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_producto` | SERIAL (PK) | No | Identificador del producto |
| `nombre_producto` | VARCHAR(100) | No | Nombre en el SIPSA, por ejemplo `Papa criolla` — UNIQUE |
| `id_cultivo` | INT (FK) | No | Cultivo de la EVA al que corresponde, por ejemplo `Papa` |

---

### `fact_precios_mayoristas`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_central` | INT (FK) | No | Mercado donde se reportó el precio |
| `id_producto` | INT (FK) | No | Producto del SIPSA |
| `id_cultivo` | INT (FK) | No | Cultivo de ese producto |
| `id_tiempo` | INT (FK) | No | Mes |
| `precio_min_cop_kg` | DOUBLE PRECISION | Sí | Precio más bajo del mes, en COP/kg. Vacío si el DANE lo publicó en cero o por encima del promedio |
| `precio_max_cop_kg` | DOUBLE PRECISION | Sí | Precio más alto del mes, en COP/kg |
| `precio_promedio_cop_kg` | DOUBLE PRECISION | Sí | Precio promedio del mes, en COP/kg |

**Restricción única**: `(id_central, id_producto, id_tiempo)`

---

### `dim_producto_precio`

Productos con precio diario. Los que también tienen precio mensual se llaman igual en `dim_producto_mayorista`.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_producto` | SERIAL (PK) | No | Identificador del producto |
| `nombre` | VARCHAR(100) | No | Nombre en el SIPSA, por ejemplo `Papa criolla` |
| `nombre_normalizado` | VARCHAR(100) | No | En mayúsculas y sin tildes — UNIQUE. Identifica el producto aunque la fuente cambie cómo lo escribe |
| `grupo` | VARCHAR(60) | Sí | Grupo del SIPSA, por ejemplo `Frutas` |
| `id_cultivo` | INT (FK) | Sí | Cultivo de la EVA. Vacío en la manzana importada, que no es una cosecha del país |

---

### `fact_precio_diario`

Precio mayorista de cada día, en pesos por kilogramo. Los mercados son los mismos de los precios mensuales.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | BIGSERIAL (PK) | No | Identificador de fila |
| `id_central` | INT (FK) | No | Mercado |
| `id_producto` | INT (FK) | No | Producto de `dim_producto_precio` |
| `fecha` | DATE | No | Día del precio |
| `precio_min_kg` | DOUBLE PRECISION | Sí | Precio más bajo del día. Vacío si el DANE no lo publicó o lo entregó en cero |
| `precio_max_kg` | DOUBLE PRECISION | Sí | Precio más alto del día. Vacío en los días que solo están en el boletín en Excel |
| `precio_prom_kg` | DOUBLE PRECISION | No | Precio promedio del día |
| `fuente` | VARCHAR(10) | No | `soap`: servicio web del SIPSA. `excel`: boletín del día, hasta que el servicio web lo publique |
| `ingested_at` | TIMESTAMPTZ | No | Cuándo se cargó o se corrigió la fila |

**Restricción única**: `(id_producto, id_central, fecha)`

---

### `fact_abastecimiento`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_central` | INT (PK, FK) | No | Mercado al que llegó el producto |
| `id_producto` | INT (PK, FK) | No | Producto del SIPSA |
| `id_tiempo` | INT (PK, FK) | No | Mes |
| `toneladas` | DOUBLE PRECISION | No | Toneladas que ingresaron ese mes |

---

### `fact_aptitud_suelo`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_municipio` | CHAR(5) (FK) | No | Municipio evaluado |
| `id_cultivo` | INT (FK) | Sí | Cultivo evaluado |
| `clase_aptitud` | VARCHAR(20) | Sí | `alta`, `moderada`, `marginal` o `no_apta`: la clase que ocupa más área del municipio |
| `alcance` | VARCHAR(100) | Sí | Variedad o sistema que evalúa el mapa, por ejemplo `Aguacate Hass` |
| `pct_alta` | DOUBLE PRECISION | Sí | Porcentaje del municipio con aptitud alta. Las cinco columnas `pct_` suman 100 |
| `pct_media` | DOUBLE PRECISION | Sí | Porcentaje con aptitud media |
| `pct_baja` | DOUBLE PRECISION | Sí | Porcentaje con aptitud baja |
| `pct_no_apta` | DOUBLE PRECISION | Sí | Porcentaje no apto |
| `pct_exclusion_legal` | DOUBLE PRECISION | Sí | Porcentaje donde la ley no permite cultivar; en la clase cuenta como no apto |

---

### `fact_censo_agropecuario`

Uso del suelo según el Censo Nacional Agropecuario de 2014, en hectáreas.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_municipio` | CHAR(5) (FK) | No | Municipio |
| `id_tiempo` | INT (FK) | Sí | Periodo del censo en el calendario |
| `anio_censo` | SMALLINT | No | 2014 |
| `area_total_ha` | DOUBLE PRECISION | Sí | Área rural censada |
| `area_bosques_ha` | DOUBLE PRECISION | Sí | Bosques naturales |
| `area_agropecuaria_ha` | DOUBLE PRECISION | Sí | Uso agropecuario: agrícola, pastos, rastrojo e infraestructura |
| `area_no_agropecuaria_ha` | DOUBLE PRECISION | Sí | Uso no agropecuario |
| `area_otros_usos_ha` | DOUBLE PRECISION | Sí | Otros usos |
| `area_pastos_ha` | DOUBLE PRECISION | Sí | Pastos |
| `area_rastrojo_ha` | DOUBLE PRECISION | Sí | Tierra que se dejó de trabajar y se cubre de maleza |
| `area_agricola_ha` | DOUBLE PRECISION | Sí | Cultivos, descanso y barbecho |
| `area_infraestructura_ha` | DOUBLE PRECISION | Sí | Infraestructura agropecuaria |
| `area_cultivos_ha` | DOUBLE PRECISION | Sí | Cultivos |
| `area_descanso_ha` | DOUBLE PRECISION | Sí | Tierra en descanso |
| `area_barbecho_ha` | DOUBLE PRECISION | Sí | Tierra en barbecho |

---

### `fact_alerta_enso`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_tiempo` | INT (FK) | No | Período mensual |
| `id_region` | INT (FK) | No | Región natural afectada |
| `fase_enso` | VARCHAR(20) | Sí | `El Niño` (ONI desde +0,5), `La Niña` (hasta −0,5) o `Neutro`, trimestre a trimestre. La NOAA solo declara un episodio tras cinco trimestres seguidos; aquí no se exige |
| `indice_oni` | DOUBLE PRECISION | Sí | Oceanic Niño Index de NOAA, en °C (≥ 0,5 El Niño; ≤ −0,5 La Niña) |
| `fuente_origen` | VARCHAR(100) | Sí | Fuente: `NOAA`, `IDEAM`, `sintetico` |
| `es_sintetico` | BOOLEAN | No | `TRUE` si el dato fue generado sintéticamente para completar brechas |

---

### `fact_precios_insumos`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_tiempo` | INT (FK) | No | Período mensual |
| `tipo_insumo` | VARCHAR(50) | Sí | `fertilizante`, `herbicida`, `fungicida`, `insecticida` o `agregado` (índices de grupo que publica la UPRA) |
| `nombre_insumo` | VARCHAR(100) | Sí | Nombre específico del insumo |
| `precio_cop_unidad` | DOUBLE PRECISION | Sí | Índice de precios, enero de 2021 = 100. **No son pesos**, pese al nombre de la columna |
| `unidad_medida` | VARCHAR(50) | Sí | `Índice (enero de 2021 = 100)` |
| `id_region` | INT (FK) | Sí | Región. El índice es nacional: el valor se repite en las cinco |
| `fuente_origen` | VARCHAR(100) | Sí | Fuente del dato |
| `es_sintetico` | BOOLEAN | No | `TRUE` si el dato fue generado sintéticamente |

---

### `dim_insumo`

Insumos, jornales, arriendos y servicios con precio en pesos. Cada presentación es un insumo distinto.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_insumo` | SERIAL (PK) | No | Identificador del insumo |
| `tipo_insumo` | VARCHAR(40) | No | `fertilizante`, `herbicida`, `jornal`, `arriendo de tierra`, `servicio agrícola`, entre otros |
| `nombre_insumo` | VARCHAR(200) | No | Nombre en el SIPSA |
| `presentacion` | VARCHAR(80) | No | Lo que se compra por ese precio: bulto, litro. `No aplica` en jornales, arriendos y servicios: ahí lo dice el nombre |

**Restricción única**: `(tipo_insumo, nombre_insumo, presentacion)`

---

### `fact_precio_insumo_departamento`

Precio al por menor de cada insumo por departamento y mes, en pesos corrientes.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_insumo` | INT (PK, FK) | No | Insumo |
| `id_departamento` | CHAR(2) (PK) | No | Código DANE del departamento |
| `id_tiempo` | INT (PK, FK) | No | Mes |
| `precio_cop` | DOUBLE PRECISION | No | Promedio simple de las marcas que el DANE encontró ese mes. Si cambian las marcas, el promedio también |
| `numero_articulos` | SMALLINT | No | Cuántas marcas entraron en el promedio |

---

## Tablas de Predicciones del Modelo IA

---

### `model_version`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_version` | SERIAL (PK) | No | Identificador de versión del modelo |
| `nombre_modelo` | VARCHAR(100) | No | `xgboost_pronostico` (rendimiento) o `xgboost_precio_diario`. Una base antigua puede tener versiones de modelos retirados |
| `fecha_entrenamiento` | TIMESTAMPTZ | Sí | Fecha y hora de entrenamiento |
| `metricas_json` | JSONB | Sí | Errores del modelo y de los métodos sencillos en los mismos casos, cobertura del rango, parámetros y peso de las variables |
| `activo` | BOOLEAN | No | `TRUE` si es la versión que lee la web. Solo puede haber una por modelo |
| `fecha_corte` | DATE | Sí | Fecha de la información más reciente que usó el modelo (no es el año pronosticado) |
| `fuentes` | JSONB | Sí | Lista de `{nombre, fecha_disponible, referencia, fecha_es_consulta}`; la base rechaza listas sin los tres primeros. `fecha_es_consulta` es verdadero si la fuente no declara versión y la fecha es la de la descarga |
| `commit_codigo` | VARCHAR(40) | Sí | Commit del código que entrenó la versión |
| `ejecucion` | VARCHAR(200) | Sí | Instancia de ModelArts que la entrenó. Vacío: se entrenó en un equipo. `ensayo-local`: prueba de la imagen de ModelArts en un equipo |

---

### `pred_pronostico`

Es la tabla que alimenta la ficha municipal.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | BIGSERIAL (PK) | No | Identificador de fila |
| `id_version` | INT (FK) | No | Versión del modelo que la generó |
| `id_municipio` | CHAR(5) (FK) | No | Municipio |
| `id_cultivo` | INT (FK) | No | Cultivo |
| `anio` | SMALLINT | No | Año pronosticado o evaluado |
| `tipo` | VARCHAR(12) | No | `backtest` (año ya ocurrido, predicho sin conocerlo) o `pronostico` |
| `escenario` | VARCHAR(10) | No | `Real` en backtest; `Neutral`, `El Niño` o `La Niña` en pronóstico |
| `rendimiento_predicho` | DOUBLE PRECISION | No | t/ha |
| `limite_inferior` / `limite_superior` | DOUBLE PRECISION | Sí | Rango probable del 90 % (t/ha) |
| `rendimiento_real` | DOUBLE PRECISION | Sí | Valor observado; solo en backtest |
| `shap_top` | JSONB | Sí | Factores que más pesaron |
| `referencia_t_ha` | DOUBLE PRECISION | Sí | Último rendimiento observado que el modelo aceptó y que ya se conocía en la fecha de corte; decide la prioridad de revisión |
| `referencia_anio` | SMALLINT | Sí | Año de esa referencia, siempre anterior a `anio`. Las dos columnas van juntas o vacías |

**Restricción única**: `(id_version, id_municipio, id_cultivo, anio, escenario)`

---

### `pred_precio`

Pronóstico vigente del precio diario, de uno a diez días de mercado. Cada corrida reemplaza al anterior.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | BIGSERIAL (PK) | No | Identificador de fila |
| `id_central` | INT (FK) | No | Mercado |
| `id_producto` | INT (FK) | No | Producto de `dim_producto_precio` |
| `fecha_objetivo` | DATE | No | Día pronosticado |
| `horizonte_dias` | SMALLINT | No | Días de mercado después del último día con precios: de lunes a viernes, sin Año Nuevo, jueves y viernes santos ni Navidad |
| `fecha_base` | DATE | No | Fecha del último precio de la serie, del que parte el pronóstico |
| `precio_base_kg` | DOUBLE PRECISION | No | Ese último precio, en COP/kg |
| `precio_pred_kg` | DOUBLE PRECISION | No | Precio pronosticado, en COP/kg |
| `p10_kg` | DOUBLE PRECISION | Sí | Límite inferior del rango. Busca contener el precio 8 de cada 10 veces; cuántas lo logró en la prueba está en `model_version.metricas_json` |
| `p90_kg` | DOUBLE PRECISION | Sí | Límite superior del rango |
| `metodo` | VARCHAR(30) | No | `xgboost`, o `naive` (repetir el último precio) donde el modelo no lo supera en la validación |
| `confianza` | VARCHAR(10) | No | `alta` si el modelo falla al menos 10 % menos que repetir el último precio; `media` si falla entre 5 y 10 % menos; `baja` si se repite el último precio |
| `id_version` | INT (FK) | Sí | Versión del modelo que lo generó |
| `generado_at` | TIMESTAMPTZ | No | Cuándo se generó |

**Restricción única**: `(id_producto, id_central, fecha_objetivo)`

---

### `informe_precio_diario`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `fecha` | DATE (PK) | No | Día que resume |
| `payload` | JSONB | No | Cobertura, mayores subidas y bajadas, brechas entre mercados, resumen por departamento y todos los precios atípicos |
| `generado_at` | TIMESTAMPTZ | No | Cuándo se generó |

---

Las tres tablas que siguen son de modelos anteriores. La web y los tableros nuevos ya no las usan.

### `pred_rendimiento`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de predicción |
| `id_municipio` | CHAR(5) (FK) | No | Municipio de la predicción |
| `id_cultivo` | INT (FK) | No | Cultivo predicho |
| `id_tiempo` | INT (FK) | No | Período predicho |
| `rendimiento_predicho_t_ha` | DOUBLE PRECISION | Sí | Rendimiento predicho por el modelo (t/ha) |
| `intervalo_confianza_inferior` | DOUBLE PRECISION | Sí | Límite inferior: predicción − MAE |
| `intervalo_confianza_superior` | DOUBLE PRECISION | Sí | Límite superior: predicción + MAE |
| `id_version` | INT (FK) | Sí | Versión del modelo que generó la predicción |
| `shap_top` | JSONB | Sí | Top-3 variables SHAP con sus valores de impacto |
| `es_anomalia` | BOOLEAN | Sí | `TRUE` si `models/detect_anomalies.py` la marcó como atípica |
| `anomalia_score` | DOUBLE PRECISION | Sí | Puntaje de esa detección |

---

### `pred_alerta_climatica`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de alerta |
| `id_municipio` | CHAR(5) (FK) | No | Municipio afectado |
| `id_tiempo` | INT (FK) | No | Período de la alerta |
| `nivel_riesgo` | VARCHAR(10) | Sí | `BAJO`, `MEDIO` o `ALTO` |
| `tipo_evento` | VARCHAR(30) | Sí | Descripción del tipo de evento climático |
| `score_probabilidad` | DOUBLE PRECISION | Sí | Probabilidad del evento (0–1) |
| `descripcion_generada` | TEXT | Sí | Texto descriptivo generado automáticamente de la alerta |
| `activa` | BOOLEAN | Sí | `TRUE` si la alerta está vigente |
| `id_version` | INT (FK) | Sí | Versión del modelo |

---

### `pred_clima_forecast`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador de fila |
| `id_municipio` | CHAR(5) (FK) | No | Municipio |
| `fecha` | DATE | No | Mes estimado |
| `horizonte_meses` | SMALLINT | No | Meses de anticipación |
| `precipitacion_mm` | DOUBLE PRECISION | Sí | Lluvia estimada |
| `temperatura_med_c` | DOUBLE PRECISION | Sí | Temperatura media estimada |
| `metodo` | VARCHAR(50) | No | Cómo se calculó |
| `fecha_calculo` | TIMESTAMPTZ | No | Cuándo se calculó |

---

## Tablas del Asistente IA

---

La web ya no escribe en `chat_session` ni en `chat_message`: guardaba preguntas que nada leía. Las tablas siguen por compatibilidad con la versión anterior, y lo que tengan se borra a mano cuando el equipo lo decida. `chat_rate` sí se usa, para el límite diario.

### `chat_session`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_session` | UUID (PK) | No | Identificador único de la sesión de chat |
| `user_label` | VARCHAR(120) | Sí | Etiqueta o nombre del usuario |
| `creada_at` | TIMESTAMPTZ | No | Fecha y hora de creación de la sesión |
| `ultima_at` | TIMESTAMPTZ | No | Fecha y hora del último mensaje |

---

### `chat_message`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador del mensaje |
| `id_session` | UUID (FK) | No | Sesión a la que pertenece el mensaje |
| `role` | VARCHAR(15) | No | `user`, `assistant` o `tool` |
| `content` | TEXT | Sí | Contenido del mensaje |
| `metadata` | JSONB | Sí | Metadatos del mensaje (context, tool_calls, etc.) |
| `creada_at` | TIMESTAMPTZ | No | Fecha y hora del mensaje |

---

### `chat_rate`

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `clave` | TEXT (PK) | No | `global` o el hash con sal de la IP (la IP no se guarda) |
| `dia` | DATE (PK) | No | Día del conteo |
| `n` | INT | No | Mensajes contados; `global` no incluye los rechazados por el límite de un visitante |

---

## Procedencia

---

### `fuente_dato`

Una fila por fuente, con lo que se sabe de su última carga. De aquí salen `/api/catalogo`, `/api/calidad` y la procedencia de cada versión del modelo.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id_fuente` | VARCHAR(40) (PK) | No | Identificador en datos.gov.co o nombre corto (`ONI`, `SIPSA`, `SIPRA`) |
| `nombre` | TEXT | No | Nombre de la fuente |
| `entidad` | TEXT | No | Quién la publica |
| `referencia` | TEXT | No | Página o archivo de donde se descargó |
| `licencia` | TEXT | Sí | Licencia declarada |
| `tabla` | VARCHAR(63) | Sí | Tabla que alimenta |
| `nivel` | TEXT | Sí | Detalle geográfico: municipio, estación, central de abastos, país |
| `periodo` | TEXT | Sí | Periodo que cubren los datos, por ejemplo `2019-2025` |
| `unidad` | TEXT | Sí | Unidad de la variable principal |
| `fecha_version` | DATE | Sí | Última actualización que declara la fuente. Si no declara ninguna, la fecha de descarga |
| `fecha_disponible` | DATE | Sí | Desde cuándo estaba disponible esa versión; respalda la fecha de corte del modelo |
| `fecha_descarga` | DATE | No | Cuándo se descargó |
| `filas_origen` | BIGINT | Sí | Filas descargadas. En `SIPSA-DIARIO`, que llega por dos vías, las que hay en la tabla |
| `sha256` | CHAR(64) | Sí | Huella del archivo, para repetir la carga con los mismos datos. En `SIPSA-DIARIO`, de los precios cargados |
| `es_sintetico` | BOOLEAN | No | `TRUE` si no son datos reales; la API no los publica ni los cuenta |
| `calidad` | JSONB | Sí | `{completitud_pct: {columna: %}, duplicados: n}` |

---

### `ingest_run`

Una fila por intento de carga de los precios diarios. La web no la lee, porque guarda errores internos: para mostrarla está la vista `v_ingest_run`.

| Columna | Tipo | Nulo | Descripción |
|---------|------|:----:|-------------|
| `id` | SERIAL (PK) | No | Identificador del intento |
| `fuente` | VARCHAR(30) | No | Etapa: `sipsa_excel` (boletín), `sipsa_soap` (servicio web), `forecast_precio` (pronóstico) o `informe_precio` |
| `started_at` | TIMESTAMPTZ | No | Cuándo empezó |
| `finished_at` | TIMESTAMPTZ | Sí | Cuándo terminó. Vacío si sigue en curso o se interrumpió |
| `status` | VARCHAR(20) | No | `running`, `ok`, `sin_cambios` o `error` |
| `filas_nuevas` | INT | Sí | Filas nuevas o corregidas |
| `fecha_dato_max` | DATE | Sí | Día más reciente que trajo la fuente |
| `source_last_modified` | TIMESTAMPTZ | Sí | Cuándo publicó el DANE el archivo, según su servidor. El servicio web no lo dice |
| `source_ref` | VARCHAR(200) | Sí | Archivo u operación que se consultó |
| `error` | TEXT | Sí | Mensaje interno del fallo |

---

## Control de migraciones

`schema_migrations` registra las migraciones aplicadas y `schema_repetibles` las vistas y permisos. Se administran con `python -m load.migrate`: ver [Base de datos](alpa/base-de-datos.md).

---

## Vistas SQL (Power BI)

Ninguna columna sale vacía, salvo el valor real de un año que todavía no ocurre, el mínimo o el máximo de un precio que el DANE
no publicó y las variaciones de una serie que apenas empieza. La guía para armar tableros está en
[POWERBI_INTEGRATION.md](../web/POWERBI_INTEGRATION.md).

| Vista | Una fila por | Contenido |
|-------|--------------|-----------|
| `v_municipio` | municipio | Nombre, departamento, región, coordenadas y altitud |
| `v_dashboard_agro` | municipio, cultivo y año | Área, producción, rendimiento y clima de ese año |
| `v_clima_municipal` | municipio y mes | Lluvia, sequía, temperatura, humedad, sol y fase de El Niño |
| `v_monitor_climatico` | estación y mes | Lluvia medida por el IDEAM |
| `v_enso_mensual` | mes | Fase de El Niño / La Niña e índice ONI |
| `v_alertas_climaticas` | municipio y mes | Nivel de riesgo (`BAJO`, `MEDIO`, `ALTO`) por sequía o exceso de lluvia, según el SPI |
| `v_pronosticos` | municipio, cultivo, año y escenario | Pronóstico, rango, referencia y prioridad de revisión |
| `v_predicciones_modelo` | municipio, cultivo y año | Real y pronosticado de la versión activa |
| `v_metricas_modelo` | horizonte, grupo de casos y método | Error del modelo y de dos métodos sencillos en los mismos casos |
| `v_cobertura_modelo` | horizonte y año | Parte de los valores reales que cayó dentro del rango |
| `v_precios_mayoristas` | mercado, producto y mes | Precio en COP/kg |
| `v_precios_diarios` | mercado, producto y día | Mínimo, máximo y promedio en COP/kg. `rango_publicado` dice cuáles trajo la fuente |
| `v_pronostico_precios` | mercado, producto y día por venir | Precio pronosticado, rango, método y confianza |
| `v_metricas_precios` | producto | Error del modelo de precios y de repetir el último precio, en los mismos casos |
| `v_precio_actual` | mercado y producto | Último precio y su cambio frente al anterior y al de una semana antes. La usa la web |
| `v_ingest_run` | intento de carga | Bitácora de los precios diarios, sin los errores internos |
| `v_abastecimiento` | mercado, producto y mes | Toneladas que ingresaron |
| `v_precios_insumos` | insumo y mes | Índice de precios (enero de 2021 = 100) |
| `v_precios_insumos_departamento` | departamento, insumo, presentación y mes | Precio en pesos |
| `v_aptitud_suelo` | municipio y cultivo | Clase de aptitud y porcentajes |
| `v_censo_agropecuario` | municipio | Uso del suelo en 2014 |
