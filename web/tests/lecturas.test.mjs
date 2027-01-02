/* Textos, años y estados que la web deduce de lo que responde la API. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as lecturas from "../app/components/lecturas.js";
import { signed } from "../lib/format.js";
import { enlaceSinDatos, enlaceSinPronostico, leerDireccion } from "../app/components/direccion.js";
import { antiguedad, revisionDe } from "../app/components/revision.js";
import { corriente } from "./espacios.mjs";

const {
  aniosDePrueba, balance, cifraDescartada, coberturaPorAnio, comparacion, confianza, enLista, erroresDe, fechaDe, lecturaEnso, lecturaLluvia,
  lecturaPronostico, lecturaPrueba, medidaDe, mesDe, numero, plural, porQueAnio, sinPronostico, sobreRepetidas, supuestosEscenarios,
} = Object.fromEntries(Object.entries(lecturas).map(([nombre, f]) => [nombre, (...datos) => corriente(f(...datos))]));

const HOY = new Date(2026, 11, 30);

test("un cambio lleva signo, salvo que sea cero al redondearlo", () => {
  assert.deepEqual([4.03, -20, 0, 0.04, -0.04, 0.06, null].map((v) => signed(v)), ["+4,0", "−20,0", "0,0", "0,0", "0,0", "+0,1", "—"]);
  assert.deepEqual([signed(0.4, 0), signed(-10, 0)], ["0", "−10"]);
});

test("plurales, listas y fechas se leen en español", () => {
  assert.equal(plural(1, "cultivo", "cultivos"), "1 cultivo");
  assert.equal(plural(1234, "caso", "casos"), "1.234 casos");
  assert.equal(enLista([2022, 2023, 2024]), "2022, 2023 y 2024");
  assert.equal(numero(24.3), "24,3");
  assert.equal(numero(null), "—");
  assert.equal(mesDe(2026, 10), "octubre de 2026");
  assert.equal(fechaDe("2026-08-28"), "28 de agosto de 2026");
  for (const malo of ["2026-02-30", "2026-8-28", "ayer", null, undefined]) assert.equal(fechaDe(malo), null);
});

test("una fecha, o una cifra con su unidad, no se parte en dos renglones", () => {
  const { fechaCorta, mesCorto, periodoLegible } = lecturas;
  assert.deepEqual([lecturas.fechaDe("2026-08-28"), lecturas.mesDe(2026, 10)], ["28\u00a0de\u00a0agosto\u00a0de\u00a02026", "octubre\u00a0de\u00a02026"]);
  assert.deepEqual([fechaCorta("2026-12-05"), mesCorto(2026, 10), mesCorto("2026", "01")], ["5\u00a0dic\u00a02026", "oct\u00a02026", "ene\u00a02026"]);
  assert.deepEqual(["2020-02-01 a 2026-12-31", "1991-01 a 2026-11", "2019-2025", "2014", "Mapas vigentes"].map(periodoLegible),
    ["1\u00a0feb\u00a02020 a 31\u00a0dic\u00a02026", "ene\u00a01991 a nov\u00a02026", "2019-2025", "2014", "Mapas vigentes"]);
  assert.match(lecturas.cifraDescartada({ anio: 2025, valor: 37 }, 2024, 2025), /37,00\u00a0t\/ha en 2025/);
  assert.equal(lecturas.cifrasEnteras("El límite (5,99 t/ha) y el 8 % en 2025."), "El límite (5,99\u00a0t/ha) y el 8\u00a0% en 2025.");
  assert.equal(lecturas.cifrasEnteras("Normales de 1991-2020, a 90 m; rollo por 400 metros"), "Normales de 1991-\u20602020, a 90\u00a0m; rollo por 400\u00a0metros");
  assert.deepEqual([lecturas.plural(1, "año", "años"), lecturas.plural(32538, "pronóstico", "pronósticos")], ["1\u00a0año", "32.538\u00a0pronósticos"]);
});

test("el pronóstico del precio no promete más de lo que sabe el modelo", () => {
  const dia = (fecha, precio, sin_cambio = false) => ({ fecha, precio, low: precio - 200, high: precio + 200, sin_cambio });
  const lee = (dias, precio = 2000) => lecturaPronostico({ dias, vence: "2027-01-13" }, precio);
  assert.match(lecturaPronostico(null, 2000), /^No hay pronóstico/);
  assert.match(lee([]), /llegaba hasta el 13 de enero de 2027, que ya pasó/);
  assert.equal(lee([dia("2027-01-12", 2500), dia("2027-01-13", 2600)]), "Para el 13 de enero de 2027 se espera cerca de $2.600 por kilo, entre $2.400 y $2.800.");
  assert.match(lee([dia("2027-01-13", 2100)]), /Ese rango incluye el último precio, así que puede subir o bajar\.$/);
  /* El día que solo repite el último precio no se presenta como un pronóstico. */
  assert.match(lee([dia("2027-01-12", 2500), dia("2027-01-13", 2000, true)]), /^Para el 12 de enero/);
  assert.match(lee([dia("2027-01-13", 2000, true)]), /^No pronosticamos un cambio: .*entre \$1\.800 y \$2\.200\.$/);

  const prueba = { error_pct: 11.63, sin_cambio_pct: 12, mejora_pct: 3.1, dentro_del_rango_pct: 68.4, n: 5000 };
  const [rango, error] = lecturaPrueba(prueba);
  assert.equal(rango, "El rango busca contener el precio 8 de cada 10 veces; en las pruebas lo logró 7 de cada 10 (68,4 %).");
  assert.match(error, /se equivocó en promedio 11,63\s% y repetir siempre el último precio, 12,00\s%: la mejora es pequeña, del 3,1\s%\.$/);
  assert.match(lecturaPrueba({ ...prueba, dentro_del_rango_pct: 79 })[0], /lo logró \(79\s%\)/);
  assert.match(lecturaPrueba({ ...prueba, mejora_pct: -1 })[1], /no lo mejora\.$/);
  assert.equal(lecturaPrueba({ ...prueba, dentro_del_rango_pct: null }).length, 1);
  assert.deepEqual(lecturaPrueba(null), []);
});

