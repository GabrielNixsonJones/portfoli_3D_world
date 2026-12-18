import bpy
import math
import os
from mathutils import Vector, Matrix, Quaternion, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SAMURAI_BLEND = os.path.join(ROOT_DIR, "samurai_walking_textured.blend")
ANIM_DIR = os.path.join(ROOT_DIR, "animationes")
OUT_GLB = os.path.join(ROOT_DIR, "public", "models", "samurai.glb")

# Core gameplay clip aliases mapped to specific FBX files
# (Main 'Walk' comes natively from samurai_walking_textured.blend for an upright warrior stride)
GAMEPLAY_ALIASES = {
    "unarmed idle.fbx": "Idle",
    "unarmed idle looking ver. 1.fbx": "IdleLook",
    "unarmed run forward.fbx": "Run",
    "unarmed jump.fbx": "Jump",
    "unarmed jump running.fbx": "JumpRun",
    "standing taunt chest thump.fbx": "Emote",
}


def strip_travel_root_motion(action):
    """Lock horizontal Hips travel (>0.25m drift) in-place while preserving vertical bobbing/jumps and natural sway."""
    if not hasattr(action, "layers"):
        return
    for layer in action.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                for fc in cb.fcurves:
                    if 'mixamorig:Hips' in fc.data_path and fc.data_path.endswith('.location'):
                        if fc.array_index in (0, 2) and len(fc.keyframe_points) > 1:
                            vals = [kp.co[1] for kp in fc.keyframe_points]
                            if (max(vals) - min(vals)) > 0.25:
                                base_val = vals[0]
                                for kp in fc.keyframe_points:
                                    kp.co[1] = base_val
                                    kp.handle_left[1] = base_val
                                    kp.handle_right[1] = base_val
                                fc.update()


def retarget_fbx_clip(sam_arm, fbx_path, clip_name):
    """Import FBX clip and retarget via world-space constraints + bake onto sam_arm."""
    existing_objs = set(bpy.data.objects)
    existing_acts = set(bpy.data.actions)

    bpy.ops.import_scene.fbx(filepath=fbx_path)
    new_objs = [o for o in bpy.data.objects if o not in existing_objs]
    new_acts = [a for a in bpy.data.actions if a not in existing_acts]

    fbx_arm = next((o for o in new_objs if o.type == "ARMATURE"), None)
    fbx_act = next((a for a in new_acts if len(a.slots) > 0), None)
    if not fbx_arm or not fbx_act:
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        return None

    strip_travel_root_motion(fbx_act)

    fbx_arm.scale = sam_arm.scale
    fbx_arm.location = sam_arm.location
    fbx_arm.rotation_euler = sam_arm.rotation_euler
    bpy.context.view_layer.update()

    start_f = int(round(fbx_act.frame_range[0]))
    end_f = max(start_f + 1, int(round(fbx_act.frame_range[1])))

    # World-space bone rotation + Hips location constraints eliminate rest-bone roll mismatches
    for pb in sam_arm.pose.bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
        if pb.name in fbx_arm.pose.bones:
            cr = pb.constraints.new("COPY_ROTATION")
            cr.target = fbx_arm
            cr.subtarget = pb.name
            cr.target_space = "WORLD"
            cr.owner_space = "WORLD"
            if pb.name == "mixamorig:Hips":
                cl = pb.constraints.new("COPY_LOCATION")
                cl.target = fbx_arm
                cl.subtarget = pb.name
                cl.target_space = "WORLD"
                cl.owner_space = "WORLD"

    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = None

    bpy.ops.object.select_all(action="DESELECT")
    sam_arm.select_set(True)
    bpy.context.view_layer.objects.active = sam_arm

    bpy.ops.nla.bake(
        frame_start=start_f,
        frame_end=end_f,
        only_selected=False,
        visual_keying=True,
        clear_constraints=True,
        use_current_action=False,
        bake_types={"POSE"},
    )

    baked_act = sam_arm.animation_data.action
    if baked_act:
        baked_act.name = clip_name
        baked_act.use_fake_user = True
    sam_arm.animation_data.action = None

    # Clean up temporary FBX objects & unbaked FBX actions
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in new_acts:
        if a != baked_act and a.users == 0:
            bpy.data.actions.remove(a)

    return baked_act


def set_pose_bone_world_rotation(sam_arm, pb, target_world_rot3):
    """Set pose bone world orientation cleanly without altering bone scale or head position."""
    arm_rot3 = sam_arm.matrix_world.to_quaternion().to_matrix()
    local_rot4 = (arm_rot3.inverted() @ target_world_rot3).to_4x4()
    head_pos = pb.head.copy()
    local_rot4.translation = head_pos
    pb.matrix = local_rot4


def aim_rest_bone_world(rest_rot3, from_dir, to_dir, twist_euler_world=None):
    """Compute world 3x3 rotation rotating rest bone axis from_dir -> to_dir plus optional world twist."""
    q_aim = from_dir.normalized().rotation_difference(to_dir.normalized())
    rot3 = q_aim.to_matrix() @ rest_rot3
    if twist_euler_world is not None:
        rot3 = twist_euler_world.to_matrix() @ rot3
    return rot3


