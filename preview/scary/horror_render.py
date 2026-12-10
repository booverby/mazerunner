# Blender --background --python horror_render.py -- <model.glb> <outdir>
import bpy, math, sys
import numpy as np
from mathutils import Vector
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = True
sc.frame_set(70)

w = bpy.data.worlds.new('W'); w.use_nodes = True
bgn = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
sc.world = w
def bg(color, s=1.0):
    bgn.inputs['Color'].default_value = (*color, 1); bgn.inputs['Strength'].default_value = s

cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); sc.collection.objects.link(cam)
sc.camera = cam

def clear_lights():
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o, do_unlink=True)
def add_light(loc, energy, size, color=(1, 1, 1), parent=None, target=None):
    d = bpy.data.lights.new('L', 'AREA'); d.energy = energy; d.size = size; d.color = color
    o = bpy.data.objects.new('L', d); sc.collection.objects.link(o)
    if parent is not None:
        o.parent = parent; o.location = loc
        o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    else:
        o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
def neutral_lights():
    clear_lights(); bg((0.62, 0.62, 0.63))
    add_light((-2.5, 2.5, -1.0), 150, 3, parent=cam)
    add_light((3.0, 0.5, -1.0), 60, 3, parent=cam)
    add_light((0.0, 3.0, 1.0), 80, 3, parent=cam)

dg = bpy.context.evaluated_depsgraph_get()
pts = [o.evaluated_get(dg).matrix_world @ v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.evaluated_get(dg).data.vertices]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
CENTER = (lo + hi) / 2

def aim(target, az, dist, elev=0.3, lens=85):
    a = math.radians(az)
    cam.data.lens = lens
    cam.location = Vector(target) + Vector((math.sin(a) * dist, -math.cos(a) * dist, elev))
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()

def shot(name, w_, h_):
    sc.render.resolution_x, sc.render.resolution_y = w_, h_
    sc.render.filepath = f'{out}/{name}.png'
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(f'{out}/{name}.png')
    arr = np.array(img.pixels[:], dtype=np.float32).reshape(h_, w_, 4)
    bpy.data.images.remove(img)
    return arr

tiles = {}
neutral_lights()
for name, az in (('front', 0), ('three_quarter', 40), ('side', 90), ('back', 180)):
    aim(CENTER, az, 8.0); tiles[name] = shot('h_' + name, 600, 800)

def part_center(n):
    o = bpy.data.objects[n].evaluated_get(dg)
    return sum((o.matrix_world @ v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)

aim(Vector((0, -0.3, 1.5)), 15, 3.6, 0.1, 85); tiles['d_head'] = shot('h_d_head', 600, 450)
aim(Vector((0, -0.3, 1.92)), -25, 3.4, 0.1, 85); tiles['d_hat'] = shot('h_d_hat', 600, 450)
aim(part_center('HandL'), 30, 2.2, 0.1, 85); tiles['d_hand'] = shot('h_d_hand', 600, 450)
aim(Vector((0, 0.15, 0.95)), 20, 3.0, 0.0, 85); tiles['d_body'] = shot('h_d_body', 600, 450)

# hero: dark, red under-light, floor
clear_lights(); bg((0.004, 0.004, 0.006))
bpy.ops.mesh.primitive_plane_add(size=24)
f = bpy.context.active_object
m = bpy.data.materials.new('F'); m.use_nodes = True
b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
b.inputs['Base Color'].default_value = (0.03, 0.03, 0.03, 1); b.inputs['Roughness'].default_value = 0.95
f.data.materials.append(m)
add_light((0.8, -2.6, 0.12), 25, 1.2, (1, 0.08, 0.02), target=(0, 0, 1.0))
add_light((-2.5, 2.5, 2.5), 110, 1.5, (0.35, 0.5, 1.0), target=(0, 0, 1.0))
add_light((3.0, -2.0, 3.0), 10, 2, (1, 0.6, 0.5), target=(0, 0, 1.0))
aim(CENTER, 28, 7.0, 0.2, 60); tiles['hero'] = shot('h_hero', 1200, 900)

# compose (numpy rows are bottom-up in Blender images)
W, H = 2400, 1700
canvas = np.ones((H, W, 4), dtype=np.float32) * np.array([0.06, 0.06, 0.07, 1.0], dtype=np.float32)
def put(arr, x, y_top):
    h_, w_ = arr.shape[:2]
    y0 = H - y_top - h_
    canvas[y0:y0 + h_, x:x + w_] = arr
for i, n in enumerate(('front', 'three_quarter', 'side', 'back')):
    put(tiles[n], i * 600, 0)
put(tiles['hero'], 0, 800)
put(tiles['d_head'], 1200, 800); put(tiles['d_hat'], 1800, 800)
put(tiles['d_hand'], 1200, 1250); put(tiles['d_body'], 1800, 1250)
img = bpy.data.images.new('sheet', W, H, alpha=False)
img.pixels = canvas.ravel().tolist()
img.filepath_raw = f'{out}/horror_sheet.png'; img.file_format = 'PNG'; img.save()
print('sheet saved')
