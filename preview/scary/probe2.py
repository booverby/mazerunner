import bpy
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="../model/speedster_v2.glb")
for o in bpy.data.objects:
    if o.type!='MESH': continue
    ws=[o.matrix_world@v.co for v in o.data.vertices]
    lo=[round(min(w[i] for w in ws),2) for i in range(3)]; hi=[round(max(w[i] for w in ws),2) for i in range(3)]
    print("P",o.name,len(o.data.vertices),len(o.data.polygons),lo,hi,[a.name for a in o.data.color_attributes],[m.name for m in o.data.materials])
