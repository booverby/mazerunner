# Shared helpers for the Mazerunner v2 intro scenes. Runs inside Blender:
#   Blender -b --factory-startup --python build_cave.py
import bpy, math, os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
V2 = os.path.dirname(HERE)
GAME = os.path.normpath(os.path.join(V2, '..', '..', '..', 'games', 'default'))
FPS = 30


def cell(i):
    return (i + 0.5) * 4


def game_to_blender(x, y, z):
    """The game is Y-up; Blender is Z-up."""
    return Vector((x, -z, y))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    return sc


def setting(obj, name, value):
    """Sets a render option if this Blender version has it."""
    if hasattr(obj, name):
        try:
            setattr(obj, name, value)
        except (TypeError, AttributeError):
            pass


def import_level(name):
    bpy.ops.import_scene.gltf(filepath=os.path.join(V2, 'levels', name + '.glb'))
    doomed = {o.name for o in bpy.data.objects if o.type in ('LIGHT', 'CAMERA')}
    # The level's own Speedsters are replaced by the film one.
    for root in [o for o in bpy.data.objects if o.name.startswith('Speedster')]:
        doomed |= {c.name for c in root.children_recursive} | {root.name}
    for n in doomed:
        bpy.data.objects.remove(bpy.data.objects[n])


def import_speedster(path=None):
    path = path or os.path.join(GAME, 'models', 'speedster_horror.glb')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new('FilmSpeedster', None)
    bpy.context.scene.collection.objects.link(root)
    for o in new:
        if o.parent is None:
            o.parent = root
    return root, new


class Speedster:
    """The film Speedster: colours, glowing eyes, horror mouth and a run cycle keyed frame by frame."""

    def __init__(self, path=None):
        before = set(bpy.data.materials)
        self.root, self.parts = import_speedster(path)
        mine = [m for m in bpy.data.materials if m not in before]
        by = lambda name: [m for m in mine if m.name.split('.')[0] == name]
        for m in by('Dark'):
            self._flat(m, (0.012, 0.010, 0.014), 0.75)
        for m in by('Material'):
            self._flat(m, (0.012, 0.010, 0.014), 0.85)
        for o in self.parts:  # smooth shading, so the hat doesn't catch the light in stripes
            if o.type == 'MESH':
                bpy.context.view_layer.objects.active = o
                if o.data.has_custom_normals:
                    bpy.ops.mesh.customdata_custom_splitnormals_clear()
                for poly in o.data.polygons:
                    poly.use_smooth = True
        for m in by('White'):
            self._flat(m, (0.5, 0.5, 0.48), 0.4)
            inp(self._bsdf(m), 'Subsurface Weight', 'Subsurface').default_value = 0.15
        self.iris = by('Iris')
        for m in self.iris:  # dark until they glow, so the flashlight can't give them away
            self._flat(m, (0.01, 0.01, 0.01), 0.2)
        self.mouth = None
        for o in self.parts:
            if o.data is not None and getattr(o.data, 'shape_keys', None):
                o.data.shape_keys.animation_data_clear()
                self.mouth = o.data.shape_keys.key_blocks.get('Horror') or self.mouth
        for o in self.parts:
            o.rotation_mode = 'XYZ'
        self.joints = {o.name.split('.')[0]: o for o in self.parts}
        self.rest = {name: o.rotation_euler.copy() for name, o in self.joints.items()}
        for o in self.parts:
            o.animation_data_clear()

    @staticmethod
    def _bsdf(m):
        return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

    def _flat(self, m, color, rough):
        b = self._bsdf(m)
        for link in list(b.inputs['Base Color'].links):
            m.node_tree.links.remove(link)
        b.inputs['Base Color'].default_value = (*color, 1)
        b.inputs['Roughness'].default_value = rough

    def eyes(self, frame, color, strength):
        for m in self.iris:
            b = self._bsdf(m)
            e = inp(b, 'Emission Color', 'Emission')
            s = inp(b, 'Emission Strength')
            e.default_value = (*color, 1)
            s.default_value = strength
            e.keyframe_insert('default_value', frame=frame)
            s.keyframe_insert('default_value', frame=frame)

    def horror(self, frame, value):
        if self.mouth:
            self.mouth.value = value
            self.mouth.keyframe_insert('value', frame=frame)

    def place(self, frame, x, y, z=0.0, facing=0.0, lean=0.0):
        self.root.location = (x, y, z)
        self.root.rotation_euler = (lean, 0, facing)
        self.root.keyframe_insert('location', frame=frame)
        self.root.keyframe_insert('rotation_euler', frame=frame)

    def pose(self, frame, phase, stride, run):
        """The game's own run cycle (engine/monsters.js poseRig), one frame."""
        reach = stride * (0.4 + 0.45 * run)
        for i, s in enumerate('LR'):
            swing = math.sin(phase + i * math.pi)
            hip = -swing * reach
            knee = max(0.0, math.cos(phase + i * math.pi)) * reach * 1.3
            angles = {'Hip': hip, 'Knee': knee, 'Foot': -(hip + knee) * 0.7,
                      'Shoulder': swing * reach * 0.8 - run * 0.55,
                      'Elbow': -run * 0.3 - max(0.0, swing) * reach * 0.4}
            for joint, a in angles.items():
                o = self.joints.get(joint + s)
                if o:
                    o.rotation_euler = self.rest[joint + s].copy()
                    o.rotation_euler.x += a
                    o.keyframe_insert('rotation_euler', frame=frame)


