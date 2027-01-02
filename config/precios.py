"""Direcciones, calendario y nombres propios de los precios mayoristas de cada día (SIPSA, DANE)."""
from datetime import date, timedelta

from dateutil.easter import easter

# Boletín de cada día hábil: 36 productos en unos quince mercados, solo con el precio promedio.
URL_BOLETIN = "https://www.dane.gov.co/files/operaciones/SIPSA/anex-SIPSADiario-{dia}.xlsx"
MESES = ("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")

# Año Nuevo, jueves y viernes santos y Navidad: desde 2022 no hay un solo precio en esos días. En los demás festivos sí los hay.
SIN_MERCADO = [dia for anio in range(2020, 2101)
               for dia in (date(anio, 1, 1), easter(anio) - timedelta(days=3), easter(anio) - timedelta(days=2), date(anio, 12, 25))]

PRECIO_MAX_KG = 200_000      # por encima, lo más probable es un error de digitación de la fuente

# Mercados que el boletín escribe distinto → nombre con el que ya están en dim_central_abastos.
MERCADO_BOLETIN = {
    "Bogotá, Corabastos": "Bogotá, D.C., Corabastos",
    "Ibagué, La 21": "Ibagué, Plaza La 21",
    "Medellín, CMA": "Medellín, Central Mayorista de Antioquia",
    "Pereira, La 41": "Pereira, La 41-Impala",
    "Popayán": "Popayán, Plaza de mercado del barrio Bolívar",
    "Santa Marta": "Santa Marta (Magdalena)",
    "Tunja": "Tunja, Complejo de Servicios del Sur",
}
# En el boletín estas columnas son el promedio de los dos mercados de la ciudad, no un mercado.
CIUDADES_PROMEDIADAS = {"Barranquilla", "Valledupar"}

# El servicio web escribe los grupos en mayúsculas y sin tildes.
GRUPOS = {
    "FRUTAS": "Frutas",
    "VERDURAS Y HORTALIZAS": "Verduras y hortalizas",
    "TUBERCULOS, RAICES Y PLATANOS": "Tubérculos, raíces y plátanos",
}
