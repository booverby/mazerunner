# Blender --background --python render_compare.py -- <before.glb> <after.glb> <outdir>
import bpy, math, sys
from mathutils import Vector
before, after, out = sys.argv[sys.argv.index('--') + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 40; sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = 700

def lights(items):
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o, do_unlink=True)
    for loc, energy, color, size, target in items:
        d = bpy.data.lights.new('L', 'AREA'); d.energy = energy; d.color = color; d.size = size
        o = bpy.data.objects.new('L', d); sc.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

def world(color):
    w = bpy.data.worlds.new('W'); w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (*color, 1); sc.world = w

cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); sc.collection.objects.link(cam)
cam.data.lens = 50; cam.location = (1.9, -4.6, 1.0)
cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = cam

def floor():
    bpy.ops.mesh.primitive_plane_add(size=20)
    f = bpy.context.active_object; f.name = 'Floor'
    m = bpy.data.materials.new('F'); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.03, 0.03, 0.03, 1); b.inputs['Roughness'].default_value = 0.95
    f.data.materials.append(m)

def clear_model():
    for o in [o for o in bpy.data.objects if o.type in ('MESH', 'EMPTY')]:
        bpy.data.objects.remove(o, do_unlink=True)

def shot(path, frame):
    sc.frame_set(frame); sc.render.filepath = path; bpy.ops.render.render(write_still=True)

bpy.ops.import_scene.gltf(filepath=before)
world((0.55, 0.57, 0.6))
lights([((2.5, -3.5, 3.5), 400, (1, 1, 1), 3, (0, 0, .9)), ((-3, -2, 2), 150, (1, 1, 1), 3, (0, 0, .9))])
shot(out + '/before.png', 70)

clear_model()
bpy.ops.import_scene.gltf(filepath=after)
print('after objects', len(bpy.data.objects), 'actions', [a.name for a in bpy.data.actions][:6])
world((0.004, 0.004, 0.006)); floor()
lights([((0.6, -2.2, 0.12), 60, (1, 0.08, 0.02), 1.2, (0, 0, 1.0)), ((-2.5, 2.5, 2.5), 120, (0.35, 0.5, 1.0), 1.5, (0, 0, .9)),
        ((3.0, -2.0, 3.0), 8, (1, 0.6, 0.5), 2, (0, 0, .9))])
shot(out + '/after.png', 70)
cam.location = (4.6, -0.6, 0.9)
cam.rotation_euler = (Vector((0, 0, 0.85)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
shot(out + '/after_side.png', 70)
cam.location = (1.9, -4.6, 1.0)
cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
for i, f in enumerate((8, 44, 62, 97)):
    shot(out + f'/after_f{i}.png', f)
