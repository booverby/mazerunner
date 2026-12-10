# Blender --background --python make_textured.py -- <horror.glb> <textured.glb> <texdir>
# Bakes a procedural skin (patches, veins, stitched seams, blood, bump) into real textures for Body and Head.
import bpy, math, sys
_a = sys.argv[sys.argv.index('--') + 1:]
src, dst, texdir = _a[:3]
TILE_PATH = _a[3] if len(_a) > 3 else ''
HEAD_TILE = _a[4] if len(_a) > 4 else ''
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 4
sc.cycles.use_denoising = False
sc.render.bake.margin = 8
sc.render.bake.use_clear = True
ob = bpy.data.objects

def setv(sock, v):
    if isinstance(v, (int, float)):
        sock.default_value = v
    elif isinstance(v, tuple):
        sock.default_value = (*v, 1.0) if len(sock.default_value) == 4 else v
    else:
        sock.node.id_data.links.new(v, sock)

class G:
    def __init__(self, mat):
        mat.use_nodes = True
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.N, self.L = self.nt.nodes, self.nt.links
        tc = self.N.new('ShaderNodeTexCoord')
        self.P = tc.outputs['Object']
        sep = self.N.new('ShaderNodeSeparateXYZ')
        self.L.new(self.P, sep.inputs[0])
        self.X, self.Y, self.Z = sep.outputs
    def math(self, op, a, b=None):
        m = self.N.new('ShaderNodeMath'); m.operation = op
        setv(m.inputs[0], a)
        if b is not None:
            setv(m.inputs[1], b)
        return m.outputs[0]
    def rng(self, v, a, b, c, d, smooth=False):
        m = self.N.new('ShaderNodeMapRange'); m.clamp = True
        if smooth:
            m.interpolation_type = 'SMOOTHSTEP'
        for i, x in enumerate((v, a, b, c, d)):
            setv(m.inputs[i], x)
        return m.outputs[0]
    def noise(self, scale, detail=5, rough=0.55, dist=0.0, off=(0, 0, 0)):
        v = self.P
        if off != (0, 0, 0):
            add = self.N.new('ShaderNodeVectorMath'); add.operation = 'ADD'
            self.L.new(self.P, add.inputs[0]); add.inputs[1].default_value = off
            v = add.outputs[0]
        t = self.N.new('ShaderNodeTexNoise'); t.noise_dimensions = '3D'
        t.inputs['Scale'].default_value = scale
        t.inputs['Detail'].default_value = detail
        t.inputs['Roughness'].default_value = rough
        t.inputs['Distortion'].default_value = dist
        self.L.new(v, t.inputs['Vector'])
        return t.outputs['Fac']
    def voronoi_edge(self, scale):
        t = self.N.new('ShaderNodeTexVoronoi'); t.feature = 'DISTANCE_TO_EDGE'; t.voronoi_dimensions = '3D'
        t.inputs['Scale'].default_value = scale
        self.L.new(self.P, t.inputs['Vector'])
        return t.outputs['Distance']
    def mix(self, fac, a, b, blend='MIX'):
        m = self.N.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = blend
        cols = [s for s in m.inputs if s.type == 'RGBA' and s.enabled]
        setv(m.inputs[0], fac); setv(cols[0], a); setv(cols[1], b)
        return [s for s in m.outputs if s.type == 'RGBA' and s.enabled][0]
    def gray(self, v):
        c = self.N.new('ShaderNodeCombineColor')
        for i in range(3):
            setv(c.inputs[i], v)
        return c.outputs[0]

