"""Mazorca 3D para la lista de precios de Inicio. Corre dentro de Blender, sin ventana:

    blender -b --factory-startup -P arte/relieve/mazorca.py -- <carpeta de salida> [cuadros] [alto] [muestras]

Da una vuelta completa: la página avanza de cuadro al bajar. Es una ilustración; no representa ningún dato.
"""
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

SALIDA, *resto = sys.argv[sys.argv.index("--") + 1:]
CUADROS, ALTO, MUESTRAS = (int(v) for v in (resto + ["36", "1000", "64"][len(resto):]))
SALIDA = Path(SALIDA)
LARGO, RADIO, HILERAS, GRANOS = 5.2, 0.74, 16, 40
azar = random.Random(7)


def srgb(hexa):
    c = np.array([int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)) + (1,)


def perfil(t):
    """Radio de la tusa a lo largo de la mazorca: gruesa abajo y roma en la punta."""
    return RADIO * (0.93 + 0.10 * math.sin(math.pi * min(1, t * 1.5))) * (1 - max(0, (t - 0.55) / 0.45) ** 2.4 * 0.74)


def material(nombre, color, **valores):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = srgb(color)
    for k, v in valores.items():
        b.inputs[k].default_value = v
    return m, m.node_tree, b


def material_grano():
    m, a, b = material("Grano", "#f0a51c", Roughness=0.27)
    b.inputs["Subsurface Weight"].default_value = 0.12
    b.inputs["Subsurface Radius"].default_value = (0.10, 0.05, 0.012)
    b.inputs["Coat Weight"].default_value = 0.25
    b.inputs["Coat Roughness"].default_value = 0.18
    info = a.nodes.new("ShaderNodeObjectInfo")
    rampa = a.nodes.new("ShaderNodeValToRGB")
    e = rampa.color_ramp.elements
    tonos = [(0, "#c96f00"), (0.25, "#e68a00"), (0.6, "#f5a300"), (0.92, "#ffb91f"), (1, "#ffd672")]
    while len(e) < len(tonos):
        e.new(0.5)
    for punto, (pos, c) in zip(e, tonos):
        punto.position, punto.color = pos, srgb(c)
    # La corona del grano es más pálida que sus lados.
    coord = a.nodes.new("ShaderNodeTexCoord")
    ejes = a.nodes.new("ShaderNodeSeparateXYZ")
    alto = a.nodes.new("ShaderNodeMapRange")
    alto.inputs["From Min"].default_value, alto.inputs["From Max"].default_value = 0.2, 1.05
    mezcla = a.nodes.new("ShaderNodeMix")
    mezcla.data_type, mezcla.blend_type = "RGBA", "MULTIPLY"
    lados = [s for s in mezcla.inputs if s.type == "RGBA"]
    mezcla.inputs["Factor"].default_value = 1
    bajo = a.nodes.new("ShaderNodeValToRGB")
    bajo.color_ramp.elements[0].color, bajo.color_ramp.elements[1].color = srgb("#a4551a"), (1, 1, 1, 1)
    for de, a_ in ((info.outputs["Random"], rampa.inputs[0]), (rampa.outputs[0], lados[0]), (coord.outputs["Object"], ejes.inputs[0]),
                   (ejes.outputs["Z"], alto.inputs["Value"]), (alto.outputs[0], bajo.inputs[0]), (bajo.outputs[0], lados[1]),
                   (next(s for s in mezcla.outputs if s.type == "RGBA"), b.inputs["Base Color"])):
        a.links.new(de, a_)
    return m