test("la fase de El Niño sale del dato y lleva su mes; sin dato no se afirma ninguna", () => {
  const nino = lecturaEnso({ anio: 2026, mes: 10, fase: "El Niño", oni: 2.73 }, HOY);
  assert.deepEqual([nino.nombre, nino.clase, nino.oni, nino.periodo, nino.antiguo], ["El Niño", "nino", 2.73, "octubre de 2026", false]);
  assert.equal(lecturaEnso({ anio: 2026, mes: 10, fase: "Neutro", oni: 0.1 }, HOY).nombre, "Fase neutral");
  assert.equal(lecturaEnso({ anio: 2025, mes: 12, fase: "La Niña", oni: -0.6 }, HOY).antiguo, true);
  for (const sinDato of [null, undefined, {}, { anio: 2026, mes: 10, fase: null }]) assert.equal(lecturaEnso(sinDato, HOY), null);
});

test("la lluvia por región dice dónde cambia más y qué no es concluyente", () => {
  const region = (nombre, nino, nina, p) => ({ region: nombre, el_nino_pct: nino, la_nina_pct: nina, neutro_pct: 2, valor_p: p });
  const datos = { desde: "2007-01", hasta: "2026-11", regiones: [region("Caribe", -18.8, 22.9, 0.013), region("Amazonía", -3.1, 1.8, 0.155)] };
  assert.deepEqual(lecturaLluvia(datos), {
    periodo: "enero de 2007 a noviembre de 2026",
    mayor: "Donde más cambia es en la región Caribe: 18,8 % menos lluvia de lo normal con El Niño y 22,9 % más con La Niña.",
    dudosas: "En la región Amazonía la diferencia no es concluyente.",
  });
  assert.equal(lecturaLluvia({ ...datos, regiones: datos.regiones.slice(0, 1) }).dudosas, "");
  const publicado = JSON.parse(readFileSync(new URL("../public/lluvia_enso.json", import.meta.url), "utf8"));
  assert.equal(publicado.regiones.length, 5);
  assert.doesNotMatch(Object.values(lecturaLluvia(publicado)).join(" "), /NaN|undefined|Invalid/);
});

test("se explica por qué el año todavía es un pronóstico y qué municipios no tienen", () => {
  assert.equal(porQueAnio({ anio_oficial: 2025, anio_proximo: 2026 }), "La EVA de 2026 aún no se publica: el último año con cifras oficiales es 2025.");
  for (const sin of [undefined, {}, { anio_oficial: 2025, anio_proximo: 2025 }, { anio_oficial: null, anio_proximo: null }]) assert.equal(porQueAnio(sin), "");
  const modelo = { anio_oficial: 2025, anio_proximo: 2027 };
  assert.equal(porQueAnio(modelo, [2026, 2027]), "Las EVA de 2026 y 2027 aún no se publican: el último año con cifras oficiales es 2025.");
  assert.match(porQueAnio(modelo, [2026]), /^La EVA de 2026 aún no se publica/, "manda el año que se ve, no el que abre la página");
  assert.equal(porQueAnio(undefined, [2026]), "");
  const falta = (n, enteros) => sinPronostico({ municipios_sin_pronostico: n, departamentos_sin_pronostico: enteros });
  assert.match(falta(20, ["Bogotá, D.C."]), /^20 municipios no tienen pronóstico, y por eso Bogotá, D\.C\. no aparece en la lista: /);
  assert.match(falta(1, []), /^1 municipio no tiene pronóstico: /);
  assert.equal(falta(0, []), "");
  assert.equal(sinPronostico(undefined), "");
});

