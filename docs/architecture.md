# Arquitectura

```mermaid
flowchart LR
  subgraph Fuentes públicas
    A[datos.gov.co<br/>EVA · DIVIPOLA · IDEAM · IPIA · aptitud]
    B[DANE<br/>SIPSA · censo]
    C[NOAA · CHIRPS<br/>NASA POWER · Copernicus]
  end
  subgraph Python
    D[extract → clean → load]
    E[models.train_pronostico]
    F[models.versiones]
  end
  G[(PostgreSQL)]
  H[API de Next.js]
  I[Página]
  J[Asistente<br/>Claude o Groq]
  K[Power BI]
  A & B & C --> D --> G
  G -- exportar --> E -- paquete de la versión --> F -- publicar --> G
  G -- rol de solo lectura --> H --> I
  H <--> J
  G -- archivos de datos --> I -- /datos --> K
```

## Piezas

| Pieza | Carpeta | Qué hace |
|---|---|---|
| Extracción | `extract/` | Un módulo por fuente. Descarga completa, con reintentos y sin sustituir lo que falte |
| Limpieza | `clean/` | Nombres y códigos de municipios, agregados de producción y precios, clima municipal, control de calidad de la lluvia |
| Carga | `load/` | Reemplazo atómico de cada tabla, registro de fuentes, migraciones y roles |
| Modelo | `models/` | Variables, entrenamiento, validación y publicación de versiones |
| Validación | `validate/` | Auditoría de vacíos y análisis de la lluvia con El Niño |
| API | `web/app/api/` | Lee la base con `web/lib/db.js`. La especificación está en `/api/openapi`; `/api/estado` dice de cuándo es cada dato, y precios, insumos y prioridades se descargan con `formato=csv` |
| Asistente | `web/lib/asistente/` | Consultas fijas de solo lectura que el modelo de lenguaje elige; nunca escribe SQL |
| Página | `web/app/` | Inicio, predicción, precios e insumos, datos, asistente y cómo funciona. Lo que se edita sin tocar código: textos y video en `components/contenido.js`, informe de Power BI en `components/tableros.js` y términos en `lib/glosario.js` |
| Informe de Power BI | `powerbi/` | Se genera con código y se comprueba contra SQL. Lee los archivos que publica la página ([guía](../powerbi/README.md)) |

`run_pipeline.py` encadena extracción, limpieza, carga y modelo. `--mode` acepta `core`, `extended`, `models` y `all`. `run_prices.py` hace lo mismo con los [precios de cada día](alpa/precios.md). GitHub los corre solos ([Actualización automática](alpa/actualizacion.md)); el modelo de rendimiento se entrena a mano.

## Base de datos

Un esquema en estrella: dimensiones (`dim_*`), hechos (`fact_*`), pronósticos (`pred_pronostico`, `model_version`) y procedencia (`fuente_dato`). La página y los tableros leen de ahí; nada se calcula sobre archivos.

- El esquema cambia solo con migraciones numeradas ([Base de datos](alpa/base-de-datos.md)).
- `alpa_web` lee; `alpa_carga` escribe datos; ninguno puede cambiar el esquema.
- Los pronósticos se guardan por versión. Publicar una nueva o volver a la anterior es un cambio de una fila.

## Recorrido de un pronóstico

1. La página pide `/api/municipios`, luego `/api/cultivos?muni=…` y envía la elección a `POST /api/prediccion`.
2. La API valida la entrada y lee la versión activa: rango, escenarios, historia, factores y fuentes.
3. Agrega `evidencia` (versión, fecha de corte, fuentes) y `prioridad_revision` ([Contrato](alpa/contrato-api.md)).
4. Si no hay pronóstico responde `sin_datos`; si la base no responde, 503. Nunca devuelve un número de relleno.

## El asistente

Recibe la pregunta y elige entre unas pocas consultas preparadas: pronóstico, clima, suelo, precios, comparación y fase de El Niño. Solo contesta con lo que devuelven. No guarda la conversación. Un contador diario por visitante, con la IP convertida en huella, limita el gasto.

## Entornos

| Entorno | Web | Base de datos |
|---|---|---|
| Local | `npm run dev` | `docker compose up -d db` |
| Integración continua | GitHub Actions: compila y prueba con PostgreSQL 15, 16 y 17 | contenedor por ejecución |
| Demo | Vercel ([guía](alpa/vercel.md)) | Neon o Supabase, o una copia de solo lectura dentro de la web |
| Objetivo para el concurso | Huawei Cloud: ECS con HTTPS | RDS privada, con TLS verificado |

El entrenamiento corre en cualquier equipo con Python, o en [ModelArts](alpa/modelarts.md) a partir de archivos en OBS, sin tocar la base.

El despliegue y el entrenamiento en Huawei Cloud están preparados y ensayados en local, pero **no se han ejecutado en la nube**: falta la cuenta del equipo.

## Versiones

Python 3.11, XGBoost, pandas 3, SQLAlchemy 2 · Next.js 16, React 19, Node.js 24 · PostgreSQL 15 a 17. Las exactas están en `requirements.lock` y `web/package-lock.json`.
