# Precios de cada día y su pronóstico

`run_prices.py` carga los precios mayoristas del SIPSA (DANE), pronostica los diez días de mercado siguientes y escribe el informe del día. Normalmente lo corre GitHub: ver [Actualización automática](actualizacion.md).

```bash
pip install -r requirements-precios.txt -c requirements.lock    # no necesita el resto del proyecto

python run_prices.py                      # lo que haya nuevo
python run_prices.py --mode historial     # todo el historial, desde febrero de 2020: descarga unos 300 MB
python run_prices.py --mode pronostico    # repite la validación del modelo y el pronóstico
python run_prices.py --mode informe       # rehace los informes guardados y el del último día
python run_prices.py --mode catalogo      # pone al día el catálogo de fuentes con lo que ya está cargado
```

Se puede repetir cuantas veces haga falta: si no hay nada nuevo, no cambia ninguna fila. Necesita cerca de 1,5 GB de memoria.

## De dónde salen

| Fuente | Cuándo | Qué trae |
|---|---|---|
| [Boletín en Excel](https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa/componente-precios-mayoristas) | Cada día de mercado, cerca del mediodía | 36 productos en unos quince mercados, solo con el promedio |
| Servicio web (`promediosSipsaParcial`) | Lo mismo, más tarde y completo | 36 productos en 24 mercados, con mínimo, máximo y promedio |

- El servicio web gana siempre. El boletín llena el día mientras tanto, y `fact_precio_diario.fuente` dice de cuál vino cada fila.
- El servicio web solo entrega el historial entero. Se descarga cuando va por detrás del boletín y una vez por semana, para recoger las correcciones del DANE.
- **Un mercado es una sola fila.** Los precios diarios y los mensuales comparten `dim_central_abastos`, y el boletín se traduce a esos nombres (`config/precios.py`). Barranquilla y Valledupar no se toman del boletín, porque ahí son el promedio de dos mercados.
- Al terminar cada carga se anota en `fuente_dato` hasta qué día hay precios y cuántos son, contando la tabla: así el catálogo incluye también lo del boletín.
- Cada producto apunta al cultivo de la EVA, igual que en los mensuales. Solo queda sin cultivo la manzana royal gala, que es importada.
- Un mínimo o un máximo que el DANE no publicó queda vacío. Les pasa a las filas del boletín, hasta que llega el servicio web, y a 10.427 de 2021, que la fuente trae con el mínimo en cero. En `v_precios_diarios`, `rango_publicado` dice qué trajo cada fila.

**Días sin precios.** El SIPSA no publica los fines de semana, el 1 de enero, el jueves y el viernes santos ni el 25 de diciembre. En los demás festivos sí. En 2020 y 2021 también hubo precios el jueves santo. Faltan además, sin una regla, el 28 al 31 de diciembre de 2020, el 1 de octubre de 2021 y el 19 de abril de 2024.

## El pronóstico

Un solo modelo XGBoost para todas las series estima cuánto cambia cada precio de uno a diez días de mercado. Se compara siempre con lo más sencillo que se puede hacer: **repetir el último precio**.

- La validación avanza en el tiempo: cuatro cortes de 20 días de mercado, y en cada uno el modelo solo conoce lo anterior.
- En cada producto, el modelo se publica **desde un día en adelante**: el primero a partir del cual reduce el error al menos 5 % en conjunto, sin que ningún día falle más que repetir el último precio. Antes de ese día, y en los productos donde no existe, se publica el último precio con confianza `baja`.
- El rango sale de los errores de la validación y busca contener el precio 8 de cada 10 veces.
- La validación se repite cada semana. Los demás días el modelo solo se reajusta con los precios nuevos.

### Qué tan bueno es

Medido el 30 de diciembre de 2026 con 198.063 casos que no sirvieron para decidir dónde usar el modelo. Es el error absoluto medio, calculado sobre logaritmos, que en estos tamaños es casi un porcentaje del precio:

| Anticipación | Error de lo publicado | Repetir el último precio | El rango contuvo el precio |
|---|---:|---:|---:|
| 1 día | 5,60 % | 5,60 % | 75 % |
| 5 días | 9,81 % | 9,99 % | 73 % |
| 10 días | 12,91 % | 13,38 % | 70 % |
| **Todos** | **9,86 %** | **10,08 %** | **72 %** |

- **La ventaja es pequeña: 2,3 %**, y cambia con los datos: el día anterior era 1,6 %. A un día no hay ninguna. Donde sí se usó el modelo, un tercio de los casos, el error bajó 5,7 %.
- El rango se queda corto: contiene el precio 7 de cada 10 veces, no 8.
- 22 de los 36 productos usan el modelo en algún día. En los otros 14 no aportó, y se publica el último precio.
- El modelo no conoce el clima, los paros ni el cierre de vías. Un salto por esas causas no lo anticipa.

Las cifras de la versión vigente están en `model_version.metricas_json` (`publicado`, con el detalle de cada día, `backtest` y `por_producto`) y en la vista `v_metricas_precios`. Una versión nueva las cambia un poco.

## El informe

`informe_precio_diario` guarda un resumen de cada día: cuántas series tuvieron dato, mayores subidas y bajadas, brechas entre mercados y precios atípicos. Compara solo precios que existen; no completa los que faltan.

- **Dato anterior:** el último de los 7 días previos, igual que en la lista de la web. Hay mercados que reportan una vez por semana.
- **Una semana:** el último de hace 7 a 14 días.
- **Atípicos:** todos los precios a más de tres desviaciones del promedio de su serie en los 45 días anteriores, si en ese tiempo hubo al menos diez.
