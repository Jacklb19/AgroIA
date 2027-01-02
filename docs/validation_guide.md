# Guía de validación

Cómo comprobar, desde cero, lo que afirma el proyecto. Primero sigue «Correrlo en tu equipo» del [README](../README.md), con los datos reales (paso 4b).

## 1. Los datos están completos

```bash
python -m validate.auditar_nulos
```

Debe terminar con «No hay huecos inesperados». Lista cada vacío aceptado con su razón; las razones se explican en [Datos](alpa/datos.md#valores-vacíos).

Conteos para comparar, de la carga del 30 de diciembre de 2026. Una carga posterior tendrá más filas:

```sql
SELECT id_fuente, periodo, filas_origen, fecha_version FROM fuente_dato ORDER BY id_fuente;
```

| Tabla | Filas |
|---|---:|
| `dim_municipio` | 1.122 |
| `fact_produccion_agricola` | 109.878 |
| `fact_clima_municipio` | 268.158 |
| `fact_precios_mayoristas` | 141.255 |
| `fact_precio_diario` | 723.717 hasta el 29 de diciembre |
| `fact_precio_insumo_departamento` | 367.057 |

## 2. Una cifra coincide con su fuente

El maíz de El Espinal en 2025, en la base y en datos.gov.co:

```sql
SELECT anio, SUM(produccion_total_ton) / SUM(area_cosechada_ha) AS t_ha
FROM v_dashboard_agro WHERE codigo_divipola = '73268' AND nombre_cultivo = 'Maíz'
GROUP BY anio ORDER BY anio;
```

Debe dar 4,75 · 4,50 · 6,04 · 5,11 · 5,13 · 4,68 · 5,13 de 2019 a 2025. En la [EVA](https://www.datos.gov.co/d/uejq-wxrr), filtra ese municipio y cultivo, suma las filas de cada año y divide producción entre área cosechada.

## 3. El modelo predice lo que dice predecir

```bash
python -m models.versiones exportar datos_modelo
python -m models.train_pronostico --datos datos_modelo --salida ensayo_local
```

Muestra el error del modelo, de la última cifra y de la mediana histórica con los mismos casos, y la cobertura del rango. Deben coincidir con [Modelo de pronóstico](modelo_pronostico.md) salvo diferencias mínimas entre equipos. No escribe en la base.

Para revisar que no usa información futura: `python -m pytest tests/test_pronostico.py -v`.

## 4. El Niño cambia la lluvia

```bash
python -m validate.lluvia_enso
```

| Región | El Niño | La Niña | Neutro | Valor p |
|---|---:|---:|---:|---:|
| Caribe | −18,8 % | +22,9 % | +2,2 % | 0,013 |
| Andina | −15,4 % | +15,6 % | +2,5 % | 0,017 |
| Pacífico | −8,6 % | +11,4 % | +1,8 % | 0,013 |
| Orinoquía | −7,0 % | +5,5 % | +2,0 % | 0,017 |
| Amazonía | −3,1 % | +1,8 % | +2,1 % | 0,155 |

Lluvia frente a lo normal (1991-2020), 239 meses de 2007 a 2026. En la Amazonía la diferencia no es concluyente.

Reemplaza a las pruebas ANOVA anteriores. Una comparaba precios de insumos **simulados**, otra solo tres municipios, y las demás contaban cada estación y mes como un dato independiente, lo que hace significativa casi cualquier diferencia.

## 5. La web responde bien, también cuando algo falta

```bash
cd web
npm ci && npm run build && npm test
```

Las pruebas usan los datos sintéticos (paso 4a del README) en una base aparte. Cubren un pronóstico disponible, una combinación sin datos, entradas inválidas y la base caída.

A mano, con `npm run dev`:

- [ ] Predicción: El Espinal, Maíz, 2026 muestra rango, prioridad, versión, fecha de corte y fuentes.
- [ ] Un municipio sin ese cultivo dice que no hay datos, sin ningún número.
- [ ] Con la base detenida (`docker compose stop db`) la página avisa y `/api/health` responde 503.
- [ ] El asistente contesta «¿y el arroz?» después de una pregunta sobre El Espinal, y dice que no sabe si no hay dato.

## 6. El código

```bash
ruff check .
python -m pytest
```

Las pruebas con base de datos necesitan `TEST_DATABASE_URL` (ver `.env.example`); sin ella se omiten. El CI las corre con PostgreSQL 15, 16 y 17.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| «A la base le faltan migraciones» | `python -m load.migrate` |
| Una fuente falló | Repite con el mismo `--mode`: lo ya descargado se reutiliza y las tablas buenas no se tocan |
| «No se reconoce el municipio del mercado…» | El SIPSA trajo un mercado nuevo; agrégalo a `MERCADO_AMBIGUO` en `clean/clean_precios.py` |
| La web responde 503 | Revisa `web/.env.local` y que la base esté arriba |
| El asistente responde 503 | Falta la clave de Anthropic o de Groq |
