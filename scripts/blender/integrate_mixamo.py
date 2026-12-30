"""Build the runtime GLB from a Mixamo rigged FBX and local motion clips.

Run with Blender: --background --python scripts/blender/integrate_mixamo.py -- path/to/rig.fbx
"""
import bpy
import importlib.util
import os
import sys
from mathutils import Vector

root = os.getcwd()
fbx = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
if not os.path.isfile(fbx):
    raise FileNotFoundError(fbx)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes:
    raise RuntimeError("Downloaded FBX has no skinned mesh. Download with Skin enabled.")
for o in meshes:
    if not any(m.type == 'ARMATURE' for m in o.modifiers):
        raise RuntimeError("Downloaded mesh is not skinned")
arm.animation_data_clear()
for pb in arm.pose.bones:
    pb.matrix_basis.identity()
bpy.context.view_layer.update()

# Reuse the prepared material and baked UV coordinates from the upload asset.
with bpy.data.libraries.load(os.path.join(root, "scripts/blender/replacement_prepared.blend")) as (src, dst):
    dst.materials = ["Material_0"]
mat = dst.materials[0]
if not mat:
    raise RuntimeError("Prepared material missing")
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(mat)

points = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
height = max(p.z for p in points) - min(p.z for p in points)
factor = 1.82 / height
arm.scale *= factor
bpy.context.view_layer.update()
points = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
arm.location.z -= min(p.z for p in points)
bpy.context.view_layer.update()

spec = importlib.util.spec_from_file_location("old_pipeline", os.path.join(root, "scripts/blender/build_samurai.py"))
pipeline = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pipeline)

def key(name):
    return name.split(":")[-1].removeprefix("mixamorig").lower()

clips = {
    "Idle": "unarmed idle.fbx",
    "IdleLook": "unarmed idle looking ver. 1.fbx",
    "Walk": "unarmed walk forward.fbx",
    "Run": "unarmed run forward.fbx",
    "Jump": "unarmed jump.fbx",
    "JumpRun": "unarmed jump running.fbx",
    "Emote": "standing taunt chest thump.fbx",
}
actions = []
for name, filename in clips.items():
    old_objects = set(bpy.data.objects)
    old_actions = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=os.path.join(root, "animationes", filename))
    imported = set(bpy.data.objects) - old_objects
    source = next(o for o in imported if o.type == 'ARMATURE')
    action = source.animation_data.action
    if not action:
        raise RuntimeError(f"No action in {filename}")
    pipeline.strip_travel_root_motion(action)
    source.scale = arm.scale
    source.location = arm.location
    source.rotation_euler = arm.rotation_euler
    source_bones = {key(b.name): b.name for b in source.pose.bones}
    for pb in arm.pose.bones:
        target = source_bones.get(key(pb.name))
        if target:
            c = pb.constraints.new('COPY_ROTATION')
            c.target = source
            c.subtarget = target
            c.target_space = c.owner_space = 'WORLD'
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    arm.animation_data_create()
    arm.animation_data.action = None
    start, end = map(lambda x: int(round(x)), action.frame_range)
    bpy.ops.nla.bake(frame_start=start, frame_end=max(start+1, end),
        only_selected=False, visual_keying=True, clear_constraints=True,
        use_current_action=False, bake_types={'POSE'})
    baked = arm.animation_data.action
    baked.name = name
    baked.use_fake_user = True
    actions.append(baked)
    arm.animation_data.action = None
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in set(bpy.data.actions) - old_actions - {baked}:
        if a.users == 0:
            bpy.data.actions.remove(a)
    print("BAKED", name, baked.frame_range[:])

for track in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(track)
for action in actions:
    track = arm.animation_data.nla_tracks.new()
    track.name = action.name
    track.strips.new(action.name, int(action.frame_range[0]), action)
arm.animation_data.action = None
bpy.context.scene.frame_set(0)
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
out = os.path.join(root, "public/models/samurai_rigged.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True,
    export_animations=True, export_animation_mode='NLA_TRACKS',
    export_nla_strips=True, export_optimize_animation_size=True,
    export_anim_slide_to_zero=True, export_image_format='WEBP',
    export_image_quality=90, export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=16)
print("EXPORTED", out, os.path.getsize(out))
