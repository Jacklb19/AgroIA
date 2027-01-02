"""Comparación de la lluvia de cada región entre las fases de El Niño."""
import pandas as pd

from validate.lluvia_enso import comparar


def _region(nombre, efecto):
    """Veinte años con episodios de doce meses; en El Niño llueve `efecto` veces lo normal, y en La Niña lo contrario."""
    fases = (["El Niño"] * 12 + ["Neutro"] * 17 + ["La Niña"] * 12 + ["Neutro"] * 7) * 5
    normal = [10 if i % 2 else 200 for i in range(len(fases))]
    factor = {"El Niño": efecto, "La Niña": 2 - efecto, "Neutro": 1}
    return pd.DataFrame({
        "region": nombre, "fecha": pd.date_range("2000-01-01", periods=len(fases), freq="MS"), "fase": fases,
        "normal": normal, "lluvia": [n * factor[f] for n, f in zip(normal, fases)],
    })


def test_mide_el_efecto_y_ordena_por_region():
    tabla = comparar(pd.concat([_region("Sin efecto", 1), _region("Caribe", .75)]))
    assert tabla["region"].tolist() == ["Caribe", "Sin efecto"]
    assert tabla.loc[0, ["el_nino_pct", "la_nina_pct", "neutro_pct"]].tolist() == [-25, 25, 0]
    assert tabla.loc[0, "valor_p"] < .05
    assert tabla.loc[1, "valor_p"] == 1


def test_un_mes_seco_no_exagera_el_porcentaje():
    """10 mm donde lo normal son 5 es un 100 % más, pero casi no cambia lo que llovió en la fase."""
    g = pd.DataFrame({"region": "Andina", "fecha": pd.date_range("2020-01-01", periods=3, freq="MS"),
                      "fase": ["El Niño", "El Niño", "La Niña"], "lluvia": [10, 95, 100], "normal": [5, 95, 100]})
    assert comparar(g).loc[0, "el_nino_pct"] == 5
