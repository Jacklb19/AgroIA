"""
Clima mensual completo en cualquier punto del país (la cabecera de un municipio o una estación).

- Lluvia: CHIRPS v3 (satélite + estaciones).
- Temperatura, humedad y brillo solar: lo normal de cada mes según las estaciones del IDEAM, llevado a la altitud del
  punto, más cuánto se apartó ese mes de lo normal según NASA POWER.

El IDEAM no publica series históricas abiertas de estas variables; sí publica sus normales. NASA POWER no sirve sola:
sus celdas de 50 km promedian montaña y valle. docs/alpa/datos.md trae el error medido de cada variable.
"""
import numpy as np
import pandas as pd
from scipy import stats

from clean.clean_municipios import distancias_km
from extract.extract_nasa_power import en_puntos

REFERENCIA = (1991, 2020)
MESES = list(range(1, 13))

VECINAS = 8          # estaciones que corrigen cada punto
SUAVIZADO_KM = 5.0   # evita que una estación muy cercana pese todo

CLASES_SPI = [       # Organización Meteorológica Mundial, guía del SPI (OMM-Nº 1090)
    (-np.inf, -2.0, "Sequía extrema"), (-2.0, -1.5, "Sequía severa"), (-1.5, -1.0, "Sequía moderada"),
    (-1.0, 1.0, "Normal"),
    (1.0, 1.5, "Moderadamente húmedo"), (1.5, 2.0, "Muy húmedo"), (2.0, np.inf, "Extremadamente húmedo"),
]


# ── Lo normal de cada mes ───────────────────────────────────────────────

def _diseno(altitud) -> np.ndarray:
    altitud = np.asarray(altitud, float)
    return np.column_stack([np.ones(len(altitud)), altitud / 1000])


def interpolar(estaciones: pd.DataFrame, puntos: pd.DataFrame, excluir_propia: bool = False) -> np.ndarray:
    """
    Valor normal de los 12 meses en cada punto: recta con la altitud para todo el país, más la diferencia con esa recta
    de las estaciones más cercanas. `excluir_propia` calcula cada estación sin usarla, para medir el error.
    """
    y = estaciones[MESES].to_numpy(float)
    x, x_puntos = _diseno(estaciones["altitud"]), _diseno(puntos["altitud"])
    km = distancias_km(puntos["lat"], puntos["lon"], estaciones["lat"], estaciones["lon"])
    salida = np.empty((len(puntos), len(MESES)))
    general = np.linalg.lstsq(x, y, rcond=None)[0]
    for i in range(len(puntos)):
        recta = general
        if excluir_propia:
            km[i, i] = np.inf
            otras = np.arange(len(y)) != i
            recta = np.linalg.lstsq(x[otras], y[otras], rcond=None)[0]
        cerca = np.argsort(km[i])[:VECINAS]
        peso = 1 / (km[i, cerca] + SUAVIZADO_KM) ** 2
        residuo = y[cerca] - x[cerca] @ recta
        salida[i] = x_puntos[i] @ recta + peso @ residuo / peso.sum()
    return salida


def _anomalia(tabla: pd.DataFrame) -> pd.DataFrame:
    """Diferencia de cada mes con el promedio 1991-2020 de ese mes del año."""
    base = tabla[(tabla.index.year >= REFERENCIA[0]) & (tabla.index.year <= REFERENCIA[1])]
    normal = base.groupby(base.index.month).mean()
    return tabla - normal.loc[tabla.index.month].to_numpy()


# ── Brillo solar (FAO-56, ecuaciones 21 a 35) ───────────────────────────

def sol(lat, meses) -> tuple[np.ndarray, np.ndarray]:
    """Radiación sobre la atmósfera (MJ/m² al día) y horas de luz, a mitad de cada mes. Filas: meses."""
    dia = 30.4 * np.asarray(meses)[:, None] - 15
    fi = np.radians(np.asarray(lat, float))[None, :]
    cercania = 1 + 0.033 * np.cos(2 * np.pi * dia / 365)
    decl = 0.409 * np.sin(2 * np.pi * dia / 365 - 1.39)
    ocaso = np.arccos(-np.tan(fi) * np.tan(decl))
    ra = 24 * 60 / np.pi * 0.0820 * cercania * (
        ocaso * np.sin(fi) * np.sin(decl) + np.cos(fi) * np.cos(decl) * np.sin(ocaso))
    return ra, 24 * ocaso / np.pi


# ── Todas las variables ─────────────────────────────────────────────────

def _normales(normales: pd.DataFrame, variable: str) -> pd.DataFrame:
    return normales[normales["variable"] == variable].drop_duplicates("id_estacion").reset_index(drop=True)


