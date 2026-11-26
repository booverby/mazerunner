# Rebuilds the Speedster: Blender --background --python build_speedster.py -- <source.glb> <result.glb> [more results]
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

src, *dsts = sys.argv[sys.argv.index('--') + 1:]
LIFT = 0.24  # the body is raised so the new legs have room to bend
CENTER_X = 4.9

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

# The source file is Z-up, which the importer reads as lying down. Put it back upright and centre it.
fix = Matrix.Translation((-CENTER_X, 0, LIFT)) @ Matrix.Rotation(math.radians(-90), 4, 'X')
parts = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
for o in parts.values():
    o.data.transform(fix @ o.matrix_world)
    o.matrix_world = Matrix.Identity(4)

def index(name):
    return int(name.split('_')[1])

for name, o in list(parts.items()):
    if index(name) >= 6:  # the smile dots and the four stick limbs are replaced below
        bpy.data.objects.remove(o, do_unlink=True)
        del parts[name]

names = {0: 'Body', 1: 'Head', 2: 'HatCrown', 3: 'HatBrim', 4: 'EyeL', 5: 'EyeR'}
for name, o in parts.items():
    o.name = names[index(name)]
    if index(name) in (0, 1, 4, 5):
        for p in o.data.polygons:
            p.use_smooth = True
white = bpy.data.objects['Body'].data.materials[0]
dark = bpy.data.objects['HatCrown'].data.materials[0]
white.name, dark.name = 'White', 'Dark'
for o in parts.values():
    o.data.materials[0] = white if o.name in ('Body', 'Head') else dark

def material(name, color, rough=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    m.use_backface_culling = False
    return m

root = bpy.data.objects.new('Speedster', None)
bpy.context.scene.collection.objects.link(root)
for o in parts.values():
    o.parent = root

def cyl(bm, p0, p1, r0, r1, seg=12):
    d = p1 - p0
    m = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length, matrix=m)

def sph(bm, c, r):
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r, matrix=Matrix.Translation(c))

def chain(bm, points, radii):
    """Jointed finger or toe: round knuckles, last piece a sharp claw."""
    for i in range(len(points) - 1):
        last = i == len(points) - 2
        sph(bm, points[i], radii[i])
        cyl(bm, points[i], points[i + 1], radii[i], 0.003 if last else radii[i + 1], seg=10)

origins = {root.name: Vector((0, 0, 0))}

def node(name, origin, parent, build, mat=dark):
    """A part whose pivot sits on its joint, so it can be bent later."""
    bm = bmesh.new()
    build(bm)
    bmesh.ops.translate(bm, verts=bm.verts, vec=-origin)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = origin - origins[parent.name]
    origins[name] = origin
    return o

UP = Vector((0, 0, 1))

def arm(side, tag):
    s = Vector((side * 0.37, 0.12, 1.19))
    e = Vector((side * 0.62, 0.02, 0.94))
    w = Vector((side * 0.56, -0.32, 1.04))
    upper = node(f'Shoulder{tag}', s, root, lambda bm: (sph(bm, s, 0.08), cyl(bm, s, e, 0.055, 0.052)))
    fore = node(f'Elbow{tag}', e, upper, lambda bm: (sph(bm, e, 0.078), cyl(bm, e, w, 0.05, 0.044)))
    f = (w - e).normalized()
    r = f.cross(UP).normalized()
    u = r.cross(f).normalized()

    def hand(bm):
        sph(bm, w, 0.075)
        for a in (-0.55, 0.0, 0.55):  # three fingers curling down
            d = f * math.cos(a) + r * math.sin(a)
            p0 = w + d * 0.05 + u * 0.025
            p1 = p0 + d * 0.09 + u * 0.035
            p2 = p1 + d * 0.065 - u * 0.05
            p3 = p2 - d * 0.01 - u * 0.085
            chain(bm, [p0, p1, p2, p3], [0.03, 0.027, 0.024])
        t0 = w - u * 0.04 + f * 0.01  # thumb curling up to meet them
        t1 = t0 + f * 0.075 - u * 0.06
        t2 = t1 + f * 0.07 + u * 0.005
        t3 = t2 + f * 0.015 + u * 0.075
        chain(bm, [t0, t1, t2, t3], [0.03, 0.027, 0.024])

    node(f'Hand{tag}', w, fore, hand)

