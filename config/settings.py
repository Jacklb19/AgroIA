import os
from datetime import datetime
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_RAW = BASE_DIR / "data" / "raw"
DATA_PROCESSED = BASE_DIR / "data" / "processed"
LOGS_DIR = BASE_DIR / "logs"
MANUAL_DATA_DIR = DATA_RAW / "manual"

# Crear carpetas si no existen
for d in [DATA_RAW, DATA_PROCESSED, LOGS_DIR, MANUAL_DATA_DIR]:
    d.mkdir(parents=True, exist_ok=True)

DB = {
    "host":     os.getenv("SUPABASE_DB_HOST"),
    "port":     int(os.getenv("SUPABASE_DB_PORT", 5432)),
    "dbname":   os.getenv("SUPABASE_DB_NAME", "postgres"),
    "user":     os.getenv("SUPABASE_DB_USER", "postgres"),
    "password": os.getenv("SUPABASE_DB_PASSWORD"),
}

# Token opcional de datos.gov.co: sin él la API responde igual, pero con un límite de peticiones más bajo.
SOCRATA_TOKEN = os.getenv("SOCRATA_TOKEN")

# Webhook opcional (Slack, Teams o Discord) para avisar cuando falla la carga de precios.
ALERT_WEBHOOK_URL = os.getenv("ALERT_WEBHOOK_URL")

_DATOS_GOV = "https://www.datos.gov.co/resource/{}.json"

# URLs de fuentes
SOURCES = {
    # Evaluaciones Agropecuarias Municipales, base agrícola desde 2019 (UPRA)
    "produccion_datosgov": _DATOS_GOV.format("uejq-wxrr"),
    # Índice de precios de insumos agrícolas (UPRA)
    "insumos_ipia": _DATOS_GOV.format("gwbi-fnzs"),
    # Catálogo de estaciones, precipitación cada 10 minutos y normales 1991-2020 (IDEAM)
    "estaciones_ideam": _DATOS_GOV.format("hp9r-jxuu"),
    "precipitacion_ideam": _DATOS_GOV.format("s54a-sgyg"),
    "normales_ideam": _DATOS_GOV.format("nsz2-kzcq"),
    # Solo conserva las últimas horas: sirve para el estado actual, no para la historia
    "clima_combinado_ideam": _DATOS_GOV.format("57sv-p2fu"),
    # Códigos de municipios (DANE)
    "divipola": _DATOS_GOV.format("gdxc-w37w"),
    # ANT — tierras formalizadas (verificar resource ID actual antes de correr)
    "ant_tierras": _DATOS_GOV.format("ckwx-9gr5"),
    # Finagro — crédito agropecuario (verificar resource ID actual)
    "finagro_credito": _DATOS_GOV.format("8e8j-2x86"),
    # World Bank Open Data — indicadores macro-agrícolas para Colombia
    "world_bank":  "https://api.worldbank.org/v2/country/COL/indicator",
    # FAOSTAT — producción agrícola oficial FAO/ONU
    "faostat_qcl": "https://fenixservices.fao.org/faostat/api/v1/en/data/QCL",
}

# Radio máximo join espacial clima-municipio (km)
SPATIAL_JOIN_RADIUS_KM = 50

# Período histórico producción
YEAR_START = 2007
YEAR_END   = int(os.getenv("PIPELINE_YEAR_END", datetime.now().year))

# Período histórico clima (más corto para descargas rápidas, ampliar después)
CLIMA_YEAR_START = 2018

# Regiones naturales (orden fijo = id_region)
REGIONES_NATURALES = ["Andina", "Caribe", "Pacífico", "Orinoquía", "Amazonía"]


def _split_env_list(value: str | None) -> list[str]:
    if not value:
        return []
    return [item.strip() for item in value.split(",") if item.strip()]


ENSO_BOLETIN_URLS = _split_env_list(os.getenv("ENSO_BOLETIN_URLS"))

# Códigos que ya no están en la DIVIPOLA y el municipio que hoy ocupa ese territorio. Barrancominas se formó con los
# corregimientos de Barrancominas y Mapiripana (Ordenanza 248 de 2019 de Guainía).
CODIGO_ACTUAL = {"94663": "94343"}