def material_hoja():
    m, a, b = material("Hoja", "#8fae52", Roughness=0.62)
    b.inputs["Subsurface Weight"].default_value = 0.12
    b.inputs["Subsurface Radius"].default_value = (0.05, 0.08, 0.02)
    uv = a.nodes.new("ShaderNodeUVMap")
    ejes = a.nodes.new("ShaderNodeSeparateXYZ")
    estira = a.nodes.new("ShaderNodeMapping")
    estira.inputs["Scale"].default_value = (46, 0.8, 1)
    vetas = a.nodes.new("ShaderNodeTexNoise")
    vetas.inputs["Scale"].default_value, vetas.inputs["Detail"].default_value = 1.0, 3.0
    rampa = a.nodes.new("ShaderNodeValToRGB")
    e = rampa.color_ramp.elements
    tonos = [(0, "#d3dc98"), (0.28, "#a3c25c"), (0.65, "#6a9a32"), (1, "#467a26")]
    while len(e) < len(tonos):
        e.new(0.5)
    for punto, (pos, c) in zip(e, tonos):
        punto.position, punto.color = pos, srgb(c)
    tono = a.nodes.new("ShaderNodeHueSaturation")
    claro = a.nodes.new("ShaderNodeMapRange")
    for k, v in (("From Min", 0.3), ("From Max", 0.7), ("To Min", 0.72), ("To Max", 1.25)):
        claro.inputs[k].default_value = v
    relieve = a.nodes.new("ShaderNodeBump")
    relieve.inputs["Strength"].default_value, relieve.inputs["Distance"].default_value = 0.5, 0.02
    for de, a_ in ((uv.outputs[0], ejes.inputs[0]), (uv.outputs[0], estira.inputs[0]), (estira.outputs[0], vetas.inputs["Vector"]),
                   (ejes.outputs["Y"], rampa.inputs[0]), (rampa.outputs[0], tono.inputs["Color"]), (vetas.outputs[0], claro.inputs["Value"]),
                   (claro.outputs[0], tono.inputs["Value"]), (tono.outputs[0], b.inputs["Base Color"]), (vetas.outputs[0], relieve.inputs["Height"]),
                   (relieve.outputs[0], b.inputs["Normal"])):
        a.links.new(de, a_)
    return m


def malla_grano():
    """Un grano: bloque redondeado, más ancho en la corona y con el hoyuelo del maíz dentado. Mira hacia +Z."""
    vs, caras, nu, nv = [], [], 20, 12
    for j in range(nv + 1):
        v = -math.pi / 2 + math.pi * j / nv
        for i in range(nu):
            u = 2 * math.pi * i / nu
            pot = lambda x, e: math.copysign(abs(x) ** e, x)
            x, y, z = pot(math.cos(v), .55) * pot(math.cos(u), .62), pot(math.cos(v), .55) * pot(math.sin(u), .62), pot(math.sin(v), .6)
            ancho = 0.80 + 0.20 * (z + 1) / 2
            hoyo = 0.20 * math.exp(-((x / .42) ** 2 + (y / .26) ** 2)) if z > 0.4 else 0
            vs.append((x * ancho, y * ancho, (z + 1) / 2 - hoyo))
    for j in range(nv):
        for i in range(nu):
            k = (i + 1) % nu
            caras.append((j * nu + i, j * nu + k, (j + 1) * nu + k, (j + 1) * nu + i))
    m = bpy.data.meshes.new("Grano")
    m.from_pydata(vs, [], caras)
    for p in m.polygons:
        p.use_smooth = True
    m.materials.append(material_grano())
    return m


def objeto(nombre, malla, padre):
    ob = bpy.data.objects.new(nombre, malla)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = padre
    return ob


