import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="../model/speedster_v2.glb")
for o in bpy.data.objects:
    print("OBJ", o.name, o.type, o.parent.name if o.parent else None, o.rotation_mode, tuple(round(x,2) for x in o.location), tuple(round(x,2) for x in o.rotation_quaternion) if o.rotation_mode=='QUATERNION' else tuple(round(x,2) for x in o.rotation_euler), tuple(round(x,2) for x in o.scale))
