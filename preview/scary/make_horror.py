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

# Bony shafts: thin the middle of each limb segment
for _n, _c in (('HipL','KneeL'),('HipR','KneeR'),('KneeL','FootL'),('KneeR','FootR'),('ShoulderL','ElbowL'),('ShoulderR','ElbowR'),('ElbowL','HandL'),('ElbowR','HandR')):
    _o = ob[_n]; _d = ob[_c].location.normalized(); _L = ob[_c].location.length
    for v in _o.data.vertices:
        t = v.co.dot(_d) / _L
        w = max(0.0, min(1.0, (t - 0.14) / 0.14)) * max(0.0, min(1.0, (0.88 - t) / 0.14))
        perp = v.co - _d * v.co.dot(_d)
        v.co -= perp * (0.42 * w)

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

# ================= HORROR DETAIL PASS =================
import bmesh
from mathutils import Matrix, noise

def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def fbm(p, octaves=4):
    s, amp, fr = 0.0, 0.5, 1.0
    for _ in range(octaves):
        s += amp * noise.noise(p * fr)
        amp *= 0.5
        fr *= 2.0
    return s

def mix(a, b, t):
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))

def new_mat(name, color, rough=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = rough
    m.use_backface_culling = False
    return m

def color_values(mesh):
    attr = mesh.color_attributes.get('Color') or mesh.color_attributes[0]
    vals = {}
    if attr.domain == 'POINT':
        for i, d in enumerate(attr.data):
            vals[i] = tuple(d.color)
    else:
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vals[mesh.loops[li].vertex_index] = tuple(attr.data[li].color)
    return vals

def write_colors(mesh, per_vertex):
    for a in list(mesh.color_attributes):
        mesh.color_attributes.remove(a)
    attr = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i in range(len(mesh.vertices)):
        attr.data[i].color = per_vertex.get(i, (0.5, 0.5, 0.5, 1))
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = 0

# Claws: longer, sharper reach
for n in ('HandL', 'HandR', 'FootL', 'FootR'):
    for v in ob[n].data.vertices:
        v.co *= 1 + 0.45 * smooth(0.10, 0.24, v.co.length)

# Spikes on knees and elbows
def add_spike(objname, base, direction, length, radius):
    o = ob[objname]
    old = color_values(o.data)
    count = len(o.data.vertices)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    dv = Vector(direction).normalized()
    m = Matrix.Translation(Vector(base) + dv * length / 2) @ dv.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=radius, radius2=0.0, depth=length, matrix=m)
    bm.to_mesh(o.data)
    bm.free()
    for p in o.data.polygons:
        p.use_smooth = True
    vals = dict(old)
    for i in range(count, len(o.data.vertices)):
        vals[i] = (0.35, 0.35, 0.35, 1)
    write_colors(o.data, vals)

for side in ('L', 'R'):
    sx = 1 if side == 'L' else -1
    add_spike('Knee' + side, (0, 0.03, 0), (sx * 0.25, 1.0, 0.15), 0.24, 0.05)
    add_spike('Knee' + side, (0, 0.0, 0.1), (sx * 0.5, 0.8, 0.5), 0.14, 0.03)
    add_spike('Elbow' + side, (0, 0.03, 0), (sx * 0.3, 0.8, 0.6), 0.2, 0.045)
    add_spike('Shoulder' + side, (0, 0.0, 0.05), (sx * 0.4, 0.3, 1.0), 0.16, 0.04)

_sp = {'HipL':'KneeL','HipR':'KneeR','KneeL':'FootL','KneeR':'FootR','ShoulderL':'ElbowL','ShoulderR':'ElbowR','ElbowL':'HandL','ElbowR':'HandR'}
for _n, _c in _sp.items():
    _d = ob[_c].location.normalized(); _L = ob[_c].location.length
    _side = Vector((1 if _n.endswith('L') else -1, 0, 0))
    _p = (_d.cross(Vector((0, 0, 1))).normalized())
    if _p.length < 0.1: _p = _side
    for _t, _k in ((0.3, 1), (0.5, -1), (0.7, 1)):
        add_spike(_n, _d * _L * _t, (_p * _k * 0.9 + _d * -0.35), 0.17, 0.03)
    for _t in (0.4, 0.62):
        add_spike(_n, _d * _L * _t, (_p * -0.4 + Vector((0, 0.6, 0.5)) + _d * -0.2), 0.12, 0.024)