def apply_royal_samurai_sprint(sam_arm, run_act):
    """Preserve 100% of the organic Mixamo Run mocap while lifting only the hunched spine into a proud, upright samurai carriage."""
    if not run_act:
        return run_act

    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = run_act
    if len(run_act.slots) > 0 and hasattr(sam_arm.animation_data, "action_slot"):
        sam_arm.animation_data.action_slot = run_act.slots[0]

    start_f = int(round(run_act.frame_range[0]))
    end_f = max(start_f + 1, int(round(run_act.frame_range[1])))
    arm_rot3 = sam_arm.matrix_world.to_quaternion().to_matrix()

    # World-space additive pitch deltas (around World +X: negative lifts upright/chest open, positive lowers toward waist)
    # Every bone keeps all its original mocap swing, twist, bounce, and finger curves untouched!
    world_deltas = [
        ("mixamorig:Spine", -8.0, 0.0),
        ("mixamorig:Spine1", -15.0, 0.0),
        ("mixamorig:Spine2", -14.0, 0.0),
        ("mixamorig:Neck", -2.0, 0.0),
        ("mixamorig:Head", -3.0, 0.0),
        # Compensate arm lift from uprighted chest & widen slightly clear of sode/chest armor
        ("mixamorig:LeftArm", 11.0, -3.5),
        ("mixamorig:RightArm", 11.0, 3.5),
    ]

    # Pre-sample world orientation deltas at every frame before mutating parent chains
    target_world_rots = {}
    for f in range(start_f, end_f + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        frame_rots = {}
        for bname, pitch_deg, roll_deg in world_deltas:
            pb = sam_arm.pose.bones.get(bname)
            if not pb:
                continue
            cur_wrot = arm_rot3 @ pb.matrix.to_3x3().normalized()
            delta_w = Euler((math.radians(pitch_deg), math.radians(roll_deg), 0.0), "XYZ").to_matrix()
            frame_rots[bname] = delta_w @ cur_wrot
        target_world_rots[f] = frame_rots

    # Apply additive world orientations down the hierarchy & keyframe cleanly
    for f in range(start_f, end_f + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        frame_rots = target_world_rots[f]
        for bname, _, _ in world_deltas:
            pb = sam_arm.pose.bones.get(bname)
            if not pb or bname not in frame_rots:
                continue
            set_pose_bone_world_rotation(sam_arm, pb, frame_rots[bname])
            pb.keyframe_insert(
                data_path="rotation_quaternion" if pb.rotation_mode == "QUATERNION" else "rotation_euler",
                frame=f,
            )
            bpy.context.view_layer.update()

    sam_arm.animation_data.action = None
    return run_act


def main():
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=SAMURAI_BLEND)

    sam_arm = bpy.data.objects.get("Armature")
    mesh_obj = bpy.data.objects.get("Object_578")
    if not sam_arm or not mesh_obj:
        raise RuntimeError("Expected Armature and Object_578 in samurai_walking_textured.blend")

    # Preserve native Walk action from samurai_walking_textured.blend
    native_walk = sam_arm.animation_data.action if sam_arm.animation_data else None
    if native_walk:
        native_walk.name = "Walk"
        native_walk.use_fake_user = True
        sam_arm.animation_data.action = None

    for act in list(bpy.data.actions):
        if act != native_walk:
            bpy.data.actions.remove(act, do_unlink=True)

    # Normalize character height to 1.82m and ground feet at Z=0
    bpy.context.view_layer.update()
    verts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
    cur_h = max(v.z for v in verts) - min(v.z for v in verts)
    factor = 1.82 / max(cur_h, 1e-6)
    sam_arm.scale = (sam_arm.scale.x * factor, sam_arm.scale.y * factor, sam_arm.scale.z * factor)
    bpy.context.view_layer.update()
    verts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
    sam_arm.location.z -= min(v.z for v in verts)
    bpy.context.view_layer.update()

    # Safe decimate for crisp WebGL performance (~47k polys)
    dec = mesh_obj.modifiers.new(name="OptimizeMesh", type="DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = 0.45
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.modifier_apply(modifier=dec.name)

    # Cap textures at 1024px for fast WebP loading
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(img.size[0], 1024), min(img.size[1], 1024))

    fbx_files = sorted(f for f in os.listdir(ANIM_DIR) if f.lower().endswith(".fbx"))
    baked_actions = [native_walk] if native_walk else []

    for fname in fbx_files:
        clip_name = GAMEPLAY_ALIASES.get(fname.lower(), os.path.splitext(fname)[0])
        fbx_path = os.path.join(ANIM_DIR, fname)
        act = retarget_fbx_clip(sam_arm, fbx_path, clip_name)
        if act:
            if clip_name == "Run":
                act = apply_royal_samurai_sprint(sam_arm, act)
            baked_actions.append(act)
            print(f"[OK] Retargeted '{clip_name}' ({fname}) range={act.frame_range[:]}")

    # Push all retargeted clips to NLA tracks
    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = None
    for trk in list(sam_arm.animation_data.nla_tracks):
        sam_arm.animation_data.nla_tracks.remove(trk)

    for act in baked_actions:
        trk = sam_arm.animation_data.nla_tracks.new()
        trk.name = act.name
        start_f = int(act.frame_range[0])
        strip = trk.strips.new(act.name, start_f, act)
        strip.name = act.name

    # Set Idle rest frame before export
    idle_act = bpy.data.actions.get("Idle")
    if idle_act:
        sam_arm.animation_data.action = idle_act
        if len(idle_act.slots) > 0 and hasattr(sam_arm.animation_data, "action_slot"):
            sam_arm.animation_data.action_slot = idle_act.slots[0]
        bpy.context.scene.frame_set(int(idle_act.frame_range[0]))

    bpy.ops.object.select_all(action="DESELECT")
    sam_arm.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = sam_arm

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_mb = os.path.getsize(OUT_GLB) / (1024 * 1024)
    print(f"[DONE] Exported {OUT_GLB} ({size_mb:.2f} MB), clips={len(baked_actions)}")


if __name__ == "__main__":
    main()
