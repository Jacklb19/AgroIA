# Tableros de Power BI

El informe que muestra la página está en [`powerbi/`](../powerbi/README.md): se escribe con código, lee los archivos que publica la propia página y no necesita la base ni una contraseña. Para cambiarlo, empieza por esa guía.

Esta sirve para otra cosa: hacer **un tablero propio** conectado a la base. Lee las **vistas** de PostgreSQL, nunca las tablas. Las vistas ya traen los nombres, las unidades y los cruces hechos, y ninguna columna sale vacía salvo tres casos: el valor real de los años que todavía no ocurren, un precio mínimo o máximo que el DANE no publicó y el cambio de una serie de precios que apenas empieza.

## 1. Conectar

En Power BI Desktop: **Obtener datos → Base de datos PostgreSQL**, modo **Importar**. Usa el rol `alpa_tableros`, que solo lee las vistas (`docs/alpa/base-de-datos.md` dice cómo habilitarlo). El de la web no sirve: cancela las consultas de más de 20 segundos e importar una vista grande tarda más. La contraseña se escribe en la ventana de Power BI; no la guardes en el `.pbix` ni en el repositorio.

Si el tablero ya existía, después de migrar y recargar la base usa **Actualizar**. Las cuatro vistas anteriores conservan sus nombres y columnas.

Para los colores del proyecto: **Vista → Temas → Examinar temas** y elige `web/powerbi-tema.json`.

## 2. Elegir las vistas

| Tablero | Vistas |
|---|---|
| Producción | `v_dashboard_agro` |
| Pronóstico | `v_pronosticos` |
| Calidad del modelo | `v_metricas_modelo`, `v_cobertura_modelo`, `v_predicciones_modelo` |
| Clima y sequía | `v_clima_municipal`, `v_alertas_climaticas`, `v_enso_mensual` |
| Lluvia medida por el IDEAM | `v_monitor_climatico` |
| Mercado | `v_precios_mayoristas`, `v_abastecimiento` |
| Precios de cada día | `v_precios_diarios`, `v_pronostico_precios`, `v_metricas_precios` |
| Insumos | `v_precios_insumos_departamento` (pesos), `v_precios_insumos` (índice) |
| Suelo | `v_aptitud_suelo`, `v_censo_agropecuario` |

Las columnas de cada una están en el [diccionario de datos](../docs/diccionario_datos.md).

## 3. Relacionar

- `v_municipio[codigo_divipola]` (uno) → `codigo_divipola` de las demás (varios). Usa los filtros de municipio, departamento y región de `v_municipio`.
- Un calendario por mes para las vistas mensuales, unido por `fecha` (el día 1 de cada mes), y uno por año para `v_dashboard_agro` y `v_pronosticos`.
- `v_precios_diarios` y `v_pronostico_precios` llevan un calendario por **día**: con el mensual solo cruzaría el día 1.
- `v_precios_insumos_departamento` no tiene municipio. Se filtra por `nombre_departamento`, que se escribe igual que en `v_municipio`.
- `v_metricas_precios` se relaciona solo con el producto.
- `v_metricas_modelo` y `v_cobertura_modelo` no se relacionan con ninguna: describen al modelo, no a un municipio.
- **`codigo_divipola` es texto.** Si Power BI lo convierte en número se pierde el cero inicial de Antioquia y Atlántico: cámbialo a *Texto* al importar.
- Para mapas, marca `latitud_centroide` y `longitud_centroide` como latitud y longitud. Es la cabecera del municipio.

## 4. Medidas

El rendimiento **no se promedia**: se divide la producción total entre el área total. El promedio simple le da el mismo peso a una finca que a un municipio arrocero.

```dax
Rendimiento t/ha =
DIVIDE ( SUM ( v_dashboard_agro[produccion_total_ton] ), SUM ( v_dashboard_agro[area_cosechada_ha] ) )

Pronóstico t/ha =            -- un municipio y un cultivo a la vez
CALCULATE ( AVERAGE ( v_pronosticos[rendimiento_predicho] ), v_pronosticos[escenario] = "Neutral" )

Error medio t/ha =           -- 2025, la cifra que publica el proyecto; sin el filtro de año promedia 2023 a 2025
CALCULATE ( AVERAGE ( v_predicciones_modelo[error_absoluto] ),
            v_predicciones_modelo[tipo] = "backtest", v_predicciones_modelo[anio] = 2025 )

Lluvia frente a lo normal % =
DIVIDE ( SUM ( v_clima_municipal[precipitacion_mm] ), SUM ( v_clima_municipal[precipitacion_normal_mm] ) ) - 1

Municipios en sequía =       -- del último mes visible; sin ese filtro cuenta toda la historia
VAR mes = MAX ( v_clima_municipal[fecha] )
RETURN CALCULATE ( DISTINCTCOUNT ( v_clima_municipal[codigo_divipola] ),
                   v_clima_municipal[spi_3] <= -1, v_clima_municipal[fecha] = mes )

Lluvia del año (mm por municipio) =     -- un año a la vez
AVERAGEX ( VALUES ( v_dashboard_agro[codigo_divipola] ), CALCULATE ( MAX ( v_dashboard_agro[precipitacion_mm_total] ) ) )
```

