# Haunted garden (0-5.4 s): darkness and a flickering flashlight, a swoop over the maze, a steaming footprint.
# Blender -b --factory-startup --python build_garden.py -- [--test out_folder]
import bpy, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
T = sec
rng = random.Random(7)

sc = reset()
import_level('garden')

def constant_keys(idblock):
    act = idblock.animation_data.action
    curves = act.fcurves if hasattr(act, 'fcurves') else [c for layer in act.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'CONSTANT'


# --- Surfaces ---------------------------------------------------------------
def hedge():
    m, n, l, b = new_material('FilmHedge')
    tc = put(n, 'ShaderNodeTexCoord', -1300, 0)
    leaf = put(n, 'ShaderNodeTexVoronoi', -1000, 150, **{'Scale': 26.0, 'Randomness': 1.0})
    big = put(n, 'ShaderNodeTexNoise', -1000, -200, **{'Scale': 0.8, 'Detail': 6.0})
    for t in (leaf, big):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    ramp = put(n, 'ShaderNodeValToRGB', -700, 200)
    ramp.color_ramp.elements[0].color = (0.015, 0.05, 0.015, 1)
    ramp.color_ramp.elements[1].color = (0.11, 0.26, 0.07, 1)
    l.new(leaf.outputs['Distance'], ramp.inputs['Fac'])
    tint = put(n, 'ShaderNodeMix', -450, 150, data_type='RGBA', blend_type='MULTIPLY')
    tint.inputs['Factor'].default_value = 0.6
    l.new(ramp.outputs['Color'], tint.inputs[6])
    shade = put(n, 'ShaderNodeValToRGB', -700, -200)
    shade.color_ramp.elements[0].color = (0.45, 0.5, 0.45, 1)
    shade.color_ramp.elements[1].color = (1.0, 1.0, 0.9, 1)
    l.new(big.outputs['Fac'], shade.inputs['Fac'])
    l.new(shade.outputs['Color'], tint.inputs[7])
    l.new(tint.outputs[2], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.55
    inp(b, 'Subsurface Weight', 'Subsurface').default_value = 0.2
    if 'Subsurface Radius' in b.inputs:
        b.inputs['Subsurface Radius'].default_value = (0.2, 0.6, 0.1)
    bump = put(n, 'ShaderNodeBump', -300, -300, **{'Strength': 0.6, 'Distance': 0.04})
    l.new(leaf.outputs['Distance'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def ground():
    m, n, l, b = new_material('FilmMud')
    tc = put(n, 'ShaderNodeTexCoord', -1200, 0)
    nz = put(n, 'ShaderNodeTexNoise', -900, 100, **{'Scale': 0.6, 'Detail': 10.0, 'Roughness': 0.65})
    wet = put(n, 'ShaderNodeTexNoise', -900, -250, **{'Scale': 0.25, 'Detail': 3.0})
    for t in (nz, wet):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    ramp = put(n, 'ShaderNodeValToRGB', -600, 150)
    ramp.color_ramp.elements[0].color = (0.035, 0.03, 0.02, 1)
    ramp.color_ramp.elements[1].color = (0.13, 0.11, 0.075, 1)
    l.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    l.new(ramp.outputs['Color'], b.inputs['Base Color'])
    puddle = put(n, 'ShaderNodeMapRange', -600, -250, **{'From Min': 0.5, 'From Max': 0.56, 'To Min': 0.75, 'To Max': 0.05})
    l.new(wet.outputs['Fac'], puddle.inputs['Value'])
    l.new(puddle.outputs['Result'], b.inputs['Roughness'])
    bump = put(n, 'ShaderNodeBump', -300, -300, **{'Strength': 0.5})
    l.new(nz.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


assign([o for o in bpy.data.objects if o.name.startswith('walls')], hedge())
for m in mats_named('Material_2'):
    mix = next((x for x in m.node_tree.nodes if x.type == 'MIX'), None)
    if mix:
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[7].default_value = (0.05, 0.14, 0.035, 1)
for name in ('GuideBeam', 'GuideLight', 'GuideOrb', 'GuidePost'):
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name])
# --- Real leaves: thousands of small leaf cards grown on the hedge faces ------
def leaf_mesh():
    import bmesh
    me = bpy.data.meshes.new('LeafCard')
    bm = bmesh.new()
    L, W, N = 0.09, 0.042, 7
    stem = bm.verts.new((0, 0, 0))
    left, right = [], []
    for i in range(1, N):
        u = i / N
        w = W * math.sin(math.pi * u) ** 0.8
        z = 0.025 * u * u  # the leaf curls outward
        left.append(bm.verts.new((-w / 2, L * u, z)))
        right.append(bm.verts.new((w / 2, L * u, z)))
    tip = bm.verts.new((0, L, 0.025))
    mid = [bm.verts.new((0, L * i / N, 0.025 * (i / N) ** 2 - 0.004)) for i in range(1, N)]
    for i in range(N - 1):
        a = stem if i == 0 else mid[i - 1]
        la = stem if i == 0 else left[i - 1]
        ra = stem if i == 0 else right[i - 1]
        for f in ((a, la, left[i], mid[i]), (a, mid[i], right[i], ra)):
            vs = [v for j, v in enumerate(f) if v not in f[:j]]
            bm.faces.new(vs)
    bm.faces.new((mid[-1], left[-1], tip))
    bm.faces.new((mid[-1], tip, right[-1]))
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    o = bpy.data.objects.new('LeafCard', me)
    sc.collection.objects.link(o)
    o.hide_render = True
    o.hide_viewport = True
    m, n, l, b = new_material('FilmLeaf')
    info = put(n, 'ShaderNodeObjectInfo', -700, 0)
    ramp = put(n, 'ShaderNodeValToRGB', -450, 0)
    ramp.color_ramp.elements[0].color = (0.02, 0.07, 0.02, 1)
    ramp.color_ramp.elements[1].color = (0.07, 0.17, 0.035, 1)
    e = ramp.color_ramp.elements.new(0.9)
    e.color = (0.14, 0.16, 0.04, 1)  # a few yellowing leaves
    l.new(info.outputs['Random'], ramp.inputs['Fac'])
    l.new(ramp.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.42
    inp(b, 'Subsurface Weight', 'Subsurface').default_value = 0.35
    if 'Subsurface Radius' in b.inputs:
        b.inputs['Subsurface Radius'].default_value = (0.15, 0.5, 0.08)
    me.materials.append(m)
    return o


def rand_range(node, lo, hi):
    kind = {'FLOAT': 'VALUE', 'FLOAT_VECTOR': 'VECTOR'}[node.data_type]
    socks = [x for x in node.inputs if x.type == kind and x.name in ('Min', 'Max')]
    socks[0].default_value, socks[1].default_value = lo, hi
    return next(x for x in node.outputs if x.type == kind)


def grow_leaves(target, leaf, focus, near=7.0, dense=1400.0, sparse=110.0):
    ng = bpy.data.node_groups.new('HedgeLeaves', 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N, Lk = ng.nodes, ng.links
    gi, go = N.new('NodeGroupInput'), N.new('NodeGroupOutput')
    pos = N.new('GeometryNodeInputPosition')
    dist = N.new('ShaderNodeVectorMath'); dist.operation = 'DISTANCE'
    dist.inputs[1].default_value = focus
    Lk.new(pos.outputs[0], dist.inputs[0])
    fall = N.new('ShaderNodeMapRange'); fall.clamp = True
    fall.inputs['From Min'].default_value = 0.0
    fall.inputs['From Max'].default_value = near
    fall.inputs['To Min'].default_value = dense
    fall.inputs['To Max'].default_value = sparse
    Lk.new(dist.outputs['Value'], fall.inputs['Value'])
    scat = N.new('GeometryNodeDistributePointsOnFaces'); scat.distribute_method = 'RANDOM'
    Lk.new(gi.outputs[0], scat.inputs['Mesh'])
    Lk.new(fall.outputs['Result'], scat.inputs['Density'])
    scat.inputs['Seed'].default_value = 3
    # push each leaf a little out of the wall, by a random amount, so the hedge gets depth
    push = N.new('FunctionNodeRandomValue'); push.data_type = 'FLOAT'
    push_out = rand_range(push, -0.02, 0.14)
    off = N.new('ShaderNodeVectorMath'); off.operation = 'SCALE'
    Lk.new(scat.outputs['Normal'], off.inputs[0])
    Lk.new(push_out, off.inputs['Scale'])
    setp = N.new('GeometryNodeSetPosition')
    Lk.new(scat.outputs['Points'], setp.inputs['Geometry'])
    Lk.new(off.outputs[0], setp.inputs['Offset'])
    # random tilt and spin around the face direction, plus a slow wind sway
    tilt = N.new('FunctionNodeRandomValue'); tilt.data_type = 'FLOAT_VECTOR'
    tilt_out = rand_range(tilt, (-1.1, -0.6, -3.1416), (0.3, 0.6, 3.1416))
    time = N.new('GeometryNodeInputSceneTime')
    nz = N.new('ShaderNodeTexNoise'); nz.noise_dimensions = '4D'
    nz.inputs['Scale'].default_value = 1.3
    Lk.new(pos.outputs[0], nz.inputs['Vector'])
    Lk.new(time.outputs['Seconds'], nz.inputs['W'])
    sway = N.new('ShaderNodeVectorMath'); sway.operation = 'MULTIPLY_ADD'
    Lk.new(nz.outputs['Color'], sway.inputs[0])
    sway.inputs[1].default_value = (0.35, 0.35, 0.2)
    sway.inputs[2].default_value = (-0.175, -0.175, -0.1)
    both = N.new('ShaderNodeVectorMath'); both.operation = 'ADD'
    Lk.new(tilt_out, both.inputs[0])
    Lk.new(sway.outputs[0], both.inputs[1])
    e2r = N.new('FunctionNodeEulerToRotation')
    Lk.new(both.outputs[0], e2r.inputs[0])
    rot = N.new('FunctionNodeRotateRotation'); rot.rotation_space = 'LOCAL'
    Lk.new(scat.outputs['Rotation'], rot.inputs['Rotation'])
    Lk.new(e2r.outputs[0], rot.inputs['Rotate By'])
    size = N.new('FunctionNodeRandomValue'); size.data_type = 'FLOAT'
    size_out = rand_range(size, 0.6, 1.35)
    oi = N.new('GeometryNodeObjectInfo')
    oi.inputs['Object'].default_value = leaf
    inst = N.new('GeometryNodeInstanceOnPoints')
    Lk.new(setp.outputs[0], inst.inputs['Points'])
    Lk.new(oi.outputs['Geometry'], inst.inputs['Instance'])
    Lk.new(rot.outputs[0], inst.inputs['Rotation'])
    Lk.new(size_out, inst.inputs['Scale'])
    join = N.new('GeometryNodeJoinGeometry')
    Lk.new(gi.outputs[0], join.inputs[0])
    Lk.new(inst.outputs[0], join.inputs[0])
    Lk.new(join.outputs[0], go.inputs[0])
    mod = target.modifiers.new('Leaves', 'NODES')
    mod.node_group = ng


for w in [o for o in bpy.data.objects if o.name.startswith('walls')]:
    grow_leaves(w, leaf_mesh() if 'LeafCard' not in bpy.data.objects else bpy.data.objects['LeafCard'],
                (cell(5), -4.0, 1.5))
assign(objects_with('Material_0'), ground())
for m in mats_named('LampGlow'):
    glow(m, (1.0, 0.62, 0.25), 18.0)


def centre(o):
    return o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8)


for i, o in enumerate(o for m in mats_named('LampGlow') for o in objects_with(m.name)):
    light(f'Lamp{i}', 'POINT', centre(o), 220, (1.0, 0.6, 0.28), shadow_soft_size=0.1)

# --- Night sky, moon and mist ----------------------------------------------
world((0.004, 0.008, 0.02), 1.0)
# Ground mist: a low box of fog over the maze. A sky-wide fog swallows the moonlight.
bpy.ops.mesh.primitive_cube_add(size=1, location=(26, -22, 2.1))
mist = bpy.context.object
mist.name = 'GroundMist'
mist.scale = (70, 60, 4.2)
mist_mat = bpy.data.materials.new('FilmMist')
mist_mat.use_nodes = True
mn = mist_mat.node_tree.nodes
mn.remove(next(x for x in mn if x.type == 'BSDF_PRINCIPLED'))
mv = put(mn, 'ShaderNodeVolumePrincipled', 0, 0)
mv.inputs['Color'].default_value = (0.6, 0.7, 0.9, 1)
mv.inputs['Density'].default_value = 0.035
mv.inputs['Anisotropy'].default_value = 0.4
mist_mat.node_tree.links.new(mv.outputs[0], next(x for x in mn if x.type == 'OUTPUT_MATERIAL').inputs['Volume'])
mist.data.materials.append(mist_mat)
for t, d in ((0, 0.035), (2.19, 0.035), (2.2, 0.26), (4.19, 0.26), (4.2, 0.035)):
    mv.inputs['Density'].default_value = d
    mv.inputs['Density'].keyframe_insert('default_value', frame=T(t))
constant_keys(mist_mat.node_tree)
# A pocket of thick fog in front of the hedge for the dark opening, so the flashlight cuts a visible cone.
bpy.ops.mesh.primitive_cube_add(size=1, location=(cell(5), -5.0, 1.6))
pocket = bpy.context.object
pocket.name = 'HedgeFog'
pocket.scale = (8, 4, 3.2)
pocket_mat = mist_mat.copy()
pocket_mat.name = 'FilmHedgeFog'
pv = next(x for x in pocket_mat.node_tree.nodes if x.type == 'PRINCIPLED_VOLUME')
pocket_mat.node_tree.animation_data_clear()
pv.inputs['Color'].default_value = (0.7, 0.75, 0.85, 1)
for t, d in ((0, 0.16), (2.19, 0.16), (2.2, 0.0)):
    pv.inputs['Density'].default_value = d
    pv.inputs['Density'].keyframe_insert('default_value', frame=T(t))
constant_keys(pocket_mat.node_tree)
pocket.data.materials.append(pocket_mat)
pocket.hide_render = False
moon_light = light('MoonLight', 'SUN', (0, 0, 30), 1.4, (0.6, 0.72, 1.0), angle=math.radians(1.5))
moon_light.rotation_euler = (math.radians(55), 0, math.radians(200))
bpy.ops.mesh.primitive_uv_sphere_add(radius=6, location=(-40, 70, 45), segments=48, ring_count=24)
moon = bpy.context.object
moon.name = 'Moon'
mm, _, _, mb = new_material('FilmMoon')
mb.inputs['Base Color'].default_value = (0.8, 0.85, 1.0, 1)
glow(mm, (0.8, 0.88, 1.0), 6.0)
moon.data.materials.append(mm)
setting(moon, 'visible_volume_scatter', False)
eevee(samples=int(os.environ.get('SAMPLES', 64)), bloom=0.8, exposure=1.0)

# Fireflies: small glowing dots that drift.
fm, _, _, fb = new_material('FilmFirefly')
fb.inputs['Base Color'].default_value = (0.7, 1.0, 0.3, 1)
glow(fm, (0.75, 1.0, 0.35), 30.0)
for i in range(70):
    x, y = rng.uniform(2, 48), -rng.uniform(2, 40)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, location=(x, y, rng.uniform(0.4, 2.6)), segments=8, ring_count=6)
    f = bpy.context.object
    f.name = f'Firefly{i}'
    f.data.materials.append(fm)
    for frame in range(0, T(5.4) + 1, 10):
        f.location = (x + 0.4 * math.sin(frame * 0.05 + i), y + 0.4 * math.cos(frame * 0.04 + i * 2), f.location.z + 0.02 * math.sin(frame * 0.1 + i))
        f.keyframe_insert('location', frame=frame)

# --- Speedster: a dark shape that runs along row 5, then turns down column 5 ---
spd = Speedster(os.environ.get('SPEEDSTER'))
ROW5 = -cell(5)
spd.eyes(0, (1.0, 0.15, 0.1), 3.0)
spd.eyes(T(2.2), (1.0, 0.15, 0.1), 9.0)   # red eyes that cut through the mist from above
spd.eyes(T(4.19), (1.0, 0.15, 0.1), 9.0)
spd.eyes(T(4.2), (1.0, 0.15, 0.1), 3.0)
spd.horror(0, 0.0)

# The open path in the garden map: row 5 from column 1 to 5, a rounded corner, then down column 5.
TURN_R = 1.6
P0 = Vector((cell(1) - 2.0, ROW5, 0))
P1 = Vector((cell(5) - TURN_R, ROW5, 0))
LEG1 = (P1 - P0).length
ARC = math.pi / 2 * TURN_R
LEG2 = cell(7.4) - cell(5) - TURN_R


def run_path(d):
    """Point and heading at distance d along the path."""
    if d <= LEG1:
        return P0 + Vector((d, 0, 0)), Vector((1, 0, 0))
    if d <= LEG1 + ARC:
        a = (d - LEG1) / TURN_R
        c = Vector((cell(5) - TURN_R, ROW5 - TURN_R, 0))
        return c + Vector((math.sin(a), math.cos(a), 0)) * TURN_R, Vector((math.cos(a), -math.sin(a), 0))
    e = min(d - LEG1 - ARC, LEG2 + 4)
    return Vector((cell(5), ROW5 - TURN_R - e, 0)), Vector((0, -1, 0))


def heading(v):
    return math.atan2(v.x, -v.y)   # the model looks down -Y


RUN_T0, RUN_T1 = 2.2, 4.2
RUN_LEN = LEG1 + ARC + LEG2
for f in range(0, T(5.4) + 1):
    t = f / FPS
    lean = 0.25
    if t < 1.85:      # parked out of sight
        x, y, face = cell(11), -cell(9), 0.0
    elif t < 2.1:     # shot 1: a black blur whips across the flashlight beam, close to the hedge
        u = (t - 1.85) / 0.25
        x, y, face = cell(5) - 3.5 + 7.0 * u, -4.45, math.radians(90)
        lean = 0.45
    elif t < RUN_T1:  # shot 2: one steady run, no stops, around the corner
        u = (t - RUN_T0) / (RUN_T1 - RUN_T0)
        point, direction = run_path(max(0.0, u) * RUN_LEN)
        x, y, face = point.x, point.y, heading(direction)
    else:             # shot 3, the low shot: it stomps right past the lens
        x, y, face = cell(0.5) + (t - 4.25) * 11.0, ROW5 + 1.25, math.radians(90)
    spd.place(f, x, y, facing=face, lean=lean)
    spd.pose(f, t * math.tau * 2.8, 1.0, 1.0)
# A cut is a jump: no easing between the shots.
constant_keys(spd.root)

# --- Cameras ---------------------------------------------------------------
flash = light('Flashlight', 'SPOT', (0, 0, 0), 0, (0.85, 0.93, 1.0), spot_size=math.radians(50), spot_blend=0.6, shadow_soft_size=0.05)


def follow(cam_obj):
    flash.parent = cam_obj
    flash.location = (0.25, -0.25, 0.1)
    flash.rotation_euler = (0, 0, 0)


def bind(cam_obj, frame):
    marker = sc.timeline_markers.new(cam_obj.name, frame=frame)
    marker.camera = cam_obj


# Shot 1, 0-2.2 s: nose to the hedge, the flashlight stutters on.
c1 = camera('GardenDark', lens=28)
c1.location = (cell(5), -5.7, 1.55)
look_at(c1, (cell(5) + 0.3, -3.9, 1.6))
base_rot = c1.rotation_euler.copy()
for f in range(0, T(2.2)):
    t = f / FPS
    fear = 1.0 + 2.5 * max(0.0, t - 1.6)   # it gets worse once the flashlight works
    c1.location = (cell(5) + 0.08 * t + 0.006 * fear * math.sin(t * 23.0),
                   -5.7 + 0.004 * fear * math.sin(t * 17.0 + 1.0),
                   1.55 + 0.007 * fear * math.sin(t * 19.0 + 2.0))
    c1.rotation_euler = (base_rot.x + 0.006 * fear * math.sin(t * 13.0),
                         base_rot.y + 0.004 * fear * math.sin(t * 11.0 + 0.5),
                         base_rot.z + 0.01 * fear * math.sin(t * 7.0 + 1.3) - (0.12 if 1.95 < t < 2.2 else 0.0) * min(1.0, (t - 1.95) / 0.12))
    c1.keyframe_insert('location', frame=f)
    c1.keyframe_insert('rotation_euler', frame=f)
bind(c1, 0)
follow(c1)


def flash_power(frame, value):
    flash.data.energy = value
    flash.data.keyframe_insert('energy', frame=frame)


for t, v in ((0, 0), (1.2, 0), (1.23, 120), (1.3, 10), (1.42, 0), (1.47, 160), (1.55, 30), (1.62, 0), (1.66, 140), (1.88, 150), (1.92, 20), (1.97, 170), (2.15, 170)):
    flash_power(T(t), v)

# Shot 2, 2.2-4.2 s: a swoop down over the maze. The camera keeps the runner in view through the mist.
c2 = camera('GardenSwoop', lens=22)
for f in range(T(2.2), T(4.2) + 1):
    u = (f - T(2.2)) / (T(4.2) - T(2.2))
    e = u * u * (3 - 2 * u)
    c2.location = Vector((cell(0.5), -cell(2.6), 14.0)).lerp(Vector((cell(5), -cell(3.8), 10.0)), e)
    runner, _ = run_path(u * RUN_LEN)
    plan = Vector((cell(2.5), -cell(5.0), 0.0)).lerp(Vector((cell(5), -cell(7), 0.0)), e)
    look_at(c2, plan.lerp(runner, 0.7) + Vector((0, 0, 0.8)), roll=math.radians(-6) * (1 - e))
    c2.keyframe_insert('location', frame=f)
    c2.keyframe_insert('rotation_euler', frame=f)
bind(c2, T(2.2))
flash_power(T(2.2), 0)

# Shot 3, 4.2-5.4 s: at ground level on the mud path. Its feet thunder past the lens.
c3 = camera('GardenLow', lens=20)
for f in range(T(4.2), T(5.4) + 1):
    u = (f - T(4.2)) / (T(5.4) - T(4.2))
    c3.location = (cell(1.9) + 0.3 * u, ROW5 - 1.5, 0.28)
    look_at(c3, (cell(1.9) + 0.6 + 0.6 * u, ROW5 + 1.2, 0.75))
    c3.keyframe_insert('location', frame=f)
    c3.keyframe_insert('rotation_euler', frame=f)
bind(c3, T(4.2))
rim = light('PathRim', 'AREA', (cell(1.9), ROW5 + 1.8, 2.4), 0, (0.6, 0.75, 1.0), size=4.0)
look_at(rim, (cell(1.9), ROW5, 0))
rim.data.keyframe_insert('energy', frame=T(4.19))
rim.data.energy = 25
rim.data.keyframe_insert('energy', frame=T(4.2))

# The intro opens black: dark until the flashlight comes on.
sc.view_settings.exposure = 1.0
sc.frame_start, sc.frame_end = 0, T(5.4) - 1

out = save('garden')
print('SAVED', out)

if '--test' in ARGS:
    folder = ARGS[ARGS.index('--test') + 1]
    sc.render.resolution_percentage = 50
    for t in (1.5, 1.8, 1.95, 2.5, 3.0, 3.5, 3.9, 4.15):
        render_still(os.path.join(folder, f'garden_{t:.1f}.png'), T(t))
    print('TEST DONE')
