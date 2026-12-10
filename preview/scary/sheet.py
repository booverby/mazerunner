# Blender --background --python sheet.py -- <model.glb> <outdir>
import bpy, math, sys
from mathutils import Vector
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = True
sc.render.resolution_x = 600; sc.render.resolution_y = 800
sc.frame_set(70)

w = bpy.data.worlds.new('W'); w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs['Color'].default_value = (0.62, 0.62, 0.63, 1); bg.inputs['Strength'].default_value = 1.0
sc.world = w
sc.render.film_transparent = False

dg = bpy.context.evaluated_depsgraph_get()
pts = [o.evaluated_get(dg).matrix_world @ v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.evaluated_get(dg).data.vertices]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
TARGET = (lo + hi) / 2
print('bbox', lo, hi)
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); sc.collection.objects.link(cam)
cam.data.lens = 85
sc.camera = cam

def add_light(loc, energy, size):
    d = bpy.data.lights.new('L', 'AREA'); d.energy = energy; d.size = size
    o = bpy.data.objects.new('L', d); sc.collection.objects.link(o)
    o.parent = cam; o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
# camera space: -Z is forward
add_light((-2.5, 2.5, -1.0), 150, 3)   # key, upper left
add_light((3.0, 0.5, -1.0), 60, 3)     # soft fill
add_light((0.0, 3.0, 1.0), 80, 3)     # top rim

for name, az in (('front', 0), ('three_quarter', 40), ('side', 90), ('back', 180)):
    a = math.radians(az)
    cam.location = TARGET + Vector((math.sin(a) * 8.0, -math.cos(a) * 8.0, 0.3))
    cam.rotation_euler = (TARGET - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{out}/sheet_{name}.png'
    bpy.ops.render.render(write_still=True)
