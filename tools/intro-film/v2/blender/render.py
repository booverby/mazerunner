# Renders a saved scene to numbered frames named by intro frame number (f00255.png ...).
# Blender -b cave.blend --python render.py -- <out_folder> [percent] [samples] [step]
import bpy, os, sys

args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]
percent = int(args[1]) if len(args) > 1 else 100
samples = int(args[2]) if len(args) > 2 else 64
step = int(args[3]) if len(args) > 3 else 1
sc = bpy.context.scene
sc.render.resolution_percentage = percent
sc.eevee.taa_render_samples = samples
sc.render.image_settings.file_format = 'PNG'
os.makedirs(out, exist_ok=True)
for f in range(sc.frame_start, sc.frame_end + 1, step):
    sc.frame_set(f)
    sc.render.filepath = os.path.join(out, f'f{f:05d}.png')
    bpy.ops.render.render(write_still=True)
print('RENDERED', sc.frame_start, sc.frame_end)
