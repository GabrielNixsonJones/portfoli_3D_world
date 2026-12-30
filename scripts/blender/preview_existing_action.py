import bpy
import os
import sys
from mathutils import Vector

source, output = sys.argv[sys.argv.index("--") + 1:]
os.makedirs(output, exist_ok=True)
frames_dir = os.path.join(output, "frames")
os.makedirs(frames_dir, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
arm = bpy.data.objects["SmartRigArmature"]
action = bpy.data.actions["Kabuki - Normal Attack Combo"]
# Restore the imported action's object slots without changing keyframes.
for slot in action.slots:
    obj = bpy.data.objects.get(slot.identifier.removeprefix("OB"))
    if obj and slot.target_id_type == 'OBJECT':
        anim = obj.animation_data_create()
        for track in anim.nla_tracks:
            track.mute = True
        anim.action = action
        anim.action_slot = slot

scene = bpy.context.scene
start, end = map(float, action.frame_range)
scene.frame_start = int(start)
scene.frame_end = int(round(end))
scene.render.fps = 24
scene.render.fps_base = 1
meshes = [o for o in scene.objects if o.type == 'MESH']
points = []
for frame in range(scene.frame_start, scene.frame_end + 1, 8):
    scene.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    for obj in meshes:
        ev = obj.evaluated_get(dg)
        points.extend(ev.matrix_world @ Vector(c) for c in ev.bound_box)
lo = Vector(tuple(min(p[i] for p in points) for i in range(3)))
hi = Vector(tuple(max(p[i] for p in points) for i in range(3)))
center = (lo + hi) / 2
extent = max(hi.z-lo.z, hi.x-lo.x, hi.y-lo.y)
bpy.ops.object.camera_add(location=center + Vector((1.1,-2.5,0.65))*extent)
cam = bpy.context.object
cam.rotation_euler = (center-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = extent * 1.5
scene.camera = cam
for offset, power in [((1,-2,2), 900), ((-2,-1,1), 500), ((0,2,2), 700)]:
    bpy.ops.object.light_add(type='AREA', location=center+Vector(offset)*extent)
    light = bpy.context.object
    light.data.energy = power * extent**2
    light.data.shape = 'DISK'
    light.data.size = extent * 1.5
    light.rotation_euler = (center-light.location).to_track_quat('-Z','Y').to_euler()
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'TEXTURE'
scene.display.shading.show_cavity = True
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
for frame in range(scene.frame_start, scene.frame_end + 1):
    scene.frame_set(frame)
    scene.render.filepath = os.path.join(frames_dir, f"{frame:04d}.png")
    bpy.ops.render.render(write_still=True)
print("PREVIEW", scene.frame_start, scene.frame_end, "fps", scene.render.fps)
print("BOUNDS", tuple(lo), tuple(hi))