test("la dirección se lee sin los valores vacíos y el aviso nombra lo que no existe", () => {
  assert.deepEqual(leerDireccion(new URLSearchParams("departamento=&cultivo=x&otro=1"), ["departamento", "cultivo", "anio"]), { cultivo: "x" });
  assert.equal(enlaceSinDatos(["un mercado"], "precios recientes"), "El enlace no corresponde a un mercado con precios recientes.");
  assert.equal(enlaceSinPronostico(["un municipio"]), "El enlace no corresponde a un municipio con pronóstico.");
  assert.equal(enlaceSinPronostico(["un cultivo", "un año"]), "El enlace no corresponde a un cultivo y un año con pronóstico.");
});

test("solo se avisa de una cifra que el modelo no usó si es posterior a la referencia, y se dice por qué", () => {
  assert.match(cifraDescartada({ anio: 2025, valor: 37 }, 2024, 2025), /37,00 t\/ha en 2025, que el modelo no usó: el rendimiento o el área parecen un error de reporte\.$/);
  /* La EVA de 2026 puede cargarse antes de volver a entrenar: no es que la cifra parezca un error. */
  assert.match(cifraDescartada({ anio: 2026, valor: 3 }, 2025, 2025), /3,00 t\/ha en 2026, que el modelo no usó: se entrenó con cosechas hasta 2025\.$/);
  assert.match(cifraDescartada({ anio: 2026, valor: 3 }, 2025), /en 2026, que el modelo no usó\.$/, "sin saber con qué se entrenó, no se inventa la razón");
  /* Chontaduro en Orito: el rendimiento no cambió; lo que cayó fue el área. */
  assert.match(cifraDescartada({ anio: 2025, valor: 1.75 }, 2024), /1,75 t\/ha/, "con los decimales de la API");
  assert.doesNotMatch(cifraDescartada({ anio: 2025, valor: 10 }, 2024, 2025), /descart|por parecer/);
  /* Si la versión no guardó con qué cosechas se entrenó, no se da un motivo. */
  const sinGuardar = { metricas: {}, anio_oficial: 2026 };
  assert.deepEqual([lecturas.ultimaCosecha(sinGuardar), lecturas.entrenadoHasta(sinGuardar)], [undefined, 2026]);
  assert.match(cifraDescartada({ anio: 2026, valor: 6 }, 2024, lecturas.ultimaCosecha(sinGuardar)), /en 2026, que el modelo no usó\.$/);
  for (const [ultimo, anio] of [[{ anio: 2025, valor: 5 }, 2025], [null, 2025], [{ anio: 2025, valor: 5 }, null]]) assert.equal(cifraDescartada(ultimo, anio), "");
});

test("los escenarios dicen qué índice suponen y si el actual es más fuerte", () => {
  const metricas = { escenarios_oni: { Neutral: 0, "El Niño": 1, "La Niña": -1 } };
  const enso = (oni) => ({ anio: 2026, mes: 10, oni });
  assert.equal(supuestosEscenarios(metricas, enso(2.73)),
    "El escenario El Niño supone un índice ONI de +1 y el de La Niña, de −1. El último dato es +2,73, de octubre de 2026, más que lo que supone el escenario El Niño.");
  assert.match(supuestosEscenarios(metricas, enso(-0.4)), /El último dato es −0,40, de octubre de 2026\.$/);
  assert.match(supuestosEscenarios(metricas, null), /de −1\.$/);
  assert.equal(supuestosEscenarios({}, enso(1)), "");
});

