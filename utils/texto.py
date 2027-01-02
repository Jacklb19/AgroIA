"""Claves de texto para cruzar nombres entre fuentes."""
import unicodedata


def clave(texto) -> str:
    """Mayúsculas, sin tildes y con espacios simples: "Maíz " y "MAIZ" dan la misma clave."""
    if not isinstance(texto, str):
        return ""
    sin_tildes = "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")
    return " ".join(sin_tildes.upper().split())
