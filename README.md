# 🌾 Alpa · antes AgroIA Colombia

**Una ficha para que quien asesora a productores decida qué municipio revisar primero.** Junta los datos públicos del campo colombiano, pronostica el rendimiento de cada cultivo en cada municipio y dice con qué evidencia y con cuánta incertidumbre.

Proyecto del equipo **SUMAK**, Universidad Cooperativa de Colombia, para la Huawei ICT Competition (Innovación).

**[Ver la demo y el video](https://alpa-colombia.vercel.app)** · **[Cosas pendientes: lo que falta revisar](COSAS_PENDIENTES.md)**

---

## El problema

- **El clima cambia rápido y la información llega dispersa.** Producción, lluvia, suelo, precios e insumos están en portales distintos, con formatos y códigos distintos. Cruzarlos a mano para un municipio toma horas.
- **El Niño está activo.** El índice oceánico de la NOAA llegó a +2,73 °C en el trimestre de septiembre a noviembre de 2026, y el [IDEAM lo clasifica entre fuerte y muy fuerte](https://www.portafolio.co/economia/gobierno/ideam-confirma-oficialmente-presencia-del-fenomeno-de-el-nino-en-colombia-con-intensidad-entre-fuerte-y-muy-fuerte-504147). En noviembre, **675 de los 1.122 municipios** estaban en sequía por la lluvia de los últimos tres meses (SPI-3 ≤ −1).
- **Un solo número no basta para decidir.** Un pronóstico sin rango, sin fecha y sin fuente no le sirve a quien tiene que justificar una visita técnica.

## Qué hace

| | |
|---|---|
| **Pronostica** | Rendimiento de 2026 y 2027 para 16.269 combinaciones de municipio y cultivo, con un rango del 90 % |
| **Prioriza** | Ordena los pronósticos por la caída esperada y marca «revisar» cuando ni el extremo alto del rango alcanza el último rendimiento conocido. Es una regla exigente: hoy la cumplen 8 de 32.538 |
| **Muestra la evidencia** | Versión del modelo, fecha de corte de los datos y cada fuente con su enlace |
| **Reúne el contexto** | Lluvia y sequía mes a mes, aptitud del suelo, precios mayoristas e insumos de cada municipio |
| **Sigue los precios** | Precio mayorista de cada día por producto y mercado, con lo que se espera en los próximos diez días hábiles, y el costo de insumos, jornales y arriendos por departamento |
| **Deja explorar los datos** | Un informe de Power BI de once páginas, descargas en CSV y la fecha de cada fuente |
| **Responde preguntas** | Un asistente que consulta la base y no contesta lo que no está en ella |

El piloto es el maíz de El Espinal (Tolima): se esperan 5,09 t/ha en 2026, con un rango de 4,36 a 6,35, frente a 5,13 en 2025.

## Qué tan bueno es

Medido en 2025, un año que el modelo no conocía, con 15.355 casos:

| Un año adelante | Error medio (t/ha) | Error cuadrático (t/ha) |
|---|---:|---:|
| Alpa | 0,762 | **3,215** |
| Repetir la última cifra | **0,743** | 3,608 |
| Mediana histórica | 1,632 | 4,994 |

El modelo comete menos errores grandes (11 % menos de error cuadrático) y agrega un rango que contuvo el valor real en el 96,8 % de los casos. **No gana en error medio:** el 56 % de los rendimientos oficiales de 2025 repite el del año anterior, y en esos casos copiar la última cifra es imbatible. Detalle en [Modelo de pronóstico](docs/modelo_pronostico.md).

**El Niño y la lluvia.** Con El Niño llueve menos de lo normal en el Caribe (−18,8 %) y la región Andina (−15,4 %), y con La Niña más (+22,9 % y +15,6 %). En los rendimientos anuales de la EVA ese efecto casi no se distingue, así que aparece como escenario y no cambia el valor central. Se reproduce con `python -m validate.lluvia_enso`.

## Datos

Todas las fuentes son públicas y ninguna cifra es simulada. Lo que nadie publica aparece como «sin dato».

| Qué | De dónde | Hasta |
|---|---|---|
| Producción por municipio y cultivo | UPRA, Evaluaciones Agropecuarias | 2025 |
| Lluvia, temperatura y sequía | CHIRPS, IDEAM y NASA POWER | noviembre de 2026 |
| El Niño / La Niña | NOAA | trimestre septiembre-noviembre de 2026 |
| Precios mayoristas de cada día | DANE, SIPSA | al día |
| Precios mayoristas y abastecimiento por mes | DANE, SIPSA | noviembre de 2026 |
| Precios de insumos en pesos, por departamento | DANE, SIPSA-I | noviembre de 2026 |
| Índice de precios de insumos | UPRA | octubre de 2026 |
| Aptitud del suelo | UPRA | mapas vigentes |
| Censo agropecuario | DANE | 2014 |

Licencias, periodos e identificadores en [Fuentes de datos](docs/fuentes_datos.md). Método, errores medidos y valores vacíos en [Datos](docs/alpa/datos.md).

---

## Correrlo en tu equipo

Necesitas Docker, Python 3.11 o superior y Node.js 24 (o 22).

```bash
# 1. Base de datos local (PostgreSQL 16 en el puerto 55432)
docker compose up -d db

# 2. Variables: los ejemplos ya apuntan a esa base
cp .env.example .env
cp web/.env.example web/.env.local

# 3. Dependencias de Python y esquema de la base
pip install -r requirements.lock
python -m load.migrate

# 4a. Datos de prueba, en segundos (sintéticos: solo para ver la aplicación)
python -m load.semilla_prueba
# 4b. …o los datos reales y el modelo, en una base vacía
python run_pipeline.py --once

# 5. Aplicación web → http://localhost:3000
cd web && npm ci && npm run dev
```

El asistente necesita una clave de Anthropic o de Groq en `web/.env.local`. Todo lo demás funciona sin claves.

## Documentación

| Documento | Para qué |
|---|---|
| [Planteamiento del problema](docs/planteamiento_problema.md) | Contexto, usuario y objetivos |
| [Arquitectura](docs/architecture.md) | Cómo se conectan las piezas |
| [Marco metodológico](docs/marco_metodologico.md) | Decisiones de datos, modelo y evaluación |
| [Modelo de pronóstico](docs/modelo_pronostico.md) | Variables, validación y límites |
| [Fuentes de datos](docs/fuentes_datos.md) · [Datos](docs/alpa/datos.md) · [Diccionario](docs/diccionario_datos.md) | Qué hay, cómo se obtuvo y qué significa cada columna |
| [Precios de cada día](docs/alpa/precios.md) | Cómo se cargan, su pronóstico y qué tan bueno es |
| [Actualización automática](docs/alpa/actualizacion.md) | Qué carga GitHub, qué secretos necesita y qué hacer si falla |
| [Base de datos](docs/alpa/base-de-datos.md) | Migraciones, roles, TLS y actualización |
| [Contrato de la API](docs/alpa/contrato-api.md) | Rutas del pronóstico, evidencia y prioridad |
| [Despliegue en Huawei Cloud](docs/alpa/despliegue.md) | Servidor, base privada, publicación, vuelta atrás y cierre |
| [Entrenar en ModelArts](docs/alpa/modelarts.md) | Imagen, trabajo, publicación y evidencia |
| [Publicar en Vercel](docs/alpa/vercel.md) | Demo con una copia de los datos, sin servidor de base |
| [Informe de Power BI](powerbi/README.md) · [Tableros propios](web/POWERBI_INTEGRATION.md) | Cómo se genera y se comprueba el informe, y cómo hacer otro sobre la base |
| [Guía de validación](docs/validation_guide.md) | Cómo comprobar cada afirmación de este README |
| [Conclusiones](docs/conclusiones.md) | Hallazgos, límites y trabajo futuro |

## Límites

- Alpa ordena visitas técnicas; no reemplaza el criterio de quien conoce la finca ni emite alertas oficiales. Las del clima son del [IDEAM](https://www.ideam.gov.co).
- La regla de prioridad es una propuesta que el equipo debe validar con personal técnico del piloto.
- El clima de cada municipio es una estimación en su cabecera, no una medición.
- Los rendimientos son los que reportan los municipios a la EVA, con sus errores y repeticiones.
