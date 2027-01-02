"""
Índice de precios de insumos agrícolas (IPIA) de la UPRA: nacional, mensual, enero de 2021 = 100.
Fuente: https://www.datos.gov.co/d/gwbi-fnzs
"""
import logging

import pandas as pd

from config.settings import SOURCES
from utils.extraction_quality import paginate_socrata

logger = logging.getLogger(__name__)

SIMPLES = {"urea_46", "urea_sulfato", "dap_18_46", "kcl_0_0_60", "sam"}
HERBICIDAS = {
    "glifosato", "paraquat", "propanil", "_2_4_d_picloram", "_2_4_d", "aminopiralid_2_4_d", "diuron",
    "glufosinato_de_amonio", "picloram", "oxadiazon", "metsulfuron_metil", "pendimetalin",
}
FUNGICIDAS = {
    "clorotalonil", "difenoconazol", "mancozeb", "mancozeb_cimoxanil", "azoxistrobin_difenoconazol", "dimetomorf",
    "tebuconazol_trifloxistrobin", "propineb_fluopicolide", "mancozeb_metalaxil_m",
}
INSECTICIDAS = {
    "clorpirifos", "fipronil", "metomil", "tiametoxam_lambdacihalotrina", "abamectina", "imidacloprid",
    "profenofos_cipermetrina", "cipermetrina", "profenofos",
}


def _tipo(columna: str) -> str:
    if columna in HERBICIDAS:
        return "herbicida"
    if columna in FUNGICIDAS:
        return "fungicida"
    if columna in INSECTICIDAS:
        return "insecticida"
    if columna == "indice_total" or columna.startswith("total_"):
        return "agregado"
    # Los fertilizantes compuestos se llaman por su grado: _15_15_15.
    if columna in SIMPLES or columna.startswith("_"):
        return "fertilizante"
    raise ValueError(f"El IPIA trae un insumo nuevo sin clasificar: {columna}")


def extract_insumos() -> pd.DataFrame:
    """Una fila por mes e insumo, con los nombres de columna de la fuente."""
    ancho = pd.DataFrame(paginate_socrata(SOURCES["insumos_ipia"]))
    largo = ancho.melt(id_vars="fecha", var_name="nombre_insumo", value_name="indice")
    largo["indice"] = pd.to_numeric(largo["indice"])
    # La fuente escribe 0 en los meses en que un producto no hace parte de la canasta: el clorpirifos salió en 2024;
    # coadyuvantes, reguladores y molusquicidas entraron ese año.
    largo = largo[largo["indice"] > 0]
    fecha = pd.to_datetime(largo["fecha"])
    largo = largo.assign(anio=fecha.dt.year, mes=fecha.dt.month, tipo_insumo=largo["nombre_insumo"].map(_tipo))
    logger.info("IPIA: %s insumos hasta %s", largo["nombre_insumo"].nunique(), fecha.max().date())
    return largo[["anio", "mes", "tipo_insumo", "nombre_insumo", "indice"]]
