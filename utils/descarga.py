"""Descargas con reintentos. Todas verifican el certificado del servidor."""
import logging
import time

import requests

logger = logging.getLogger(__name__)

INTENTOS = 5
ESPERA = 2.0            # segundos antes del primer reintento; se duplica en cada uno
ESPERA_LIMITE = 61.0    # si el servidor dice "demasiadas peticiones" y no indica cuánto esperar


class ErrorDescarga(RuntimeError):
    """La fuente no respondió. Quien llama decide si el proceso puede seguir sin ella."""

    def __init__(self, mensaje: str, codigo: int | None = None):
        super().__init__(mensaje)
        self.codigo = codigo        # estado HTTP, si el servidor llegó a responder


def _espera(respuesta, intento: int) -> float | None:
    """Segundos hasta el siguiente intento. None si repetir no sirve de nada."""
    codigo = respuesta.status_code if respuesta is not None else None
    if codigo == 429:
        indicada = respuesta.headers.get("Retry-After", "")
        return float(indicada) if indicada.isdigit() else ESPERA_LIMITE
    if codigo is not None and 400 <= codigo < 500 and codigo != 408:
        return None
    return ESPERA * 2 ** intento


def pedir(url: str, *, metodo: str = "GET", espera: tuple = (20, 180), **opciones) -> requests.Response:
    for intento in range(INTENTOS):
        try:
            r = requests.request(metodo, url, timeout=espera, **opciones)
            r.raise_for_status()
            return r
        except requests.RequestException as exc:
            codigo = exc.response.status_code if exc.response is not None else None
            motivo = f"HTTP {codigo}" if codigo else type(exc).__name__
            pausa = _espera(exc.response, intento)
        logger.warning("%s: intento %s de %s, %s", url, intento + 1, INTENTOS, motivo)
        if pausa is None or intento == INTENTOS - 1:
            break
        time.sleep(pausa)
    raise ErrorDescarga(f"No se pudo descargar {url} ({motivo}).", codigo)


def bajar(url: str, **opciones) -> bytes:
    return pedir(url, **opciones).content


def bajar_json(url: str, **opciones):
    r = pedir(url, **opciones)
    try:
        return r.json()
    except ValueError as exc:
        raise ErrorDescarga(f"{url} no devolvió JSON.") from exc
