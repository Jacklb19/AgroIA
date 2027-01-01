"""Relieve de Colombia para el vuelo y el cierre de Inicio, con las mismas alturas, colores y luz del mapa 3D de la portada, que sale de
`mapa3d.py`. Corre dentro de Blender, sin ventana, después de `preparar.py`:

    blender -b --factory-startup -P arte/relieve/maqueta.py -- <toma> <carpeta de salida> [cuadros] [lado] [muestras]

Tomas: `vuelo` y `vuelo-alto` (del país al valle del Magdalena, acostado y de pie) y `cierre`.
Cada cuadro sale en PNG con transparencia, y `camaras.json` guarda cómo se proyecta un punto de la maqueta en cada uno:
con eso la página dibuja encima los municipios con sus datos del día.
"""
import hashlib
import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

AQUI = Path(__file__).parent
MAPA = AQUI.parents[1] / "web" / "public" / "mapa3d"
MALLAS, VALLE = (AQUI / "maqueta" / n for n in ("mallas.npz", "valle.png"))
TOMA, SALIDA, *resto = sys.argv[sys.argv.index("--") + 1:]
CUADROS, LADO, MUESTRAS = (int(v) for v in (resto + ["41", "1200", "96"][len(resto):]))
SALIDA = Path(SALIDA)

LON0, LAT0 = -73.6, 4.4         # centro de la maqueta
ALTO = 15 / 111_320             # unidades por metro: 15 veces la altura real, como en la portada
FONDO = -0.5                    # hasta dónde baja el corte de tierra


