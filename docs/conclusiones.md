# Conclusiones

## Lo que encontramos

**1. Repetir la última cifra es muy difícil de superar, y casi nadie lo dice.** El 56 % de los rendimientos municipales de 2025 es idéntico al del año anterior. Copiarlos da un error medio de 0,743 t/ha; el modelo, 0,762. Un R² alto, por sí solo, no significa que un modelo de rendimiento municipal sirva.

**2. El modelo aporta donde la cifra cambia.** Reduce el error cuadrático un 11 %, porque evita errores grandes, y entrega un rango que contuvo el valor real en el 96,8 % de los casos de 2025, y en el 92,7 % de los que cambiaron. Ese rango es lo que permite priorizar.

**3. Pesa más la historia que el clima.** La historia del cultivo en el municipio aporta el 28 % del pronóstico; su comportamiento en el país y en el departamento, 24 % cada uno; el área, 8 %; el suelo, 7 %; la ubicación, 6 %, y el clima habitual, 4 %. Agregar el clima de cada año no mejoró el resultado.

**4. El Niño cambia la lluvia, pero en los rendimientos anuales casi no se ve.** Llueve 18,8 % menos de lo normal en el Caribe y 15,4 % menos en la región Andina. Eso no demuestra que no afecte las cosechas: la EVA tiene siete años, un valor por año y muchas cifras repetidas, y con eso el efecto no se puede medir bien.

**5. Con los precios de cada día pasa lo mismo.** Repetir el último precio falla 10,08 % en promedio de uno a diez días; el pronóstico publicado, 9,86 %. El modelo solo ayuda a varios días y en 22 de 36 productos, y solo ahí se usa ([Precios](alpa/precios.md)).

**6. Los datos previos tenían errores que cambiaban las conclusiones.** Los rendimientos de 2022 a 2024 estaban inflados en los cultivos con dos cosechas al año, el maíz de Saldaña hasta el triple, y los precios de insumos eran simulados. Ambos se corrigieron en el origen.

## Límites

- **La EVA es un reporte, no una medición.** Lo que el modelo aprende incluye sus repeticiones y errores.
- **El clima municipal es una estimación** en la cabecera, con el error que documenta [Datos](alpa/datos.md).
- **No ve eventos puntuales:** una granizada, una plaga o una inundación no aparecen en estas fuentes.
- **La aptitud del suelo cubre 20 cultivos**, y la del arroz solo describe el secano mecanizado.
- **Los resultados de 2025 se vieron durante el diseño.** La evaluación limpia será con la EVA de 2026.
- **La regla de prioridad no se ha validado en campo.**

## Lo que sigue

| Mejora | Para qué |
|---|---|
| Validar la prioridad con personal técnico de El Espinal | Saber si lo que señala coincide con lo que se ve en campo |
| Probar una regla que combine el pronóstico con la sequía observada | Hoy la prioridad no usa el SPI, y los tres municipios del piloto podrían necesitarlo |
| Estimar el costo de producir una hectárea | Ya hay precios de insumos en pesos por departamento; falta cuánto usa cada cultivo |
| Aptitud del arroz con riego | Es el cultivo con más área del Tolima y los mapas usados no lo describen |
| Series más largas de producción | Son la única forma de medir el efecto de El Niño en el rendimiento |