def clima_completo(puntos: pd.DataFrame, normales: pd.DataFrame, nasa: dict[str, pd.DataFrame], desde: int) -> pd.DataFrame:
    """
    `puntos` trae id, lat, lon y altitud. Una fila por punto y mes desde el año `desde`: temperatura media, máxima y
    mínima (°C), humedad relativa (%), brillo solar (horas al día) y anomalía de temperatura (°C).
    """
    indice = nasa["T2M"].index
    meses = indice.month.to_numpy()
    normal = {v: interpolar(_normales(normales, v), puntos)[:, meses - 1].T for v in (
        "temperatura_media_c", "temperatura_max_c", "temperatura_min_c", "humedad_relativa_pct", "brillo_solar_horas_dia")}
    anomalia = {v: _anomalia(en_puntos(t, puntos)).to_numpy() for v, t in nasa.items()}

    ra, horas_luz = sol(puntos["lat"], meses)
    # Ångström: Rs = (0,25 + 0,5 · n/N) · Ra. De un cambio de radiación sale el cambio de horas de sol.
    cambio_sol = anomalia["ALLSKY_SFC_SW_DWN"] / (0.5 * ra) * horas_luz

    media = normal["temperatura_media_c"] + anomalia["T2M"]
    columnas = {
        "temperatura_media_c": media,
        "temperatura_max_c": np.maximum(normal["temperatura_max_c"] + anomalia["T2M_MAX"], media),
        "temperatura_min_c": np.minimum(normal["temperatura_min_c"] + anomalia["T2M_MIN"], media),
        "humedad_relativa_pct": np.clip(normal["humedad_relativa_pct"] + anomalia["RH2M"], 0, 100),
        "brillo_solar_horas_dia": np.clip(normal["brillo_solar_horas_dia"] + cambio_sol, 0, horas_luz),
        "anomalia_temperatura_c": anomalia["T2M"],
    }
    df = pd.DataFrame({
        "id": np.tile(puntos["id"].to_numpy(), len(indice)),
        "anio": np.repeat(indice.year, len(puntos)),
        "mes": np.repeat(meses, len(puntos)),
        **{c: v.ravel().round(2) for c, v in columnas.items()},
    })
    return df[df["anio"] >= desde].reset_index(drop=True)


# ── Lluvia y sequía ─────────────────────────────────────────────────────

def probabilidad_lluvia(lluvia: pd.DataFrame, ventana: int = 3) -> pd.DataFrame:
    """
    Qué tan raro es lo que llovió: probabilidad de que en ese lugar y época caiga esa lluvia o menos en `ventana` meses.
    `lluvia`: meses × puntos. Distribución gamma ajustada con 1991-2020 (Thom, 1958). De aquí sale el SPI.
    """
    acumulada = lluvia.rolling(ventana).sum()
    en_referencia = (acumulada.index.year >= REFERENCIA[0]) & (acumulada.index.year <= REFERENCIA[1])
    salida = pd.DataFrame(index=lluvia.index, columns=lluvia.columns, dtype=float)
    for mes in MESES:
        del_mes = acumulada.index.month == mes
        base = acumulada[del_mes & en_referencia].dropna()
        secos = (base <= 0).mean()
        positivos = base.where(base > 0)
        media = positivos.mean()
        a = np.log(media) - np.log(positivos).mean()
        forma = (1 + np.sqrt(1 + 4 * a / 3)) / (4 * a)
        x = acumulada[del_mes]
        salida.loc[del_mes] = secos.to_numpy() + (1 - secos.to_numpy()) * stats.gamma.cdf(
            x, forma.to_numpy(), scale=(media / forma).to_numpy())
    return salida.where(acumulada.notna())


def spi(probabilidad: pd.DataFrame) -> pd.DataFrame:
    """Índice Estandarizado de Precipitación: la misma probabilidad, en desviaciones de lo normal (de −3 a 3)."""
    return probabilidad.clip(0.001, 0.999).apply(stats.norm.ppf)


def clase_spi(valores: pd.Series) -> pd.Series:
    limites = [c[0] for c in CLASES_SPI] + [np.inf]
    return pd.cut(valores, limites, right=False, labels=[c[2] for c in CLASES_SPI]).astype(object)


def lluvia_municipal(chirps: pd.DataFrame, desde: int) -> pd.DataFrame:
    """De la serie CHIRPS completa (id, anio, mes, precipitacion_mm): lluvia, lo normal del mes, SPI-3, clase y percentil."""
    tabla = chirps.pivot(index=["anio", "mes"], columns="id", values="precipitacion_mm")
    tabla.index = pd.PeriodIndex([f"{anio}-{mes:02d}" for anio, mes in tabla.index], freq="M")
    base = tabla[(tabla.index.year >= REFERENCIA[0]) & (tabla.index.year <= REFERENCIA[1])]
    normal = base.groupby(base.index.month).mean().loc[tabla.index.month].set_axis(tabla.index)
    prob = probabilidad_lluvia(tabla)
    largo = pd.concat({"precipitacion_mm": tabla, "precipitacion_normal_mm": normal, "spi_3": spi(prob),
                       "percentil_lluvia_3m": prob * 100}, axis=1)
    largo = largo[largo.index.year >= desde].stack("id", future_stack=True).reset_index(names=["periodo", "id"])
    largo["clase_spi"] = clase_spi(largo["spi_3"])
    return largo.assign(anio=largo["periodo"].dt.year, mes=largo["periodo"].dt.month).drop(columns="periodo").round(2)