def srgb(hexa):
    c = np.array([int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def crear(nombre, vertices, caras, material, suave=True):
    malla = bpy.data.meshes.new(nombre)
    malla.vertices.add(len(vertices))
    malla.vertices.foreach_set("co", np.asarray(vertices, "float32").ravel())
    lados = caras.shape[1]
    malla.loops.add(caras.size)
    malla.loops.foreach_set("vertex_index", caras.astype("int32").ravel())
    malla.polygons.add(len(caras))
    malla.polygons.foreach_set("loop_start", np.arange(0, caras.size, lados, dtype="int32"))
    malla.update(calc_edges=True)
    malla.polygons.foreach_set("use_smooth", np.full(len(caras), suave))
    malla.validate()
    malla.materials.append(material)
    ob = bpy.data.objects.new(nombre, malla)
    bpy.context.collection.objects.link(ob)
    return ob


def nodo(arbol, tipo, **valores):
    n = arbol.nodes.new(tipo)
    for k, v in valores.items():
        n.inputs[k].default_value = v
    return n


def material_suelo(valle):
    """La imagen del país y, encima, la del valle. Ya traen su luz: se ven tal cual y no alumbran a lo demás."""
    m = bpy.data.materials.new("Suelo")
    m.use_nodes = True
    a = m.node_tree
    a.nodes.clear()
    coord = a.nodes.new("ShaderNodeTexCoord")
    fotos = []
    for ruta, (oeste, sur, este, norte) in ((MAPA / "pais.webp", json.loads((MAPA / "mapa.json").read_text())["caja"]), (VALLE, valle)):
        lugar = a.nodes.new("ShaderNodeMapping")
        lugar.inputs["Location"].default_value = (-(oeste - LON0) / (este - oeste), -(sur - LAT0) / (norte - sur), 0)
        lugar.inputs["Scale"].default_value = (1 / (este - oeste), 1 / (norte - sur), 0)
        foto = a.nodes.new("ShaderNodeTexImage")
        foto.image, foto.extension, foto.interpolation = bpy.data.images.load(str(ruta)), "CLIP" if fotos else "EXTEND", "Cubic"
        foto.image.alpha_mode = "CHANNEL_PACKED"
        a.links.new(coord.outputs["Object"], lugar.inputs["Vector"])
        a.links.new(lugar.outputs["Vector"], foto.inputs["Vector"])
        fotos.append(foto)
    cerca = a.nodes.new("ShaderNodeValue")
    cerca.name = "Cerca"                # cuánto se ve la del valle: lo cambia cada cuadro
    parte = a.nodes.new("ShaderNodeMath")
    parte.operation = "MULTIPLY"
    union = a.nodes.new("ShaderNodeMix")
    union.data_type = "RGBA"
    factor, abajo, arriba = (next(e for e in union.inputs if e.name == n and e.type == t) for n, t in (("Factor", "VALUE"), ("A", "RGBA"), ("B", "RGBA")))
    luz, negro, mezcla, rayo, sale = (a.nodes.new(f"ShaderNode{n}") for n in ("Emission", "BsdfDiffuse", "MixShader", "LightPath", "OutputMaterial"))
    negro.inputs["Color"].default_value = (0, 0, 0, 1)
    for de, a_ in ((cerca.outputs[0], parte.inputs[0]), (fotos[1].outputs["Alpha"], parte.inputs[1]), (parte.outputs[0], factor), (fotos[0].outputs["Color"], abajo), (fotos[1].outputs["Color"], arriba),
                   (next(x for x in union.outputs if x.type == "RGBA"), luz.inputs["Color"]), (rayo.outputs["Is Camera Ray"], mezcla.inputs[0]), (negro.outputs[0], mezcla.inputs[1]),
                   (luz.outputs[0], mezcla.inputs[2]), (mezcla.outputs[0], sale.inputs["Surface"])):
        a.links.new(de, a_)
    return m


def material_corte():
    """El corte de tierra: humus arriba y capas de arcilla y arena que ondulan hacia abajo."""
    m = bpy.data.materials.new("Corte")
    m.use_nodes = True
    a = m.node_tree
    b = next(n for n in a.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Specular IOR Level"].default_value = 0.1
    coord = a.nodes.new("ShaderNodeTexCoord")
    onda = nodo(a, "ShaderNodeTexNoise", Scale=0.9, Detail=4.0)
    grano = nodo(a, "ShaderNodeTexNoise", Scale=34.0, Detail=8.0, Roughness=0.7)
    ejes = a.nodes.new("ShaderNodeSeparateXYZ")
    suma = a.nodes.new("ShaderNodeMath")
    suma.operation = "MULTIPLY_ADD"
    suma.inputs[1].default_value = -0.36 * FONDO
    rango = nodo(a, "ShaderNodeMapRange", **{"From Min": FONDO * 0.82, "From Max": FONDO * -0.23, "To Min": 0.0, "To Max": 1.0})
    rampa = a.nodes.new("ShaderNodeValToRGB")
    capas = [(0.0, "#2a1c13"), (0.16, "#4c3120"), (0.30, "#6f4529"), (0.42, "#8a5a35"), (0.50, "#a87848"), (0.56, "#7a4c2c"), (0.70, "#5b3923"), (0.84, "#3a2618"), (1.0, "#22170f")]
    e = rampa.color_ramp.elements
    while len(e) < len(capas):
        e.new(0.5)
    for punto, (pos, c) in zip(e, capas):
        punto.position = pos
        punto.color = (*srgb(c), 1)
    tono = nodo(a, "ShaderNodeHueSaturation")
    claro = nodo(a, "ShaderNodeMapRange", **{"From Min": 0.3, "From Max": 0.7, "To Min": 0.6, "To Max": 1.35})
    for de, a_ in ((coord.outputs["Object"], onda.inputs["Vector"]), (coord.outputs["Object"], grano.inputs["Vector"]),
                   (coord.outputs["Object"], ejes.inputs[0]), (onda.outputs[0], suma.inputs[0]), (ejes.outputs["Z"], suma.inputs[2]),
                   (suma.outputs[0], rango.inputs["Value"]), (rango.outputs[0], rampa.inputs[0]), (rampa.outputs[0], tono.inputs["Color"]),
                   (grano.outputs[0], claro.inputs["Value"]), (claro.outputs[0], tono.inputs["Value"]), (tono.outputs[0], b.inputs["Base Color"])):
        a.links.new(de, a_)
    relieve = nodo(a, "ShaderNodeBump", Strength=0.5, Distance=0.03)
    a.links.new(grano.outputs[0], relieve.inputs["Height"])
    a.links.new(relieve.outputs[0], b.inputs["Normal"])
    return m


def bloque(nombre, lat, lon, z, dentro, contorno, suelo, corte):
    """Superficie dentro del contorno y, por debajo de su borde, el corte de tierra."""
    n = z.shape[1]
    llena = dentro[:-1, :-1] & dentro[1:, :-1] & dentro[:-1, 1:] & dentro[1:, 1:]
    f, c = np.nonzero(llena)
    caras = np.stack([f * n + c, f * n + c + 1, (f + 1) * n + c + 1, (f + 1) * n + c], 1)
    X, Y = np.meshgrid(lon - LON0, lat - LAT0)
    puntos = np.stack([X.ravel(), Y.ravel(), z.ravel() * ALTO], 1)
    # Borde: aristas que pertenecen a una sola cara, en su sentido.
    ar = np.concatenate([caras[:, [i, (i + 1) % 4]] for i in range(4)])
    llave = np.sort(ar, 1) @ np.array([puntos.shape[0], 1])
    _, primero, veces = np.unique(llave, return_index=True, return_counts=True)
    borde = ar[primero[veces == 1]]
    # Los puntos del borde se llevan al contorno real: sin esto quedaría en escalera.
    del_borde = np.unique(borde)
    linea = contorno - np.array([LON0, LAT0])
    largo = np.r_[0, np.cumsum(np.hypot(*np.diff(linea, axis=0).T))]
    densa = np.stack([np.interp(np.arange(0, largo[-1], 0.004), largo, linea[:, i]) for i in (0, 1)], 1)
    from mathutils.kdtree import KDTree
    arbol = KDTree(len(densa))
    for i, p in enumerate(densa):
        arbol.insert((*p, 0), i)
    arbol.balance()
    for i in del_borde:
        p, _, d = arbol.find((puntos[i, 0], puntos[i, 1], 0))
        if d < 0.05:
            puntos[i, :2] = p.x, p.y
    usados = np.unique(caras)
    nuevo = np.full(len(puntos), -1)
    nuevo[usados] = np.arange(len(usados))
    crear(nombre, puntos[usados], nuevo[caras], suelo)
    # Corte: cada arista del borde baja hasta el fondo.
    ids, inv = np.unique(borde, return_inverse=True)
    inv = inv.reshape(borde.shape)
    arriba = puntos[ids]
    abajo = arriba.copy()
    abajo[:, 2] = FONDO
    k = len(ids)
    crear(nombre + " corte", np.r_[arriba, abajo], np.stack([inv[:, 1], inv[:, 0], inv[:, 0] + k, inv[:, 1] + k], 1), corte)


def escena():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    d = np.load(MALLAS)
    suelo, corte = material_suelo(d["valle"].tolist()), material_corte()
    for i in range(d["piezas"]):
        bloque(f"Pieza {i}", *(d[f"{k}{i}"] for k in ("lat", "lon", "z", "dentro", "contorno")), suelo, corte)

    mundo = bpy.data.worlds.new("Cielo")
    s.world = mundo
    mundo.use_nodes = True
    f = next(n for n in mundo.node_tree.nodes if n.type == "BACKGROUND")
    f.inputs[0].default_value = (0.70, 0.80, 0.86, 1)
    f.inputs[1].default_value = 0.42
    # El suelo ya trae su luz: estas solo alumbran el corte de tierra y dan la sombra sobre la mesa.
    for nombre, giro, fuerza, tono, angulo in (("Sol", (math.radians(52), 0, math.radians(-128)), 2.6, (1, 0.94, 0.84), 24),
                                               ("Relleno", (math.radians(60), 0, math.radians(-35)), 1.9, (1, 0.93, 0.84), 40)):
        luz = bpy.data.lights.new(nombre, "SUN")
        luz.energy, luz.color, luz.angle = fuerza, tono, math.radians(angulo)
        ob = bpy.data.objects.new(nombre, luz)
        ob.rotation_euler = giro
        s.collection.objects.link(ob)

    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, FONDO - 0.02))
    bpy.context.object.is_shadow_catcher = True

    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.use_adaptive_sampling = MUESTRAS, False, False      # quitar el ruido borraría el detalle del suelo
    s.cycles.max_bounces = 3
    s.render.use_persistent_data = True
    p = bpy.context.preferences.addons["cycles"].preferences
    for tipo in ("OPTIX", "CUDA"):
        try:
            p.compute_device_type = tipo
            p.refresh_devices()
            for x in p.devices:
                x.use = x.type == tipo
            s.cycles.device = "GPU"
            break
        except TypeError:
            continue
    s.render.film_transparent = True
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    s.view_settings.view_transform = "Standard"         # los colores del suelo salen iguales a los de su imagen
    camara = bpy.data.objects.new("Cámara", bpy.data.cameras.new("Cámara"))
    s.collection.objects.link(camara)
    s.camera = camara
    return s, camara


def mirar(camara, ojo, objetivo):
    camara.location = ojo
    camara.rotation_euler = (Vector(objetivo) - Vector(ojo)).to_track_quat("-Z", "Y").to_euler()


def orbita(objetivo, distancia, altura, giro):
    """Ojo a `altura` grados sobre el horizonte y `giro` grados al oriente del sur."""
    a, g = math.radians(altura), math.radians(giro)
    return Vector(objetivo) + distancia * Vector((math.cos(a) * math.sin(g), -math.cos(a) * math.cos(g), math.sin(a)))


def suavizar(t):
    return t * t * (3 - 2 * t)


def toma(camara, t):
    """Coloca la cámara en el momento t (0 a 1) y devuelve el tamaño de la imagen."""
    if TOMA == "cierre":
        camara.data.lens = 60
        mirar(camara, orbita((0.2, 0.2, 0), 33, 27, -64), (0.2, 0.2, 0))
        return LADO, round(LADO * 0.5)
    # Vuelo: de la vista del país al valle del Magdalena, a la altura de El Espinal. Se acerca a ritmo constante, no a saltos.
    # `vuelo-alto` es el mismo recorrido para el teléfono, con la pantalla de pie.
    alto = TOMA == "vuelo-alto"
    k = suavizar(t)
    camara.data.lens = 85 - 45 * k
    espinal = Vector((-74.885 - LON0, 4.151 - LAT0, 0.1))
    objetivo = Vector((0.15, 0.1, -0.2)).lerp(espinal, 1 - (1 - k) ** 2.2)
    lejos, cerca = (68, 4.2) if alto else (50, 3.6)
    # Al comienzo la maqueta deja libre el lugar del título: a la izquierda o, de pie, arriba.
    camara.data.shift_x, camara.data.shift_y = (0, 0.10 * (1 - k)) if alto else (-0.15 * (1 - k), 0.02 * (1 - k))
    mirar(camara, orbita(objetivo, lejos * (cerca / lejos) ** k, 52 - 32 * k, -14 + 6 * k), objetivo)
    return (LADO, round(LADO * 1.7)) if alto else (LADO, round(LADO * 9 / 16))


def exageracion(t):
    """De lejos la altura va exagerada para que se lea; de cerca parecería un campo de agujas."""
    return 0.44 if TOMA == "cierre" else 0.8 - 0.42 * suavizar(t)


def main():
    SALIDA.mkdir(parents=True, exist_ok=True)
    s, camara = escena()
    camaras, registro = [], SALIDA / "camaras.json"
    # Un cuadro ya dibujado se conserva solo si el relieve, el tamaño y la cámara son los mismos.
    huella = [*(hashlib.md5(r.read_bytes()).hexdigest() for r in (MALLAS, VALLE, MAPA / "pais.webp")), LADO, MUESTRAS]
    antes = json.loads(registro.read_text()) if registro.exists() else {}
    previas = antes["m"] if antes.get("huella") == huella else []
    for i in range(CUADROS):
        t = i / (CUADROS - 1) if CUADROS > 1 else 0.35
        ancho, alto = toma(camara, t)
        bpy.data.materials["Suelo"].node_tree.nodes["Cerca"].outputs[0].default_value = 0 if TOMA == "cierre" else suavizar(min(1, max(0, (t - 0.3) / 0.3)))
        for pieza in s.objects:
            if pieza.is_shadow_catcher:
                pieza.location.z = (FONDO - 0.02) * exageracion(t)
            elif pieza.type == "MESH":
                pieza.scale.z = exageracion(t)
        s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = ancho, alto, 100
        bpy.context.view_layer.update()
        m = camara.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=ancho, y=alto) @ camara.matrix_world.inverted() @ Matrix.Diagonal((1, 1, exageracion(t), 1))
        camaras.append([round(m[f][c], 5) for f in (0, 1, 3) for c in range(4)])
        ruta = SALIDA / f"{i:03d}.png"
        if ruta.exists() and previas[i:i + 1] == [camaras[i]]:
            continue
        s.render.filepath = str(ruta)
        inicio = time.time()
        bpy.ops.render.render(write_still=True)
        print(f"cuadro {i} en {time.time() - inicio:.1f} s", flush=True)
        registro.write_text(json.dumps({"lon0": LON0, "lat0": LAT0, "alto": ALTO, "huella": huella, "m": camaras + previas[i + 1:]}))


main()
