/* Traduce las variables del modelo de pronóstico (models/train_pronostico.py)
   a lenguaje claro para el panel "Por qué este resultado". */

const ETIQUETAS = {
  // Grupos de variables de las versiones actuales. Los de abajo son de versiones anteriores que aún se pueden activar.
  historia:        "Lo que ha rendido antes en el municipio",
  pais:            "Cómo le va a este cultivo en el país",
  departamento:    "Cómo le va en el departamento",
  ubicacion:       "Ubicación y altitud",
  area:            "Área cosechada",
  clima:           "Lluvia y temperatura habituales",
  suelo:           "Aptitud del suelo (UPRA)",

  y_lag1:          "Rendimiento del año anterior",
  y_lag2:          "Rendimiento de hace dos años",
  y_hist_mean:     "Promedio histórico en el municipio",
  y_hist_std:      "Qué tanto ha variado el rendimiento",
  n_prev:          "Años con datos registrados",
  y_trend:         "Tendencia reciente",
  area_lag1_log:   "Área cosechada el año anterior",
  crop_nat_lag1:   "Rendimiento nacional del cultivo el año anterior",
  crop_dept_prior: "Rendimiento típico en el departamento",
  crop_nat_prior:  "Rendimiento típico nacional del cultivo",
  id_cultivo:      "Tipo de cultivo",
  dept_code:       "Departamento",
  id_region:       "Región natural",
  lat:             "Ubicación (latitud)",
  lon:             "Ubicación (longitud)",
  permanente:      "Cultivo permanente o transitorio",
  aptitud:         "Aptitud del suelo (UPRA)",
  clim_lluvia:     "Lluvia típica del municipio",
  clim_temp:       "Temperatura típica del municipio",
  oni:             "Fenómeno El\u00a0Niño / La\u00a0Niña",
  oni_lag1:        "El\u00a0Niño / La\u00a0Niña del año anterior",
};

export function labelFeature(key) {
  return ETIQUETAS[key] || String(key || "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