def leg(side, tag):
    h = Vector((side * 0.22, 0.2, 0.62))
    k = Vector((side * 0.26, -0.02, 0.36))
    a = Vector((side * 0.26, 0.14, 0.10))
    thigh = node(f'Hip{tag}', h, root, lambda bm: (sph(bm, h, 0.08), cyl(bm, h, k, 0.06, 0.055)))
    shin = node(f'Knee{tag}', k, thigh, lambda bm: (sph(bm, k, 0.082), cyl(bm, k, a, 0.052, 0.045)))

    def foot(bm):
        sph(bm, a, 0.07)
        for ang in (-0.5, 0.0, 0.5):  # three front talons
            d = Vector((math.sin(ang), -math.cos(ang), 0))
            p1 = Vector((a.x, a.y, 0.075)) + d * 0.13
            p2 = Vector((a.x, a.y, 0.07)) + d * 0.21
            p3 = Vector((a.x, a.y, 0.0)) + d * 0.27
            chain(bm, [a, p1, p2, p3], [0.036, 0.032, 0.028])
        b1 = a + Vector((0, 0.1, -0.04))  # one talon at the back
        b2 = Vector((a.x, a.y + 0.16, 0.0))
        chain(bm, [a, b1, b2], [0.034, 0.028])

    node(f'Foot{tag}', a, shin, foot)

for side, tag in ((1, 'L'), (-1, 'R')):
    arm(side, tag)
    leg(side, tag)

# Glowing irises: the game recolours every part named Iris... to show the monster's mood.
glow = material('Iris', (0.36, 0.88, 0.9), 0.3)
bsdf = next(n for n in glow.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Emission Color'].default_value = (0.36, 0.88, 0.9, 1)
bsdf.inputs['Emission Strength'].default_value = 0.9
for side, tag in ((1, 'L'), (-1, 'R')):
    c = Vector((side * 0.12, -0.648, 1.26 + LIFT))
    def iris(bm, c=c):
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.05,
                                  matrix=Matrix.Translation(c) @ Matrix.Diagonal((1, 0.35, 1.35, 1)))
    node(f'Iris{tag}', c, root, iris, glow)

# Mouth: one mesh that changes shape from a thin smile to a wide open mouth with teeth.
head_c = Vector((0, -0.3, 1.22 + LIFT))
RM = 0.35

def on_head(a, b, out=0.0):
    n = Vector((a, -math.sqrt(max(RM * RM - a * a - b * b, 1e-6)), b)).normalized()
    return head_c + n * (RM + out)

def smile_line(t):
    return 0.17 * t, -0.16 + 0.11 * t * t

def horror_edges(t):
    e = math.sqrt(max(1 - t * t, 0))
    return 0.2 * t, -0.15 + 0.085 * e, -0.15 - 0.14 * e, e

smile, horror, faces, face_mats = [], [], [], []
COLS, ROWS = 24, 4
for i in range(COLS + 1):
    t = -1 + 2 * i / COLS
    sa, sb = smile_line(t)
    sh = 0.004 + 0.016 * math.sqrt(max(1 - t * t, 0))
    ha, top, bottom, _ = horror_edges(t)
    for j in range(ROWS + 1):
        s = j / ROWS
        smile.append(on_head(sa, sb - sh + 2 * sh * s))
        horror.append(on_head(ha, bottom + (top - bottom) * s))
for i in range(COLS):
    for j in range(ROWS):
        v = i * (ROWS + 1) + j
        faces.append((v, v + ROWS + 1, v + ROWS + 2, v + 1))
        face_mats.append(0)

def tooth(t, upper):
    ha, top, bottom, e = horror_edges(t)
    sa, sb = smile_line(t)
    base_b = top + 0.004 if upper else bottom - 0.004
    length = (0.08 if upper else 0.07) * (0.55 + 0.45 * e) * (-1 if upper else 1)
    first = len(smile)
    local = [(0.024 * math.cos(p), 0.0, 0.006 + 0.014 * math.sin(p)) for p in (k * math.pi / 3 for k in range(6))]
    local.append((0.0, length, 0.012))
    for da, db, do in local:
        horror.append(on_head(ha + da, base_b + db, do))
        smile.append(on_head(sa + da * 0.02, sb + db * 0.02, -0.006))  # hidden behind the smile
    for k in range(6):
        faces.append((first + k, first + (k + 1) % 6, first + 6))
        face_mats.append(1)
    faces.append(tuple(first + k for k in range(6)))
    face_mats.append(1)