test("la confianza y los aciertos por año salen de las métricas o no se muestran", () => {
  const aUno = (metricas) => confianza(metricas, medidaDe({ metricas, anio_oficial: 2025, anio_proximo: 2026 }));
  assert.deepEqual(aUno(undefined), []);
  /* El error y los aciertos son de los mismos casos: no se usa la cobertura de todas las cifras (96,8 %). */
  const cambiaron = { modelo: { error_relativo_mediano: 0.1114 }, cobertura_rango_90: 0.9272 };
  assert.deepEqual(aUno({ actualizadas: cambiaron, cobertura_rango_90: 0.968 }), [
    "Cuando la cifra cambió de un año a otro, el pronóstico se desvió menos del 11,1 % en la mitad de los casos de prueba y el rango contuvo el valor real en el 92,7 %.",
  ]);
  assert.match(aUno({ actualizadas: { modelo: cambiaron.modelo }, cobertura_rango_90: 0.968 })[0], /casos de prueba\.$/);
  assert.equal(coberturaPorAnio({}), null);
  const fila = (horizonte, anio, cobertura_actualizadas) => ({ horizonte, anio, n: 100, cobertura: 0.95, cobertura_actualizadas });
  const { filas, texto } = coberturaPorAnio({ cobertura_por_anio: [fila(1, 2025, 0.927), fila(2, 2025, 0.7), fila(1, 2024, 0.83)] });
  assert.deepEqual(filas.map((f) => [f.horizonte, f.anio]), [[1, 2024], [1, 2025], [2, 2025]]);
  assert.match(texto, /^En 2024 el rango acertó menos: contuvo el 83\s% de las cifras que cambiaron, por debajo del 90\s% que se busca\.$/);
});

test("un pronóstico se juzga con lo que se midió a su misma distancia", () => {
  const error = (mae) => ({ n: 20, mae, rmse: 2 * mae });
  const metricas = {
    modelo: error(0.5), referencias: { modelo_mismas_filas: error(0.5), anio_anterior: error(0.6) }, cobertura_rango_90: 0.97,
    actualizadas: { modelo: { ...error(0.9), error_relativo_mediano: 0.11 }, anio_anterior: error(1), cobertura_rango_90: 0.93 },
    a_dos_anios: { modelo: error(1.3), anio_anterior: error(1.2), cobertura_rango_90: 0.94 },
    cobertura_por_anio: [{ horizonte: 1, anio: 2025, cobertura: 0.97, cobertura_actualizadas: 0.93 }, { horizonte: 2, anio: 2025, cobertura: 0.94, cobertura_actualizadas: 0.886 }],
  };
  const de = (anio_proximo, m = metricas) => {
    const medida = medidaDe({ metricas: m, anio_oficial: 2025, anio_proximo });
    return [medida.anios, medida.modelo?.mae, medida.cobertura, medida.conCambio, erroresDe(medida)[0]?.repetir];
  };
  assert.deepEqual(de(2026), [1, 0.5, 0.97, 0.93, 0.6]);
  assert.deepEqual(de(2027), [2, 1.3, 0.94, 0.886, 1.2]);
  const { a_dos_anios, ...soloUno } = metricas;
  assert.deepEqual(de(2027, soloUno), de(2026), "si la versión no lo midió, queda lo de un año");
  assert.deepEqual(de(2027, { ...metricas, cobertura_por_anio: undefined }), [2, 1.3, 0.94, undefined, 1.2], "ni se inventan los aciertos que faltan");
  assert.deepEqual([undefined, null, {}].map((m) => medidaDe(m).anios), [1, 1, 1]);

  /* La EVA de 2026 puede cargarse antes de volver a entrenar: el pronóstico de 2027 sigue hecho con cosechas hasta 2025. */
  const sinReentrenar = (hasta) => medidaDe({ metricas: { ...metricas, anios_datos: [2019, hasta] }, anio_oficial: 2026, anio_proximo: 2027 });
  assert.deepEqual([2025, 2026].map((hasta) => [sinReentrenar(hasta).anios, sinReentrenar(hasta).cobertura]), [[2, 0.94], [1, 0.97]]);

  const [aviso, general] = confianza(metricas, medidaDe({ metricas, anio_oficial: 2025, anio_proximo: 2027 }));
  assert.match(aviso, /^El pronóstico de 2027 se hizo con cosechas hasta 2025: .* dos años de anticipación\.$/);
  assert.match(general, /1,3 frente a 1,2|1,30 frente a 1,20/);
});

test("los años de prueba salen de las métricas, con el texto anterior y con el nuevo", () => {
  assert.deepEqual(aniosDePrueba({ validacion: "backtest de origen móvil, años [2023, 2022, 2023]" }), ["2022", "2023"]);
  assert.deepEqual(aniosDePrueba({ validacion: "Año 2025, pronosticado sin conocerlo" }), ["2025"]);
  assert.deepEqual(aniosDePrueba(undefined), []);
});