def skin_graph(mat, is_head):
    g = G(mat)
    patch = g.rng(g.noise(2.0, 6, 0.55, off=(3, 1, 7)), 0.5, 0.64, 0, 1, True)
    base = g.mix(patch, (0.025, 0.022, 0.02), (0.34, 0.29, 0.23))
    _tp = HEAD_TILE if (is_head and HEAD_TILE) else TILE_PATH
    if _tp:
        ti = bpy.data.images.load(_tp)
        tn = g.N.new('ShaderNodeTexImage'); tn.image = ti; tn.projection = 'BOX'; tn.projection_blend = 0.25; tn.extension = 'MIRROR'
        vs = g.N.new('ShaderNodeVectorMath'); vs.operation = 'SCALE'; vs.inputs['Scale'].default_value = 2.2
        g.L.new(g.P, vs.inputs[0]); g.L.new(vs.outputs[0], tn.inputs['Vector'])
        tcol = g.mix(0.1 if is_head else 0.3, tn.outputs['Color'], (0.0, 0.0, 0.0))
        base = g.mix(0.55 if is_head else 0.3, tcol, base)
    mott = g.rng(g.noise(38, 8, 0.6), 0.3, 0.7, 0.65, 1.25)
    col = g.mix(1.0, base, g.gray(mott), 'MULTIPLY')
    w = g.noise(3.2, 4, 0.55, dist=1.2, off=(5, 2, 9))
    vein = g.rng(g.math('ABSOLUTE', g.math('SUBTRACT', w, 0.5)), 0.0, 0.03, 1.0, 0.0)
    sel = g.rng(g.noise(1.5, 3, 0.5, off=(2, 7, 1)), 0.5, 0.62, 0, 1, True)
    seam = g.math('MULTIPLY', g.rng(g.voronoi_edge(6.5), 0.0, 0.03, 1.0, 0.0), sel)
    col = g.mix(g.math('MULTIPLY', vein, 0.85), col, (0, 0, 0))
    col = g.mix(g.math('MULTIPLY', seam, 0.9), col, (0, 0, 0))
    b1 = g.rng(g.noise(3.2, 6, 0.6, off=(11, 5, 2)), 0.5, 0.62, 0, 1, True)
    b2 = g.math('MULTIPLY', g.rng(g.noise(9, 5, 0.6, off=(2, 2, 2)), 0.6, 0.7, 0, 1, True), 0.6)
    blood = g.math('MAXIMUM', g.math('MULTIPLY', b1, 0.92), b2)
    if is_head:
        xd = g.math('ABSOLUTE', g.math('SUBTRACT', g.math('ABSOLUTE', g.X), 0.12))
        xm = g.rng(xd, 0.0, 0.03, 1.0, 0.0)
        zm = g.math('MULTIPLY', g.rng(g.Z, 1.12, 1.4, 0, 1, True), g.rng(g.Z, 1.44, 1.5, 1, 0))
        ym = g.rng(g.Y, -0.3, -0.45, 0, 1)
        streak = g.math('MULTIPLY', g.math('MULTIPLY', xm, zm), ym)
        blood = g.math('MAXIMUM', blood, streak)
    wet = g.noise(7, 4, 0.5, off=(4, 4, 4))
    bloodcol = g.mix(wet, (0.4, 0.008, 0.01), (0.1, 0.0, 0.004))
    col = g.mix(blood, col, bloodcol)
    if not is_head:
        col = g.mix(g.rng(g.Z, 1.0, 0.5, 0.0, 0.5), col, (0, 0, 0))
    rough = g.rng(blood, 0.0, 1.0, 0.85, 0.28)
    fine = g.math('MULTIPLY', g.math('SUBTRACT', g.noise(60, 6, 0.6), 0.5), 0.12)
    h = g.math('ADD', 0.5, fine)
    h = g.math('SUBTRACT', h, g.math('MULTIPLY', vein, 0.35))
    h = g.math('SUBTRACT', h, g.math('MULTIPLY', seam, 0.5))
    h = g.math('ADD', h, g.math('MULTIPLY', blood, 0.15))
    bump = g.N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 1.2; bump.inputs['Distance'].default_value = 0.02
    g.L.new(h, bump.inputs['Height'])
    return g, col, rough, bump.outputs['Normal']

def bake(obj, mat, g, kind, src_sock, size, name, srgb):
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    tex = g.N.new('ShaderNodeTexImage'); tex.image = img
    g.N.active = tex
    out = g.N.new('ShaderNodeOutputMaterial')
    if kind == 'EMIT':
        em = g.N.new('ShaderNodeEmission'); g.L.new(src_sock, em.inputs[0]); g.L.new(em.outputs[0], out.inputs['Surface'])
    else:
        pb = g.N.new('ShaderNodeBsdfPrincipled'); g.L.new(src_sock[0], pb.inputs['Base Color']); g.L.new(src_sock[1], pb.inputs['Normal'])
        g.L.new(pb.outputs[0], out.inputs['Surface'])
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True); bpy.context.view_layer.objects.active = obj
    if kind == 'NORMAL':
        sc.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type=kind)
    path = f'{texdir}/{name}.png'
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    g.N.remove(out)
    return img

