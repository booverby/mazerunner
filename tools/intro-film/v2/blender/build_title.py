# Title (13.1-15.6 s): black, then "MAZERUNNER" glows in, the tagline follows, and two eyes open behind it.
# Blender -b --factory-startup --python build_title.py -- [--test out_folder]
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
T = sec
sc = reset()
world((0.0, 0.0, 0.0), 1.0, fog_density=0.0)
eevee(samples=int(os.environ.get('SAMPLES', 64)), bloom=1.0, exposure=0.0)


def text(body, size, y, extrude, spacing=1.0):
    bpy.ops.object.text_add(location=(0, 0, y))
    t = bpy.context.object
    t.data.body = body
    t.data.align_x = 'CENTER'
    t.data.align_y = 'CENTER'
    t.data.size = size
    t.data.extrude = extrude
    t.data.bevel_depth = extrude * 0.3
    t.data.space_character = spacing
    t.rotation_euler = (math.radians(90), 0, 0)
    return t


def ice_text_material(name, color):
    m, n, l, b = new_material(name)
    b.inputs['Base Color'].default_value = (0.02, 0.05, 0.08, 1)
    b.inputs['Roughness'].default_value = 0.15
    inp(b, 'Coat Weight', 'Coat').default_value = 1.0
    inp(b, 'Emission Color', 'Emission').default_value = (*color, 1)
    return m, inp(b, 'Emission Strength')


title = text('MAZERUNNER', 0.72, 0.2, 0.09, spacing=1.05)
tm, t_glow = ice_text_material('FilmTitle', (0.55, 0.95, 1.0))
title.data.materials.append(tm)
tag = text('RUN.   HIDE.   SURVIVE.', 0.17, -0.5, 0.01, spacing=1.6)
gm, g_glow = ice_text_material('FilmTagline', (0.5, 0.97, 1.0))
tag.data.materials.append(gm)
for sock, keys in ((t_glow, ((13.3, 0.0), (13.45, 6.0), (13.6, 1.0), (14.2, 2.2))),
                   (g_glow, ((13.9, 0.0), (14.7, 1.8)))):
    for t, v in keys:
        sock.default_value = v
        sock.keyframe_insert('default_value', frame=T(t))

# A cold light skims the letters from above.
skim = light('Skim', 'AREA', (0, -1.5, 2.5), 0, (0.6, 0.9, 1.0), size=6.0)
look_at(skim, (0, 0, 0))
for t, v in ((13.3, 0), (13.45, 150), (14.2, 40)):
    skim.data.energy = v
    skim.data.keyframe_insert('energy', frame=T(t))

# Its eyes open for a moment in the dark behind the title.
em, e_glow = ice_text_material('FilmEyes', (1.0, 0.12, 0.08))
em.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
eyes = []
for side in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.12, location=(side * 0.55, 6.0, 1.15), segments=24, ring_count=12)
    e = bpy.context.object
    e.data.materials.append(em)
    eyes.append(e)
for t, sz in ((13.1, 0.0), (14.85, 0.0), (14.95, 1.0), (15.25, 1.0), (15.32, 0.05), (15.36, 1.0), (15.5, 1.0), (15.58, 0.0)):
    for e in eyes:
        e.scale = (sz, sz, 0.75 * sz)
        e.keyframe_insert('scale', frame=T(t))
e_glow.default_value = 14.0

# Mist drifting through the letters.
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 2, 0))
mist = bpy.context.object
mist.scale = (12, 10, 5)
mm = bpy.data.materials.new('FilmTitleMist')
mm.use_nodes = True
mn, ml = mm.node_tree.nodes, mm.node_tree.links
mn.remove(next(x for x in mn if x.type == 'BSDF_PRINCIPLED'))
vol = put(mn, 'ShaderNodeVolumePrincipled', 0, 0)
vol.inputs['Color'].default_value = (0.6, 0.85, 1.0, 1)
noise = put(mn, 'ShaderNodeTexNoise', -500, 0, noise_dimensions='4D', **{'Scale': 0.6, 'Detail': 3.0})
tcm = put(mn, 'ShaderNodeTexCoord', -800, 0)
ml.new(tcm.outputs['Object'], noise.inputs['Vector'])
mul = put(mn, 'ShaderNodeMath', -250, 0, operation='MULTIPLY')
mul.inputs[1].default_value = 0.025
ml.new(noise.outputs['Fac'], mul.inputs[0])
ml.new(mul.outputs[0], vol.inputs['Density'])
ml.new(vol.outputs[0], next(x for x in mn if x.type == 'OUTPUT_MATERIAL').inputs['Volume'])
noise.inputs['W'].default_value = 0
noise.inputs['W'].keyframe_insert('default_value', frame=T(13.1))
noise.inputs['W'].default_value = 0.8
noise.inputs['W'].keyframe_insert('default_value', frame=T(15.6))
mist.data.materials.append(mm)

# A slow push in.
cam = camera('TitleCam', lens=50)
for t, y in ((13.1, -9.6), (15.6, -8.3)):
    cam.location = (0, y, 0.15)
    look_at(cam, (0, 0, 0.1))
    cam.keyframe_insert('location', frame=T(t))
    cam.keyframe_insert('rotation_euler', frame=T(t))

sc.frame_start, sc.frame_end = T(13.1), T(15.6) - 1
out = save('title')
print('SAVED', out)

if '--test' in ARGS:
    folder = ARGS[ARGS.index('--test') + 1]
    sc.render.resolution_percentage = 50
    for t in (13.5, 14.5, 15.0):
        render_still(os.path.join(folder, f'title_{t:.1f}.png'), T(t))
    print('TEST DONE')