test("la comparación solo trae los grupos que midió el modelo", () => {
  const error = (mae) => ({ n: 20, mae, rmse: 2 * mae });
  const referencias = { modelo_mismas_filas: error(0.5), anio_anterior: error(0.6), promedio_historico: error(0.8) };
  const resumen = (metricas) => comparacion(metricas).map((g) => [g.titulo, g.n, g.filas.map((f) => f.metodo)]);
  assert.deepEqual(resumen({}), []);
  assert.deepEqual(resumen({ referencias: {} }), []);
  assert.deepEqual(resumen({ referencias }), [["Todas las cifras", 20, ["Modelo Alpa", "Repetir la última cifra", "Promedio histórico"]]]);

  assert.deepEqual(erroresDe({}), []);
  assert.deepEqual(erroresDe(medidaDe({ metricas: { referencias } })).map((e) => [e.nombre, e.modelo, e.repetir]), [["Error medio", 0.5, 0.6], ["Error grande (RMSE)", 1, 1.2]]);

  const otra = { modelo: error(1.6), anio_anterior: error(1.7), mediana_historica: error(2.1) };
  assert.deepEqual(resumen({ referencias: { ...referencias, mediana_historica: error(0.7) }, actualizadas: otra, a_dos_anios: otra }),
    ["Todas las cifras", "Solo las cifras que cambiaron", "Todas, a dos años"]
      .map((titulo) => [titulo, 20, ["Modelo Alpa", "Repetir la última cifra", "Mediana histórica"]]));
});

test("el balance no dice que el modelo gana cuando no gana", () => {
  const con = (mae, rmse) => balance({ filas: [{ mae, rmse }, { mae: 1, rmse: 2 }] });
  assert.match(con(0.9, 1.9), /^El modelo se equivoca menos .* y en los errores grandes/);
  assert.match(con(0.9, 2.1), /pero no en los errores grandes/);
  assert.match(con(1.1, 1.9), /no le gana a repetir la última cifra .* pero reduce los errores grandes/);
  assert.match(con(1.1, 2.1), /se equivoca igual o menos que el modelo/);
  assert.match(sobreRepetidas({ cifras_repetidas: 0.56, validacion: "Año 2025" }), /^El 56\s% de los rendimientos de 2025 es idéntico/);
  assert.match(sobreRepetidas({}), /^Muchos municipios/);
});

/* ── Tarjeta de revisión, con el ejemplo real del contrato ── */
const { evidencia, prioridad_revision: prioridad } =
  JSON.parse(readFileSync(new URL("../../docs/alpa/ejemplos/prediccion-disponible.json", import.meta.url), "utf8")).respuesta;

test("revisar y monitorear se muestran solo con toda la evidencia", () => {
  for (const nivel of ["revisar", "monitorear"]) {
    assert.deepEqual(revisionDe(evidencia, { ...prioridad, nivel }), { nivel, motivo: prioridad.motivo });
  }
});

test("si falta evidencia no hay prioridad y se dice qué falta", () => {
  const motivo = (e, p) => {
    const r = revisionDe(e, p);
    assert.equal(r.nivel, "sin_evidencia");
    return r.motivo;
  };
  assert.equal(motivo({ ...evidencia, fecha_corte: "2026-02-30" }, prioridad), "Falta la fecha de corte de los datos.");
  assert.equal(motivo({ ...evidencia, version_modelo: null, fuentes: [] }, prioridad), "Falta la versión del modelo y la procedencia de los datos.");
  assert.equal(motivo(evidencia, { ...prioridad, referencia_anio: null }), "Falta el rendimiento observado de referencia y su año.");
  assert.equal(motivo({ ...evidencia, unidad: "kg/ha" }, prioridad), "Falta la unidad de medida.");
  assert.match(motivo(undefined, undefined), /^Falta el rendimiento observado .* y el motivo de la prioridad\.$/);
  assert.equal(motivo(evidencia, { ...prioridad, nivel: "urgente" }), "La consulta no trajo una prioridad de revisión.");
});

test("el motivo que da la API para no tener evidencia se respeta", () => {
  const api = { nivel: "sin_evidencia", motivo: "Falta la fecha de corte.", referencia_t_ha: null, referencia_anio: null };
  assert.deepEqual(revisionDe({}, api), { nivel: "sin_evidencia", motivo: "Falta la fecha de corte." });
});

test("la antigüedad de la referencia se mide contra la fecha de corte", () => {
  assert.equal(antiguedad({ fecha_corte: "2026-08-28" }, { referencia_anio: 2021 }), 5);
});