def hoja(padre, giro, largo, ancho, abre, material_):
    """Una hoja del capacho: nace en la base, abraza la mazorca y se abre hacia la punta."""
    nu, nv = 14, 44
    vs, caras, uvs = [], [], []
    ondas = azar.uniform(0, 6)
    for j in range(nv + 1):
        t = j / nv
        media = ancho * (0.55 + 0.55 * math.sin(math.pi * min(1, t * 1.25 + 0.12))) * (1 - t ** 2.6) + 0.004
        fuera = abre * t ** 2.1
        r = RADIO * 1.06 + 0.10 * math.sin(math.pi * min(t * 1.6, 1)) + fuera * 1.9
        z = -LARGO / 2 - 0.32 + largo * (t - 0.42 * abre * t ** 3)
        for i in range(nu + 1):
            u = 2 * i / nu - 1
            ang = giro + u * media / (r + 0.25) * 1.15
            rr = r - 0.10 * fuera * u * u + 0.035 * math.sin(u * 5 + ondas + t * 7) * t
            if t < 0.10:
                rr *= 0.45 + 0.55 * (t / 0.10) ** 0.5
            vs.append((rr * math.cos(ang), rr * math.sin(ang), z))
            uvs.append(((u + 1) / 2, t))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            caras.append((a, a + 1, a + nu + 2, a + nu + 1))
    m = bpy.data.meshes.new("Hoja")
    m.from_pydata(vs, [], caras)
    capa = m.uv_layers.new(name="UVMap")
    for lazo in m.loops:
        capa.data[lazo.index].uv = uvs[lazo.vertex_index]
    for p in m.polygons:
        p.use_smooth = True
    m.materials.append(material_)
    ob = objeto("Hoja", m, padre)
    grosor = ob.modifiers.new("Grosor", "SOLIDIFY")
    grosor.thickness = 0.022