for n in range(7):
    tooth(-0.78 + 1.56 * n / 6, True)
for n in range(6):
    tooth(-0.66 + 1.32 * n / 5, False)

mesh = bpy.data.meshes.new('Mouth')
mesh.from_pydata([tuple(v) for v in smile], [], faces)
mesh.materials.append(material('MouthInside', (0.09, 0.0, 0.01), 0.7))
mesh.materials.append(material('Teeth', (0.97, 0.95, 0.86), 0.3))
for p, m in zip(mesh.polygons, face_mats):
    p.material_index = m
    p.use_smooth = m == 0
mouth = bpy.data.objects.new('Mouth', mesh)
bpy.context.scene.collection.objects.link(mouth)
mouth.parent = root
mouth.shape_key_add(name='Basis')
key = mouth.shape_key_add(name='Horror')
for i, v in enumerate(horror):
    key.data[i].co = v

scene = bpy.context.scene
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 120
for frame, value in ((1, 0), (36, 0), (46, 1), (90, 1), (108, 0), (120, 0)):
    key.value = value
    key.keyframe_insert('value', frame=frame)
mesh.shape_keys.animation_data.action.name = 'SmileToHorror'

# Soft finish: matte skin with a faint velvet sheen at the edges.
def soften(mat, rough, sheen, tint):
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Sheen Weight'].default_value = sheen
    bsdf.inputs['Sheen Roughness'].default_value = 0.45
    bsdf.inputs['Sheen Tint'].default_value = (*tint, 1)

soften(white, 0.9, 1.0, (1.0, 0.93, 0.85))
soften(dark, 0.7, 0.0, (1, 1, 1))

# Baked soft shading: every corner of the figure is darkened by how closed-in it is, and stored in the file.
from mathutils.bvhtree import BVHTree
import random
shaded = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Mouth' and not o.name.startswith('Iris')]
verts, polys = [], []
for o in shaded:
    base = len(verts)
    verts += [o.matrix_world @ v.co for v in o.data.vertices]
    polys += [[base + i for i in p.vertices] for p in o.data.polygons]
base = len(verts)
verts += [Vector((x, y, 0)) for x, y in ((-9, -9), (9, -9), (9, 9), (-9, 9))]
polys.append([base, base + 1, base + 2, base + 3])
tree = BVHTree.FromPolygons(verts, polys)
rng = random.Random(4)
rays = []
while len(rays) < 48:
    d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
    if 0.05 < d.length <= 1:
        rays.append(d.normalized())
REACH, STRENGTH = 0.32, 0.45
for o in shaded:
    mesh = o.data
    layer = mesh.color_attributes.new('Shade', 'FLOAT_COLOR', 'POINT')
    for v in mesh.vertices:
        p = o.matrix_world @ v.co
        n = (o.matrix_world.to_3x3() @ v.normal).normalized()
        blocked = total = 0.0
        for d in rays:
            w = d.dot(n)
            if w <= 0.05:
                continue
            total += w
            hit = tree.ray_cast(p + n * 0.004, d, REACH)
            if hit[0] is not None and hit[1].dot(d) < 0:  # surfaces seen from inside do not count
                blocked += w * (1 - hit[3] / REACH)
        light = 1 - STRENGTH * (blocked / total if total else 0)
        layer.data[v.index].color = (light, light, light, 1)
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = mesh.color_attributes.find('Shade')

for dst in dsts:
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_yup=True, export_animations=True, export_morph=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)
for o in bpy.data.objects:
    if o.type == 'MESH':
        w = [o.matrix_world @ Vector(c) for c in o.bound_box]
        print(o.name, [round(min(v[i] for v in w), 2) for i in range(3)], [round(max(v[i] for v in w), 2) for i in range(3)])