for name, size in (('Body', 1024), ('Head', 1024)):
    o = ob[name]
    for a in list(o.data.color_attributes):
        o.data.color_attributes.remove(a)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.012)
    bpy.ops.object.mode_set(mode='OBJECT')
    mat = bpy.data.materials.new('Skin_' + name)
    o.data.materials.clear(); o.data.materials.append(mat)
    g, col, rough, normal = skin_graph(mat, name == 'Head')
    a_img = bake(o, mat, g, 'EMIT', col, size, name + '_albedo', True)
    r_img = bake(o, mat, g, 'EMIT', rough, size // 2, name + '_rough', False)
    pb_col = col
    n_img = bake(o, mat, g, 'NORMAL', (col, normal), size, name + '_normal', False)
    # final lightweight material: three image textures
    nt = mat.node_tree; nt.nodes.clear()
    N, L = nt.nodes, nt.links
    out = N.new('ShaderNodeOutputMaterial'); pb = N.new('ShaderNodeBsdfPrincipled')
    L.new(pb.outputs[0], out.inputs['Surface'])
    ta = N.new('ShaderNodeTexImage'); ta.image = a_img; L.new(ta.outputs['Color'], pb.inputs['Base Color'])
    tr = N.new('ShaderNodeTexImage'); tr.image = r_img
    sp = N.new('ShaderNodeSeparateColor'); L.new(tr.outputs['Color'], sp.inputs[0]); L.new(sp.outputs['Green'], pb.inputs['Roughness'])
    tn = N.new('ShaderNodeTexImage'); tn.image = n_img
    nm = N.new('ShaderNodeNormalMap'); L.new(tn.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], pb.inputs['Normal'])
    pb.inputs['Metallic'].default_value = 0.0
    print('baked', name)

# ---- finishing pass: hat, limbs, teeth ----
def finish(name, kind):
    o = ob[name]
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    mat = bpy.data.materials.new('Fin_' + name)
    o.data.materials.clear(); o.data.materials.append(mat)
    g = G(mat)
    cx = g.N.new('ShaderNodeCombineXYZ')
    sx = g.math('MULTIPLY', g.X, 9.0); sy = g.math('MULTIPLY', g.Y, 9.0); sz = g.math('MULTIPLY', g.Z, 0.7 if kind == 'hat' else 1.2)
    g.L.new(sx, cx.inputs[0]); g.L.new(sy, cx.inputs[1]); g.L.new(sz, cx.inputs[2])
    st = g.N.new('ShaderNodeTexNoise'); st.inputs['Scale'].default_value = 1.0; st.inputs['Detail'].default_value = 3.0
    g.L.new(cx.outputs[0], st.inputs['Vector'])
    streak = g.rng(st.outputs['Fac'], 0.52, 0.62, 0.0, 1.0)
    grain = g.noise(40, 5, 0.55)
    if kind == 'hat':
        base = g.mix(grain, (0.004, 0.004, 0.004), (0.028, 0.025, 0.025))
        pale = g.rng(g.Z, 0.0, 0.06, 0.0, 1.0)
        base = g.mix(g.math('MULTIPLY', streak, 0.6), base, (0.3, 0.02, 0.02))
        col = base
    else:
        base = g.mix(grain, (0.012, 0.008, 0.008), (0.10, 0.06, 0.05))
        col = g.mix(streak, base, (0.22, 0.004, 0.008))
    rough = 0.55
    a_img = bake(o, mat, g, 'EMIT', col, 256, name + '_fin', True)
    nt = mat.node_tree; nt.nodes.clear()
    N, L = nt.nodes, nt.links
    out = N.new('ShaderNodeOutputMaterial'); pb = N.new('ShaderNodeBsdfPrincipled'); L.new(pb.outputs[0], out.inputs['Surface'])
    ta = N.new('ShaderNodeTexImage'); ta.image = a_img; L.new(ta.outputs['Color'], pb.inputs['Base Color'])
    pb.inputs['Roughness'].default_value = rough
for n in ('HatCrown', 'HatBrim'): finish(n, 'hat')
for n in ('ElbowL','ElbowR','FootL','FootR','HandL','HandR','HipL','HipR','KneeL','KneeR','ShoulderL','ShoulderR'): finish(n, 'limb')
tm = bpy.data.materials.get('Teeth')
if tm:
    p = next(n for n in tm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); p.inputs['Base Color'].default_value = (0.5, 0.36, 0.26, 1)

kw = dict(filepath=dst, export_format='GLB', export_yup=True, export_animations=True, export_morph=True,
          export_vertex_color='ACTIVE', export_all_vertex_colors=False,
          export_image_format='JPEG', export_jpeg_quality=78)
try:
    bpy.ops.export_scene.gltf(export_animation_mode='ACTIVE_ACTIONS', **kw)
except TypeError:
    bpy.ops.export_scene.gltf(**kw)
print('exported', dst)
