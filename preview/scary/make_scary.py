# Blender --background --python make_scary.py -- <source.glb> <result.glb>
import bpy, math, random, sys
from mathutils import Vector

src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
ob = bpy.data.objects
sc = bpy.context.scene
sc.render.fps = 24
rng = random.Random(7)

for o in ob:
    o.rotation_mode = 'XYZ'

def stretch(name, child, f):
    o = ob[name]
    d = ob[child].location.normalized()
    for v in o.data.vertices:
        v.co += (f - 1) * v.co.dot(d) * d
    ob[child].location *= f

LEG, ARM = 1.55, 1.45
stretch('HipL', 'KneeL', LEG); stretch('HipR', 'KneeR', LEG)
stretch('KneeL', 'FootL', LEG); stretch('KneeR', 'FootR', LEG)
stretch('ShoulderL', 'ElbowL', ARM); stretch('ShoulderR', 'ElbowR', ARM)
stretch('ElbowL', 'HandL', ARM); stretch('ElbowR', 'HandR', ARM)

# Eyes: narrow hot-red slits
iris = bpy.data.materials['Iris']
b = next(n for n in iris.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
b.inputs['Base Color'].default_value = (0.2, 0.0, 0.0, 1)
b.inputs['Emission Color'].default_value = (1, 0.03, 0.0, 1)
b.inputs['Emission Strength'].default_value = 1.6
for n in ('IrisL', 'IrisR'):
    ob[n].scale = (0.8, 1.0, 1.6)

# Skin: dirty and sickly; hat and limbs near-black
w = next(n for n in bpy.data.materials['White'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
w.inputs['Base Color'].default_value = (0.42, 0.38, 0.30, 1)
w.inputs['Roughness'].default_value = 0.8
d = next(n for n in bpy.data.materials['Dark'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
d.inputs['Base Color'].default_value = (0.01, 0.01, 0.012, 1)

# Mouth: open wider than the original (the animation still blends 0 to 1)
keys = ob['Mouth'].data.shape_keys.key_blocks
basis, horror = keys['Basis'], keys['Horror']
for i, v in enumerate(horror.data):
    v.co = basis.data[i].co + 1.3 * (v.co - basis.data[i].co)

root = ob['Speedster']
legs = ('HipL', 'KneeL', 'FootL', 'HipR', 'KneeR', 'FootR')
arms = ('ShoulderL', 'ElbowL', 'HandL', 'ShoulderR', 'ElbowR', 'HandR')

def pose(values):
    for n, (x, y, z) in values.items():
        ob[n].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))

# Base stance: hunched crouch, arms reaching forward, bent talon legs
BASE = {
    'HipL': (-12, 0, 0), 'KneeL': (24, 0, 0), 'FootL': (-12, 0, 0),
    'HipR': (-4, 0, 0), 'KneeR': (16, 0, 0), 'FootR': (-12, 0, 0),
    'ShoulderL': (-12, 0, -8), 'ElbowL': (22, 0, 0), 'HandL': (10, 0, 0),
    'ShoulderR': (-8, 0, 8), 'ElbowR': (18, 0, 0), 'HandR': (10, 0, 0),
}
HUNCH = 7
pose(BASE)
root.rotation_euler = (math.radians(HUNCH), 0, 0)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
lowest = min((o.matrix_world @ Vector(c)).z for n in ('FootL', 'FootR') for c in ob[n].bound_box)
root.location = (0, 0, -lowest)
base_loc = root.location.copy()
print('crouch lift', round(-lowest, 3))

END = 120

def settle():
    root.location = (0, 0, 0)
    bpy.context.view_layer.update()
    low = min((ob[n].matrix_world @ v.co).z for n in ('FootL', 'FootR') for v in ob[n].data.vertices)
    root.location = (0, 0, -low)

def frame_pose(frame, amount, step_phase, loop_base=False):
    pose(BASE)
    if not loop_base:
        shift = 9
        for n in legs:
            left = n.endswith('L')
            fwd = shift if (left == (step_phase == 0)) else -shift
            x = BASE[n][0]
            if n.startswith('Hip'):
                x += -fwd
            elif n.startswith('Knee'):
                x += fwd * 0.8
            ob[n].rotation_euler = (math.radians(x), 0, 0)
        for n in arms:
            amp = 10 if n.startswith('Hand') else 7
            ob[n].rotation_euler = tuple(math.radians(BASE[n][i] + rng.uniform(-amp, amp)) for i in range(3))
        root.rotation_euler = (math.radians(HUNCH + rng.uniform(-amount, amount * 1.5)),
                               math.radians(rng.uniform(-amount, amount) * 0.6),
                               math.radians(rng.uniform(-amount, amount)))
    else:
        root.rotation_euler = (math.radians(HUNCH), 0, 0)
    settle()
    for n in BASE:
        ob[n].keyframe_insert('rotation_euler', frame=frame)
    root.keyframe_insert('rotation_euler', frame=frame)
    root.keyframe_insert('location', frame=frame)

frames = [1]
f = 1
while f < END - 6:
    f += rng.choice((3, 4, 5, 6, 8))
    frames.append(f)
frames.append(END)
for i, f in enumerate(frames):
    ends = i == 0 or i == len(frames) - 1
    frame_pose(f, 7 if 36 <= f <= 108 else 3, (i // 2) % 2, loop_base=ends)
base_loc = root.location.copy()

def fcurves(action):
    if hasattr(action, 'fcurves'):
        return list(action.fcurves)
    return [fc for l in action.layers for s in l.strips for cb in s.channelbags for fc in cb.fcurves]

for o in ob:
    if o.animation_data and o.animation_data.action:
        for fc in fcurves(o.animation_data.action):
            for kp in fc.keyframe_points:
                kp.interpolation = 'CONSTANT'
        o.animation_data.action.name = o.name + 'Twitch'
sc.frame_start, sc.frame_end = 1, END

kw = dict(filepath=dst, export_format='GLB', export_yup=True, export_animations=True, export_morph=True,
          export_vertex_color='ACTIVE', export_all_vertex_colors=False)
try:
    bpy.ops.export_scene.gltf(export_animation_mode='ACTIVE_ACTIONS', **kw)
except TypeError:
    bpy.ops.export_scene.gltf(**kw)
print('exported', dst)
