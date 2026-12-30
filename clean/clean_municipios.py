"""Cruce de nombres y coordenadas con el código DIVIPOLA de cada municipio."""
import logging
import re
from collections import defaultdict

import numpy as np
import pandas as pd

from config.settings import BASE_DIR
from utils.texto import clave

logger = logging.getLogger(__name__)

SINONIMOS = BASE_DIR / "config" / "synonyms_municipios.csv"

# Región natural predominante de cada departamento. Es una simplificación: Pasto y Popayán salen en Pacífico, y Turbo, en
# Andina. No hay una clasificación oficial y abierta por municipio.
DEPARTAMENTO_REGION = {
    "05": "Andina", "08": "Caribe", "11": "Andina", "13": "Caribe", "15": "Andina", "17": "Andina",
    "18": "Amazonía", "19": "Pacífico", "20": "Caribe", "23": "Caribe", "25": "Andina", "27": "Pacífico",
    "41": "Andina", "44": "Caribe", "47": "Caribe", "50": "Orinoquía", "52": "Pacífico", "54": "Andina",
    "63": "Andina", "66": "Andina", "68": "Andina", "70": "Caribe", "73": "Andina", "76": "Pacífico",
    "81": "Orinoquía", "85": "Orinoquía", "86": "Amazonía", "88": "Caribe", "91": "Amazonía",
    "94": "Amazonía", "95": "Amazonía", "97": "Amazonía", "99": "Orinoquía",
}


def distancias_km(lat1, lon1, lat2, lon2) -> np.ndarray:
    """Distancia sobre la esfera entre cada punto del primer grupo (filas) y cada punto del segundo (columnas)."""
    lat1, lon1 = np.radians(np.asarray(lat1, float))[:, None], np.radians(np.asarray(lon1, float))[:, None]
    lat2, lon2 = np.radians(np.asarray(lat2, float))[None, :], np.radians(np.asarray(lon2, float))[None, :]
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(a))


def _nombre(texto) -> str:
    """Clave sin puntuación ni aclaraciones: "Bogotá, D.C" es "Bogotá, D.C." y "Patía (El Bordo)" es "Patía"."""
    return " ".join(re.sub(r"\(.*?\)|[^A-Z0-9 ]", " ", clave(texto)).split())


class Municipios:
    """Encuentra el código de un municipio por su nombre. En Colombia hay muchos homónimos: sin departamento, un
    nombre repetido no se resuelve."""

    def __init__(self, divipola: pd.DataFrame):
        self._departamento = dict(zip(divipola["id_municipio"], divipola["nombre_departamento"].map(_nombre)))
        self._ids = defaultdict(list)
        for nombre, codigo in zip(divipola["nombre_municipio"].map(_nombre), divipola["id_municipio"]):
            self._ids[nombre].append(codigo)
        # Los que indican departamento son ambiguos sin él: "San Pedro" es de Antioquia, Sucre y Valle.
        sinonimos = pd.read_csv(SINONIMOS, dtype=str)
        self._sinonimos, self._por_departamento = {}, {}
        for s in sinonimos.itertuples():
            if pd.isna(s.departamento):
                self._sinonimos[_nombre(s.sinonimo)] = s.divipola
            else:
                self._por_departamento[_nombre(s.sinonimo), _nombre(s.departamento)] = s.divipola

    def buscar(self, nombre: str, departamento: str | None = None) -> str | None:
        nombre, departamento = _nombre(nombre), _nombre(departamento)
        if (nombre, departamento) in self._por_departamento:
            return self._por_departamento[nombre, departamento]
        candidatos, sinonimo = set(self._ids.get(nombre, [])), self._sinonimos.get(nombre)
        if departamento:
            # El IDEAM escribe "Bogotá" y el DANE "Bogotá, D.C.".
            candidatos = {c for c in candidatos | {sinonimo} if c and self._departamento[c].startswith(departamento)}
        elif sinonimo:
            return sinonimo
        return candidatos.pop() if len(candidatos) == 1 else None


def region_por_municipio(divipola: pd.DataFrame) -> pd.Series:
    return divipola["id_departamento"].map(DEPARTAMENTO_REGION)


def asignar_estaciones(estaciones: pd.DataFrame, divipola: pd.DataFrame) -> pd.Series:
    """
    Municipio de cada estación: el que declara el IDEAM y, si su nombre no se reconoce, el de la cabecera más cercana.
    """
    municipios = Municipios(divipola)
    ids = pd.Series(
        [municipios.buscar(e.municipio, e.departamento) for e in estaciones.itertuples()], index=estaciones.index, dtype=object)
    faltan = ids.isna() & estaciones[["lat", "lon"]].notna().all(axis=1)
    if faltan.any():
        d = distancias_km(estaciones.loc[faltan, "lat"], estaciones.loc[faltan, "lon"], divipola["lat"], divipola["lon"])
        ids[faltan] = divipola["id_municipio"].to_numpy()[d.argmin(axis=1)]
        cercanas = estaciones[faltan].assign(id=ids[faltan]).groupby(["departamento", "municipio"])["id"].unique()
        for (departamento, municipio), codigos in cercanas.items():
            logger.warning("«%s (%s)» no está en DIVIPOLA: sus estaciones quedan en %s por cercanía", municipio, departamento,
                           ", ".join(codigos))
    logger.info("Estaciones: %s por nombre, %s por cercanía, %s sin municipio",
                len(ids) - int(faltan.sum()) - int(ids.isna().sum()), int(faltan.sum()), int(ids.isna().sum()))
    return ids
