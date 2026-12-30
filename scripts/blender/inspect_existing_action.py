import bpy
import os
import sys

source = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
for obj in bpy.context.scene.objects:
    if obj.type == 'ARMATURE':
        print("ARMATURE", obj.name, len(obj.data.bones))
for action in bpy.data.actions:
    print("ACTION", action.name, tuple(action.frame_range),
          [(s.identifier, s.target_id_type) for s in action.slots])
