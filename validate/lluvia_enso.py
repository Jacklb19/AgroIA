"""
Cuánto cambia la lluvia de cada región con El Niño y La Niña, con el clima cargado en la base.

  python -m validate.lluvia_enso
  python -m validate.lluvia_enso --json web/public/lluvia_enso.json

De cada región se suma la lluvia de sus municipios en los meses de una fase y se compara con la suma de lo normal en
esos meses (1991-2020). Promediar el porcentaje de cada mes exageraría los meses secos.

El valor p compara la diferencia entre El Niño y La Niña con la que sale al correr las fases en el tiempo, un mes a la
vez. Así se respeta que un episodio dura muchos meses seguidos y que a municipios vecinos les llueve parecido, dos cosas
que un ANOVA corriente ignora.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy import text

from load.db import get_engine

FASES = {"El Niño": "el_nino_pct", "La Niña": "la_nina_pct", "Neutro": "neutro_pct"}


def leer(engine) -> pd.DataFrame:
    """Lluvia y lluvia normal de cada mes y región, en milímetros sumados de sus municipios."""
    with engine.connect() as conn:
        return pd.read_sql(text("""
            SELECT nombre_region AS region, fecha, fase_enso AS fase,
                   SUM(precipitacion_mm) AS lluvia, SUM(precipitacion_normal_mm) AS normal
            FROM v_clima_municipal WHERE fase_enso <> 'Sin dato'
            GROUP BY 1, 2, 3 ORDER BY 1, 2"""), conn)


def frente_a_lo_normal(g: pd.DataFrame, fase: str) -> float:
    """Diferencia porcentual entre lo que llovió y lo normal en los meses de una fase."""
    meses = g[g["fase"] == fase]
    return 100 * (meses["lluvia"].sum() / meses["normal"].sum() - 1)


def valor_p(g: pd.DataFrame) -> float:
    """Proporción de desplazamientos con una diferencia entre El Niño y La Niña igual o mayor que la observada."""
    fase = g["fase"].to_numpy()
    diferencias = [abs(frente_a_lo_normal(d, "El Niño") - frente_a_lo_normal(d, "La Niña"))
                   for d in (g.assign(fase=np.roll(fase, k)) for k in range(len(g)))]
    return float(np.mean(np.array(diferencias) >= diferencias[0] - 1e-9))


def comparar(meses: pd.DataFrame) -> pd.DataFrame:
    """Una fila por región, de la más a la menos afectada por El Niño."""
    return pd.DataFrame([
        {"region": region, **{columna: round(frente_a_lo_normal(g, f), 1) for f, columna in FASES.items()},
         "valor_p": round(valor_p(g), 3)}
        for region, g in meses.groupby("region")
    ]).sort_values("el_nino_pct", ignore_index=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--json", type=Path, help="guarda el resultado para la página")
    args = parser.parse_args()

    meses = leer(get_engine())
    tabla = comparar(meses)
    por_fase = meses.drop_duplicates("fecha")["fase"].value_counts()
    print(tabla.to_string(index=False))
    print(f"\nMeses: {', '.join(f'{f} {por_fase[f]}' for f in FASES)}")
    if args.json:
        args.json.write_text(json.dumps({
            "desde": f"{meses['fecha'].min():%Y-%m}", "hasta": f"{meses['fecha'].max():%Y-%m}",
            "meses": {columna.removesuffix("_pct"): int(por_fase[f]) for f, columna in FASES.items()},
            "regiones": tabla.to_dict("records"),
        }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