# Skin: grime, dried blood, cracks and tear streaks painted into vertex colours
for n in ('Body', 'Head'):
    mesh = ob[n].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=2, use_grid_fill=True)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    ao = color_values(mesh)
    out = {}
    for v in mesh.vertices:
        p = v.co
        warp = Vector((fbm(p * 1.7 + Vector((5, 2, 9))), fbm(p * 1.7 + Vector((1, 8, 3))), fbm(p * 1.7 + Vector((7, 4, 6)))))
        q = p * 3.2 + warp * 1.6
        patch = smooth(-0.05, 0.3, fbm(p * 2.0 + Vector((3, 1, 7))))
        col = mix((0.03, 0.027, 0.025), (0.42, 0.37, 0.3), patch * 0.8)
        mott = 0.7 + 0.6 * (0.5 + fbm(p * 16))
        col = tuple(c * mott for c in col)
        vein = smooth(0.05, 0.0, abs(fbm(q)))
        col = tuple(c * (1 - 0.85 * vein) for c in col)
        b1 = smooth(0.1, 0.24, fbm(p * 3.2 + Vector((11, 5, 2))))
        b2 = smooth(0.16, 0.26, fbm(p * 9 + Vector((2, 2, 2))))
        wet = 0.5 + 0.5 * fbm(p * 7)
        col = mix(col, mix((0.4, 0.008, 0.01), (0.1, 0.0, 0.004), wet), max(b1 * 0.92, b2 * 0.6))
        if n == 'Body':
            col = tuple(c * (1 - 0.5 * smooth(1.0, 0.5, p.z)) for c in col)
        if n == 'Body' and p.y < 0.35:
            seam = smooth(0.012, 0.0, abs(p.x))
            tick = smooth(0.3, 0.1, abs(((p.z * 14) % 1.0) - 0.5) * 2) if abs(p.x) < 0.07 else 0
            col = tuple(c * (1 - 0.92 * max(seam, tick * 0.9)) for c in col)
        if n == 'Head':
            for ex in (0.12, -0.12):
                w = 0.026 + 0.015 * noise.noise(Vector((p.z * 9, ex * 10, 4)))
                streak = smooth(w, 0.0, abs(p.x - ex)) * smooth(1.12, 1.4, p.z) * smooth(-0.3, -0.45, p.y) * (1 if p.z < 1.46 else 0)
                col = mix(col, (0.3, 0.006, 0.006), streak)
        a = ao.get(v.index, (1, 1, 1, 1))
        out[v.index] = (col[0] * a[0], col[1] * a[1], col[2] * a[2], 1)
    write_colors(mesh, out)

for n in ('HatCrown', 'HatBrim'):
    mesh = ob[n].data
    base = color_values(mesh)
    out = {}
    for v in mesh.vertices:
        p = v.co
        dirt = 0.35 + 0.65 * smooth(-0.3, 0.3, fbm(p * 6 + Vector((4, 4, 4))))
        wear = 1 - 0.6 * smooth(0.05, 0.0, abs(fbm(p * 5 + Vector((8, 1, 1)))))
        a = base.get(v.index, (1, 1, 1, 1))
        k = dirt * wear
        out[v.index] = (a[0] * k, a[1] * k, a[2] * k, 1)
    write_colors(mesh, out)

w2 = next(nd for nd in bpy.data.materials['White'].node_tree.nodes if nd.type == 'BSDF_PRINCIPLED')
w2.inputs['Base Color'].default_value = (1.0, 0.96, 0.88, 1)
w2.inputs['Roughness'].default_value = 0.85
d2 = next(nd for nd in bpy.data.materials['Dark'].node_tree.nodes if nd.type == 'BSDF_PRINCIPLED')
d2.inputs['Roughness'].default_value = 0.4
bpy.data.materials['Teeth'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.72, 0.64, 0.44, 1)
ir = next(nd for nd in bpy.data.materials['Iris'].node_tree.nodes if nd.type == 'BSDF_PRINCIPLED')
ir.inputs['Emission Color'].default_value = (1.0, 0.45, 0.38, 1)
ir.inputs['Emission Strength'].default_value = 4.0

# Scarf, torn tails and hat band
cloth = new_mat('Cloth', (0.2, 0.006, 0.01), 0.95)

