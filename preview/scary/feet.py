import bpy
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="speedster_scary.glb")
sc=bpy.context.scene
for f in (1,8,20,44,70,97):
    sc.frame_set(f)
    dg=bpy.context.evaluated_depsgraph_get()
    r=[]
    for n in ('FootL','FootR'):
        o=bpy.data.objects[n].evaluated_get(dg)
        r.append(round(min((o.matrix_world@v.co).z for v in o.data.vertices),2))
    print("FEET",f,r, round(bpy.data.objects['Speedster'].matrix_world.translation.z,2))
