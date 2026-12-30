import bpy
import os
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="public/models/samurai_rigged.glb")
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
arm.animation_data_create()
for t in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(t)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.show_cavity = True
bpy.ops.object.camera_add(location=(2.3,-5,1.7))
cam = bpy.context.object
cam.rotation_euler = (Vector((0,0,.91))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.5
scene.camera = cam
scene.render.resolution_x = 500
scene.render.resolution_y = 600
scene.render.resolution_percentage = 100
for name in ('Idle','Walk','Run'):
    act = bpy.data.actions.get(name) or next((a for a in bpy.data.actions if a.name.startswith(name)), None)
    if not act:
        print("MISSING", name, [a.name for a in bpy.data.actions])
        continue
    arm.animation_data.action = act
    if act.slots:
        arm.animation_data.action_slot = act.slots[0]
    scene.frame_set(1)
    scene.render.filepath = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preview_"+name+".png")
    bpy.ops.render.render(write_still=True)
