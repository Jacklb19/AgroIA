"""Aviso opcional por webhook cuando falla una carga programada."""
import logging

import requests

from config.settings import ALERT_WEBHOOK_URL

logger = logging.getLogger(__name__)


def enviar_alerta(titulo: str, detalle: str) -> bool:
    """¿Se envió? Sin webhook configurado no hace nada, y un aviso que no sale no detiene la carga."""
    if not ALERT_WEBHOOK_URL:
        return False
    mensaje = f"Alpa · {titulo}\n{detalle[:1500]}"
    try:
        # Slack y Teams leen "text"; Discord, "content".
        requests.post(ALERT_WEBHOOK_URL, json={"text": mensaje, "content": mensaje}, timeout=10).raise_for_status()
    except requests.RequestException as exc:
        # El texto de la excepción incluye la dirección del webhook, que es un secreto.
        logger.warning("No se pudo enviar el aviso: %s", type(exc).__name__)
        return False
    return True