def escena():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    eje = bpy.data.objects.new("Mazorca", None)
    s.collection.objects.link(eje)
    grano = malla_grano()
    for h in range(HILERAS):
        for k in range(GRANOS):
            t = (k + 0.5 + (h % 2) * 0.12) / GRANOS
            r, z = perfil(t), LARGO * (t - 0.5)
            inclina = math.atan((perfil(min(1, t + 0.01)) - perfil(max(0, t - 0.01))) / (LARGO * 0.02))
            a = 2 * math.pi * h / HILERAS + 0.16 * t + azar.gauss(0, 0.012)
            ob = objeto("Grano", grano, eje)
            ancho = 2 * math.pi * (r * 0.76 + 0.17) / HILERAS * 0.53
            alto = LARGO / GRANOS * 0.55
            hondo = 0.25 * (1 - 0.45 * max(0, (t - 0.75) / 0.25))
            gira = Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.pi / 2 - inclina, 4, "Y") @ Matrix.Rotation(azar.gauss(0, 0.05), 4, "Z")
            ob.matrix_local = Matrix.Translation((0, 0, z)) @ gira @ Matrix.Translation((0, 0, r * 0.76 + azar.gauss(0, 0.008))) @ Matrix.Diagonal(
                (alto * azar.uniform(.95, 1.05), ancho * azar.uniform(.96, 1.04), hondo * azar.uniform(.93, 1.05), 1))
    # La punta se cierra con granos cada vez más pequeños.
    for n, (radio, z, cuantos, talla) in enumerate(((0.13, -0.02, 9, .075), (0.06, 0.05, 5, .065), (0, 0.09, 1, .06))):
        for i in range(cuantos):
            a = 2 * math.pi * (i + n * 0.5) / cuantos
            ob = objeto("Grano", grano, eje)
            ob.matrix_local = Matrix.Translation((radio * math.cos(a), radio * math.sin(a), LARGO / 2 + z - 0.06)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(
                radio * 7.5, 4, "Y") @ Matrix.Diagonal((talla, talla, 0.12, 1))
    # Tusa por dentro, para que no se vea vacío entre granos.
    tusa, _, _ = material("Tusa", "#9a6a2c", Roughness=0.9)
    anillos = [[(perfil(j / 40) * 0.72 * math.cos(2 * math.pi * i / 32), perfil(j / 40) * 0.72 * math.sin(2 * math.pi * i / 32), LARGO * (j / 40 - 0.5)) for i in range(32)] for j in range(41)]
    vs = [v for a in anillos for v in a] + [(0, 0, LARGO / 2 + 0.02), (0, 0, -LARGO / 2 - 0.05)]
    caras = [(j * 32 + i, j * 32 + (i + 1) % 32, (j + 1) * 32 + (i + 1) % 32, (j + 1) * 32 + i) for j in range(40) for i in range(32)]
    caras += [(40 * 32 + i, 40 * 32 + (i + 1) % 32, 41 * 32) for i in range(32)] + [((i + 1) % 32, i, 41 * 32 + 1) for i in range(32)]
    m = bpy.data.meshes.new("Tusa")
    m.from_pydata(vs, [], caras)
    m.materials.append(tusa)
    objeto("Tusa", m, eje)
    verde = material_hoja()
    for giro, largo, ancho, abre in ((0.2, 3.5, 1.05, 0.42), (1.75, 2.8, 1.0, 0.55), (3.1, 3.9, 1.1, 0.34), (4.6, 3.0, 1.0, 0.5), (5.5, 2.2, 0.9, 0.62), (2.4, 2.0, 0.9, 0.7)):
        hoja(eje, giro, largo, ancho, abre, verde)
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.17, radius2=0.40, depth=0.9, location=(0, 0, -LARGO / 2 - 0.62))
    tallo = bpy.context.object
    tallo.data.materials.append(material("Tallo", "#8da65a", Roughness=0.7)[0])
    for p in tallo.data.polygons:
        p.use_smooth = True
    tallo.parent = eje
    eje.rotation_mode = "ZYX"

    mundo = bpy.data.worlds.new("Cielo")
    s.world = mundo
    mundo.use_nodes = True
    f = next(n for n in mundo.node_tree.nodes if n.type == "BACKGROUND")
    f.inputs[0].default_value, f.inputs[1].default_value = (0.62, 0.80, 0.70, 1), 0.38
    for nombre, lugar, fuerza, tono, lado in (("Principal", (-5, -5, 5), 620, (1, .93, .8), 3), ("Contra", (5.5, 3.5, 3), 520, (1, .95, .85), 2.5), ("Relleno", (3, -7, -2), 130, (.8, 1, .9), 5)):
        luz = bpy.data.lights.new(nombre, "AREA")
        luz.energy, luz.color, luz.size = fuerza, tono, lado
        ob = bpy.data.objects.new(nombre, luz)
        ob.location = lugar
        ob.rotation_euler = (-Vector(lugar)).to_track_quat("-Z", "Y").to_euler()
        s.collection.objects.link(ob)
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = MUESTRAS, True, 6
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
    s.render.image_settings.file_format, s.render.image_settings.color_mode = "PNG", "RGBA"
    s.view_settings.view_transform, s.view_settings.look = "AgX", "AgX - Medium High Contrast"
    s.view_settings.exposure = 0.3
    camara = bpy.data.objects.new("Cámara", bpy.data.cameras.new("Cámara"))
    camara.data.lens = 90
    camara.location = (0, -19.5, 1.2)
    camara.rotation_euler = (Vector((0, 0, -0.25)) - camara.location).to_track_quat("-Z", "Y").to_euler()
    s.collection.objects.link(camara)
    s.camera = camara
    s.render.resolution_x, s.render.resolution_y = round(ALTO * 0.56), ALTO
    return s, eje


SALIDA.mkdir(parents=True, exist_ok=True)
s, eje = escena()
for i in range(CUADROS):
    ruta = SALIDA / f"{i:03d}.png"
    if ruta.exists():
        continue
    # La mazorca gira sobre sí misma, un poco ladeada.
    eje.matrix_world = Matrix.Rotation(math.radians(9), 4, "Y") @ Matrix.Rotation(2 * math.pi * i / CUADROS, 4, "Z")
    s.render.filepath = str(ruta)
    bpy.ops.render.render(write_still=True)
    print(f"cuadro {i}", flush=True)
