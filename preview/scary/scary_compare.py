# Blender --background --python scary_compare.py -- <source.glb> <outdir>
import bpy, math, sys
from mathutils import Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 48
sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = 900
sc.frame_set(70)  # mouth fully open in the shipped animation

def clear_lights():
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o, do_unlink=True)

def light(kind, loc, energy, color, size=1.0, target=Vector((0, 0, 0.9))):
    d = bpy.data.lights.new(kind, kind)
    d.energy = energy
    d.color = color
    if kind == 'AREA':
        d.size = size
    o = bpy.data.objects.new(kind, d)
    sc.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

def world(color, strength):
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (*color, 1)
    bg.inputs['Strength'].default_value = strength
    sc.world = w

cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
sc.collection.objects.link(cam)
cam.data.lens = 50
cam.location = (1.7, -4.2, 1.0)
cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.camera = cam

# BEFORE: the model as it ships, neutral light
world((0.55, 0.57, 0.6), 1.0)
light('AREA', (2.5, -3.5, 3.5), 400, (1, 1, 1), 3)
light('AREA', (-3, -2, 2), 150, (1, 1, 1), 3)
sc.render.filepath = out + '/before.png'
bpy.ops.render.render(write_still=True)

# AFTER: scary version
clear_lights()
world((0.004, 0.004, 0.006), 1.0)
ob = bpy.data.objects
def rot(name, x=0, y=0, z=0):
    if name in ob:
        ob[name].rotation_mode = 'XYZ'
        ob[name].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))

# Eyes: hot red, much brighter
iris = bpy.data.materials['Iris']
b = next(n for n in iris.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
b.inputs['Base Color'].default_value = (1, 0.02, 0.0, 1)
b.inputs['Emission Color'].default_value = (1, 0.03, 0.0, 1)
b.inputs['Emission Strength'].default_value = 3
for n in ('IrisL', 'IrisR'):
    if n in ob:
        ob[n].scale = (0.8, 1.0, 1.6)  # slit-like eyes

# Skin: dirty, sickly bone colour instead of clean white
white = bpy.data.materials['White']
w = next(n for n in white.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
w.inputs['Base Color'].default_value = (0.42, 0.38, 0.30, 1)
w.inputs['Roughness'].default_value = 0.8
dark = bpy.data.materials['Dark']
d = next(n for n in dark.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
d.inputs['Base Color'].default_value = (0.01, 0.01, 0.012, 1)

# Mouth: stretched past the normal open size
mouth = ob['Mouth']
mouth.data.shape_keys.animation_data_clear()
mouth.data.shape_keys.key_blocks['Horror'].slider_max = 3
mouth.data.shape_keys.key_blocks['Horror'].value = 1.0

# Pose: slight hunch and deeper knee bend only
rot('KneeL', 25); rot('KneeR', 25)
rot('ElbowL', -15); rot('ElbowR', -15)

# Lighting: red from below, cold rim from behind, almost no fill
light('AREA', (0.6, -2.2, -0.9), 60, (1, 0.08, 0.02), 1.5, Vector((0, 0, 1.0)))
light('AREA', (-2.5, 2.5, 2.5), 250, (0.35, 0.5, 1.0), 1.5)
light('AREA', (3.0, -2.0, 3.0), 8, (1, 0.6, 0.5), 2)
sc.render.filepath = out + '/after.png'
bpy.ops.render.render(write_still=True)