def make_object(name, verts, faces, mat, loc, colors=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    if colors is None:
        colors = {i: (0.5 + 0.5 * noise.noise(Vector(v) * 5 + Vector((9, 9, 9))), 0.5, 0.5, 1) for i, v in enumerate(verts)}
        colors = {i: (c[0] * 0.8 + 0.2,) * 3 + (1,) for i, c in colors.items()}
    write_colors(me, colors)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.parent = ob['Speedster']
    o.rotation_mode = 'XYZ'
    return o

# scarf ring
M, N = 32, 12
R, r = 0.36, 0.085
tv, tf = [], []
for i in range(M):
    a = 2 * math.pi * i / M
    for j in range(N):
        bb = 2 * math.pi * j / N
        lump = 1 + 0.35 * noise.noise(Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, bb * 0.7)))
        rr = R + r * lump * math.cos(bb)
        tv.append((rr * math.cos(a), rr * math.sin(a) * 1.05, r * lump * math.sin(bb) * 0.9 + 0.03 * math.sin(3 * a) + 0.02 * noise.noise(Vector((a * 3, bb, 4.0)))))
for i in range(M):
    for j in range(N):
        a0, a1 = i * N, ((i + 1) % M) * N
        tf.append((a0 + j, a0 + (j + 1) % N, a1 + (j + 1) % N, a1 + j))
ring = make_object('ScarfRing', tv, tf, cloth, (0, -0.03, 1.07))
ring.rotation_euler = (math.radians(24), 0, 0)

def tail(name, attach, length, width, seed, tilt, yaw=0):
    rows, cols = 22, 6
    verts, faces = [], []
    for rr_ in range(rows + 1):
        t = rr_ / rows
        wd = width * (1 - 0.8 * t)
        for c in range(cols + 1):
            u = c / cols - 0.5
            ragged = 1 + 0.55 * noise.noise(Vector((rr_ * 0.9, c * 2.7, seed)))
            verts.append((u * wd * ragged, 0.05 * math.sin(t * 5 + seed) + 0.03 * u, -length * t + 0.02 * noise.noise(Vector((c, rr_, seed)))))
    for rr_ in range(rows):
        for c in range(cols):
            a = rr_ * (cols + 1) + c
            hole = noise.noise(Vector((c * 1.9 + seed, rr_ * 1.3, seed * 2))) > 0.42 and 4 < rr_ < rows - 3
            tear = rr_ > rows - 4 and noise.noise(Vector((c * 3.1, rr_ * 0.5, seed))) > 0.22
            if not hole and not tear:
                faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    o = make_object(name, verts, faces, cloth, attach)
    o.rotation_euler = (math.radians(tilt), math.radians(yaw), 0)
    return o

scarf_tails = [
    tail('ScarfTailA', (0.4, 0.12, 1.08), 0.95, 0.24, 1.0, 22, -32),
    tail('ScarfTailB', (-0.4, 0.16, 1.07), 0.7, 0.2, 2.0, 28, 34),
    tail('ScarfTailC', (0.0, 0.58, 1.0), 1.1, 0.22, 3.0, 40, 6),
    tail('ScarfTailD', (0.22, -0.22, 1.0), 0.55, 0.16, 4.0, 18, -12),
    tail('ScarfTailE', (-0.25, 0.4, 1.02), 0.85, 0.2, 5.0, 34, 18),
]

# hat band
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.262, radius2=0.262, depth=0.09,
                      matrix=Matrix.Translation((0, -0.295, 1.775)))
bv = [tuple(v.co) for v in bm.verts]
bf = [tuple(v.index for v in f.verts) for f in bm.faces]
bm.free()
make_object('HatBand', bv, bf, new_mat('HatBand', (0.32, 0.01, 0.015), 0.85), (0, 0, 0))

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

for t_i, tl in enumerate(scarf_tails):
    for f_i in range(0, END + 1, 12):
        ph = 2 * math.pi * f_i / END
        base = tl.rotation_euler.copy() if f_i == 0 else base
        tl.rotation_euler = (base[0] + math.radians(9) * math.sin(ph * 2 + t_i), base[1], base[2] + math.radians(11) * math.sin(ph * 2 + t_i * 1.7))
        tl.keyframe_insert('rotation_euler', frame=max(f_i, 1))

for o in ob:
    if o.animation_data and o.animation_data.action and not o.name.startswith('Scarf'):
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