def mats_named(*prefixes):
    return [m for m in bpy.data.materials if any(m.name == p or m.name.startswith(p + '.') for p in prefixes)]


def objects_with(material_name):
    return [o for o in bpy.data.objects if o.type == 'MESH' and any(s.material and s.material.name == material_name for s in o.material_slots)]


def new_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def put(nodes, kind, x, y, **inputs):
    n = nodes.new(kind)
    n.location = (x, y)
    for k, v in inputs.items():
        if k in n.inputs:
            n.inputs[k].default_value = v
        else:
            setattr(n, k, v)
    return n


def inp(node, *names):
    for name in names:
        if name in node.inputs:
            return node.inputs[name]
    raise KeyError(names)


def assign(objs, mat):
    for o in objs:
        for s in o.material_slots:
            s.material = mat


def glow(mat, color, strength):
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    inp(b, 'Emission Color', 'Emission').default_value = (*color, 1)
    inp(b, 'Emission Strength').default_value = strength


def light(name, kind, loc, energy, color, **extra):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    data.color = color
    for k, v in extra.items():
        setattr(data, k, v)
    o = bpy.data.objects.new(name, data)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    return o


def camera(name='Cam', lens=24):
    c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    c.data.lens = lens
    c.data.clip_start = 0.05
    bpy.context.scene.collection.objects.link(c)
    bpy.context.scene.camera = c
    return c


def look_at(obj, target, roll=0.0):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    obj.rotation_euler.rotate_axis('Z', roll)


def world(color, strength=1.0, fog_density=0.0, fog_color=(0.5, 0.7, 1.0), anisotropy=0.3):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('World')
    sc.world = w
    w.use_nodes = True
    nodes, links = w.node_tree.nodes, w.node_tree.links
    bg = next(n for n in nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (*color, 1)
    bg.inputs[1].default_value = strength
    if fog_density:
        out = next(n for n in nodes if n.type == 'OUTPUT_WORLD')
        vol = nodes.new('ShaderNodeVolumePrincipled')
        vol.inputs['Color'].default_value = (*fog_color, 1)
        vol.inputs['Density'].default_value = fog_density
        vol.inputs['Anisotropy'].default_value = anisotropy
        links.new(vol.outputs[0], out.inputs['Volume'])
    return w


def eevee(samples=64, bloom=0.6, exposure=0.0, look='AgX - Medium High Contrast'):
    sc = bpy.context.scene
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engines else 'BLENDER_EEVEE'
    e = sc.eevee
    setting(e, 'taa_render_samples', samples)
    setting(e, 'use_raytracing', True)
    setting(e, 'ray_tracing_method', 'SCREEN')
    setting(e, 'use_shadows', True)
    setting(e, 'volumetric_tile_size', '4')
    setting(e, 'volumetric_samples', 96)
    setting(e, 'volumetric_end', 60)
    setting(e, 'use_volumetric_shadows', True)
    setting(e, 'volumetric_shadow_samples', 32)
    setting(e, 'use_gtao', True)
    vs = sc.view_settings
    vs.view_transform = 'AgX'
    try:
        vs.look = look
    except TypeError:
        pass
    vs.exposure = exposure
    sc.render.film_transparent = False
    if bloom:
        compositor_bloom(bloom)


def compositor_bloom(strength):
    """Glow around bright lights, plus a soft vignette."""
    sc = bpy.context.scene
    tree = None
    if hasattr(sc, 'compositing_node_group'):
        tree = bpy.data.node_groups.new('Film', 'CompositorNodeTree')
        sc.compositing_node_group = tree
        rl = tree.nodes.new('CompositorNodeRLayers')
        out = tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        gout = tree.nodes.new('NodeGroupOutput')
        final = gout.inputs[0]
    else:
        sc.use_nodes = True
        tree = sc.node_tree
        rl = next(n for n in tree.nodes if n.type == 'R_LAYERS')
        comp = next(n for n in tree.nodes if n.type == 'COMPOSITE')
        final = comp.inputs['Image']
    glare = tree.nodes.new('CompositorNodeGlare')
    if 'Type' in glare.inputs:  # Blender 5: options are menu inputs
        glare.inputs['Type'].default_value = 'Bloom'
        glare.inputs['Quality'].default_value = 'High'
    else:
        glare.glare_type, glare.quality = 'BLOOM', 'HIGH'
    for name, val in (('Strength', strength), ('Threshold', 0.8), ('Size', 0.6)):
        if name in glare.inputs:
            glare.inputs[name].default_value = val
    tree.links.new(rl.outputs['Image'], glare.inputs['Image'])
    tree.links.new(glare.outputs['Image'], final)


def save(name):
    path = os.path.join(HERE, name + '.blend')
    bpy.ops.wm.save_as_mainfile(filepath=path)
    return path


def render_still(path, frame=None):
    sc = bpy.context.scene
    if frame is not None:
        sc.frame_set(frame)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def key(obj, path, frame, value):
    setattr(obj, path, value)
    obj.keyframe_insert(data_path=path, frame=frame)


def sec(t):
    """Intro time in seconds to a frame number."""
    return round(t * FPS)


def smooth_keys(obj):
    if obj.animation_data and obj.animation_data.action:
        act = obj.animation_data.action
        curves = act.fcurves if hasattr(act, 'fcurves') else [c for layer in act.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]
        for fc in curves:
            for kp in fc.keyframe_points:
                kp.interpolation = 'BEZIER'
                kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