## 5. Evitar errores frecuentes

| Vista | Cuidado |
|---|---|
| `v_dashboard_agro` | Con `estado_cosecha = "Sin cosecha"` el rendimiento es 0, como lo publica la EVA. La medida de arriba lo maneja; un promedio no |
| `v_dashboard_agro` | El clima del año se repite en cada cultivo del municipio. **No lo sumes ni lo promedies:** en 2025 la suma sale 14 veces mayor. Usa la medida de arriba o `v_clima_municipal` |
| `v_pronosticos` | Trae tres filas por municipio, cultivo y año, una por escenario. Filtra siempre `escenario` |
| `v_pronosticos` | No sumes ni compares t/ha de cultivos distintos: el tomate rinde muchas veces más que el café |
| `v_precios_insumos` | Es un índice (enero de 2021 = 100), no pesos. Los `total_…` son índices de grupo: no los mezcles con los insumos |
| `v_precios_insumos_departamento` | Filtra **un insumo y una presentación**: un litro no se promedia con un bulto. Cada tipo de insumo se publica cada uno, dos o tres meses. Son pesos corrientes, y el promedio también se mueve si cambian las marcas (`numero_articulos`) |
| `v_alertas_climaticas` | Trae todos los meses, también los normales (`nivel_riesgo = "BAJO"`). Describe lo que ya ocurrió: no es una alerta oficial |
| `v_predicciones_modelo` | `rendimiento_real` y `error_absoluto` están vacíos en los años por venir. Para medir el error, filtra `tipo = "backtest"` |
| `v_metricas_modelo` | Una fila por método, horizonte y grupo de casos. Filtra `anios_adelante` y `casos_evaluados`: los errores no se suman ni se promedian |
| `v_cobertura_modelo` | Una fila por horizonte y año. Filtra `anios_adelante` y no la promedies |
| `v_clima_municipal` | Es una estimación en la cabecera, no una medición. `docs/alpa/datos.md` trae el error |
| `v_precios_mayoristas` | Es el precio en la central de abastos, no el que recibe quien produce |
| `v_precios_mayoristas` | Grafica **por producto**. Un promedio por cultivo no se compara entre antes y después de **febrero de 2023**: ese mes pasa de 35 a 197 productos, y el maíz, de 1.535 a 2.667 pesos por kilogramo solo por eso. También salta donde faltan productos: abril de 2023, agosto y diciembre de 2024, y abril de 2025 |
| `v_precios_diarios` | Hay un hueco en los fines de semana y en los días sin mercado: no es un cero. `precio_min_cop_kg` puede venir vacío; `rango_publicado` dice qué trajo la fuente |
| `v_pronostico_precios` | Trae diez filas por mercado y producto. Muestra siempre el rango y `metodo`: «Repetir el último precio» significa que ahí el modelo no aporta |
| `v_pronostico_precios` | El rango contuvo el precio 7 de cada 10 veces en la prueba. [Qué tan bueno es](../docs/alpa/precios.md#qué-tan-bueno-es) |
| `v_metricas_precios` | Con `mejora_pct` negativa, el modelo falla más que repetir el último precio |
| `v_abastecimiento` | Faltan meses enteros (2021 y otros 15). Un total anual solo se compara entre años con los mismos meses. [Lista completa](../docs/alpa/datos.md#precios-y-abastecimiento) |
| `v_monitor_climatico` | Faltan 10 meses en los que el IDEAM perdió lecturas, y otros tienen muy pocas estaciones: diciembre de 2023 tiene una y abril de 2024, dos. Muestra al lado `DISTINCTCOUNT ( v_monitor_climatico[nombre_estacion] )`. Para una serie sin cortes, `v_clima_municipal`. [Lista completa](../docs/alpa/datos.md#lluvia-medida-en-estaciones) |
| Todas las que tienen región | Es la del departamento completo: Pasto aparece en Pacífico |
| `v_censo_agropecuario` | Es de 2014 |

## 6. Mostrar otro informe en la página

La dirección del informe y el nombre de sus páginas están en `app/components/tableros.js`.

- Se obtiene en powerbi.com con **Archivo → Insertar informe → Publicar en la web**. Eso lo hace visible para cualquiera: no incluyas nada que no sea público.
- La copia pública se actualiza sola después del modelo semántico, con hasta una hora de retraso.
