import bpy
import math
import os
from mathutils import Vector, Matrix, Quaternion, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SAMURAI_BLEND = os.path.join(ROOT_DIR, "samurai_walking_textured.blend")
ANIM_DIR = os.path.join(ROOT_DIR, "animationes")
IDLE_FOLDARMS_GLB = os.path.join(ROOT_DIR, "idle_foldarms_loop_fit.glb")
RUNNING_FBX = os.path.join(ROOT_DIR, "Running.fbx")
OUT_GLB = os.path.join(ROOT_DIR, "public", "models", "samurai.glb")

# Core gameplay clip aliases mapped to specific FBX files
# (Main 'Walk' comes natively from samurai_walking_textured.blend; 'Idle' is procedural Sovereign King; 'Run' comes from Running.fbx)
GAMEPLAY_ALIASES = {
    "unarmed idle.fbx": "IdleAlt",
    "unarmed idle looking ver. 1.fbx": "IdleLook",
    "unarmed run forward.fbx": "RunAlt",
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


def retarget_glb_clip(sam_arm, mesh_obj, glb_path, clip_name):
    """Import a GLB clip (same Mixamo rig) and bake world-space rotations + foot-grounded Hips onto sam_arm."""
    existing_objs = set(bpy.data.objects)
    existing_acts = set(bpy.data.actions)

    bpy.ops.import_scene.gltf(filepath=glb_path)
    new_objs = [o for o in bpy.data.objects if o not in existing_objs]
    new_acts = [a for a in bpy.data.actions if a not in existing_acts]

    glb_arm = next((o for o in new_objs if o.type == "ARMATURE"), None)
    glb_act = next((a for a in new_acts if len(a.slots) > 0), None)
    if not glb_arm or not glb_act:
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        return None

    # Match GLB armature skeleton height cleanly to normalized sam_arm while keeping GLB's native Z-up orientation
    sam_rest_hips_z = (sam_arm.matrix_world @ sam_arm.data.bones["mixamorig:Hips"].head_local).z
    glb_rest_hips_z = (glb_arm.matrix_world @ glb_arm.data.bones["mixamorig:Hips"].head_local).z
    if glb_rest_hips_z > 1e-4:
        ratio = sam_rest_hips_z / glb_rest_hips_z
        glb_arm.scale = (glb_arm.scale.x * ratio, glb_arm.scale.y * ratio, glb_arm.scale.z * ratio)
        glb_arm.location.z *= ratio
    bpy.context.view_layer.update()

    if not glb_arm.animation_data:
        glb_arm.animation_data_create()
    glb_arm.animation_data.action = glb_act
    if len(glb_act.slots) > 0 and hasattr(glb_arm.animation_data, "action_slot"):
        glb_arm.animation_data.action_slot = glb_act.slots[0]

    start_f = int(round(glb_act.frame_range[0]))
    end_f = max(start_f + 1, int(round(glb_act.frame_range[1])))

    for pb in sam_arm.pose.bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
        if pb.name in glb_arm.pose.bones:
            cr = pb.constraints.new("COPY_ROTATION")
            cr.target = glb_arm
            cr.subtarget = pb.name
            cr.target_space = "WORLD"
            cr.owner_space = "WORLD"
            if pb.name == "mixamorig:Hips":
                cl = pb.constraints.new("COPY_LOCATION")
                cl.target = glb_arm
                cl.subtarget = pb.name
                cl.target_space = "WORLD"
                cl.owner_space = "WORLD"

    # Ground deformed samurai sandals cleanly to Z=0 at frame 0 before baking
    bpy.context.scene.frame_set(start_f)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_mesh = mesh_obj.evaluated_get(depsgraph)
    tmp_mesh = eval_mesh.to_mesh()
    min_z = min((mesh_obj.matrix_world @ v.co).z for v in tmp_mesh.vertices)
    eval_mesh.to_mesh_clear()
    glb_arm.location.z -= min_z
    bpy.context.view_layer.update()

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

    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in new_acts:
        if a != baked_act and a.users == 0:
            bpy.data.actions.remove(a)

    return baked_act


def apply_armored_foldarms_clearance(sam_arm, idle_act):
    """Adjust folded-arms Idle so the gauntlets clear the thick crimson samurai breastplate naturally while keeping full breathing motion."""
    if not idle_act:
        return idle_act

    # Capture REST world orientations (where sode shoulder plates drape 100% naturally!)
    sam_arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    arm_rot3 = sam_arm.matrix_world.to_quaternion().to_matrix()
    rest_wrots = {pb.name: (arm_rot3 @ pb.matrix.to_3x3().normalized()) for pb in sam_arm.pose.bones}
    spine2_rest_inv = rest_wrots["mixamorig:Spine2"].transposed()

    sam_arm.data.pose_position = "POSE"
    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = idle_act
    if len(idle_act.slots) > 0 and hasattr(sam_arm.animation_data, "action_slot"):
        sam_arm.animation_data.action_slot = idle_act.slots[0]

    start_f = int(round(idle_act.frame_range[0]))
    end_f = max(start_f + 1, int(round(idle_act.frame_range[1])))
    span = max(1, end_f - start_f)

    # Verified armor-clearing folded-arms directions in samurai world frame (+X left, -Y forward, +Z up)
    arm_specs = [
        ("mixamorig:LeftShoulder",  Vector((0.96, -0.20, -0.18)),   0.0),
        ("mixamorig:RightShoulder", Vector((-0.96, -0.20, -0.18)),  0.0),
        ("mixamorig:LeftArm",       Vector((0.30, -0.70, -0.65)), -10.0),
        ("mixamorig:RightArm",      Vector((-0.30, -0.76, -0.58)), 10.0),
        ("mixamorig:RightForeArm",  Vector((0.91, -0.36, 0.20)),   22.0),
        ("mixamorig:LeftForeArm",   Vector((-0.94, -0.26, -0.14)), -22.0),
        ("mixamorig:RightHand",     Vector((0.94, 0.14, 0.16)),    10.0),
        ("mixamorig:LeftHand",      Vector((-0.94, 0.14, -0.12)), -10.0),
    ]

    for f in range(start_f, end_f + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()

        # Ride smoothly on Spine2's live mocap breathing & torso sway for a 100% seamless organic loop
        spine2_pb = sam_arm.pose.bones.get("mixamorig:Spine2")
        spine_delta3 = Matrix.Identity(3)
        if spine2_pb:
            s_wrot = arm_rot3 @ spine2_pb.matrix.to_3x3().normalized()
            spine_delta3 = s_wrot @ spine2_rest_inv

        breath = math.sin(2.0 * math.pi * ((f - start_f) / span)) * 0.016

        for bname, base_dir, roll_deg in arm_specs:
            pb = sam_arm.pose.bones.get(bname)
            if not pb or bname not in rest_wrots:
                continue
            target_dir = (spine_delta3 @ base_dir).normalized()
            if "ForeArm" in bname:
                target_dir = (target_dir + Vector((0.0, 0.0, breath))).normalized()
            rest_rot3 = rest_wrots[bname]
            rest_y = (rest_rot3 @ Vector((0, 1, 0))).normalized()
            q_aim = rest_y.rotation_difference(target_dir)
            wrot3 = q_aim.to_matrix() @ rest_rot3
            if abs(roll_deg) > 1e-4:
                wrot3 = wrot3 @ Matrix.Rotation(math.radians(roll_deg), 3, "Y")
            set_pose_bone_world_rotation(sam_arm, pb, wrot3)
            pb.keyframe_insert(
                data_path="rotation_quaternion" if pb.rotation_mode == "QUATERNION" else "rotation_euler",
                frame=f,
            )
            bpy.context.view_layer.update()

    sam_arm.animation_data.action = None
    return idle_act


def build_majestic_king_idle(sam_arm, mesh_obj, clip_name="Idle", num_frames=144):
    """Create a commanding, mysterious 4.8s (144-frame @ 30fps) seamless Sovereign King crossed-arms Idle loop."""
    sam_arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    arm_rot3 = sam_arm.matrix_world.to_quaternion().to_matrix()
    arm_mat3_inv = sam_arm.matrix_world.to_3x3().inverted()
    rest_wrots = {pb.name: (arm_rot3 @ pb.matrix.to_3x3().normalized()) for pb in sam_arm.pose.bones}
    hips_rest_inv = sam_arm.data.bones["mixamorig:Hips"].matrix_local.to_3x3().inverted()

    sam_arm.data.pose_position = "POSE"
    for pb in sam_arm.pose.bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
        pb.matrix_basis = Matrix.Identity(4)

    act = bpy.data.actions.new(name=clip_name)
    act.use_fake_user = True
    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = act

    def aim_from_rest(pb, target_dir, roll_deg=0.0):
        rest_r = rest_wrots[pb.name]
        rest_y = (rest_r @ Vector((0, 1, 0))).normalized()
        q_aim = rest_y.rotation_difference(target_dir.normalized())
        wrot3 = q_aim.to_matrix() @ rest_r
        if abs(roll_deg) > 1e-4:
            wrot3 = wrot3 @ Matrix.Rotation(math.radians(roll_deg), 3, "Y")
        set_pose_bone_world_rotation(sam_arm, pb, wrot3)

    def rot_from_rest(pb, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
        delta3 = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), "XYZ").to_matrix()
        set_pose_bone_world_rotation(sam_arm, pb, delta3 @ rest_wrots[pb.name])

    def set_fingers(side, c1, c2, c3):
        for finger, mult in (("Index", 0.88), ("Middle", 1.0), ("Ring", 1.08), ("Pinky", 1.15)):
            for idx, deg in ((1, c1), (2, c2), (3, c3)):
                pb = sam_arm.pose.bones.get(f"mixamorig:{side}Hand{finger}{idx}")
                if not pb:
                    continue
                pb.rotation_mode = "QUATERNION"
                pb.rotation_quaternion = Euler((math.radians(deg * mult), 0.0, 0.0), "XYZ").to_quaternion()
        for idx, (rx, ry, rz) in (
            (1, (18.0, 0.0, -20.0 if side == "Left" else 20.0)),
            (2, (24.0, 0.0, 0.0)),
            (3, (16.0, 0.0, 0.0)),
        ):
            pb = sam_arm.pose.bones.get(f"mixamorig:{side}HandThumb{idx}")
            if pb:
                pb.rotation_mode = "QUATERNION"
                pb.rotation_quaternion = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ").to_quaternion()

    # Sample every 3rd frame (48 clean Bezier-smoothed keys across 144 frames) for silky organic interpolation
    key_frames = list(range(0, num_frames + 1, 3))
    base_min_z = None

    for f in key_frames:
        t = f / float(num_frames)
        theta = 2.0 * math.pi * t

        # 1. Slow, commanding 4.8s breath cycle + lagged arm inertia + mysterious subtle gaze survey
        breath = math.sin(theta)
        breath_lag = math.sin(theta - 0.35)
        sway = math.sin(theta - 0.75)
        # Calm, deliberate sovereign head survey with lingering stillness
        survey_yaw = 4.6 * math.sin(theta) + 1.8 * math.sin(2.0 * theta - 0.7)
        survey_tilt = 1.35 * math.sin(theta + 0.5)
        survey_pitch = 0.9 * math.cos(theta)

        for pb in sam_arm.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)

        # Grounded imperial contrapposto hips & strong planted royal legs
        hips_pb = sam_arm.pose.bones["mixamorig:Hips"]
        rot_from_rest(hips_pb, rx_deg=1.5 + 0.35 * breath, ry_deg=-2.0 + 0.55 * sway, rz_deg=7.0 + 0.9 * sway)
        bpy.context.view_layer.update()

        aim_from_rest(sam_arm.pose.bones["mixamorig:LeftUpLeg"],  Vector((0.14, -0.14, -0.98)), roll_deg=12.0)
        bpy.context.view_layer.update()
        aim_from_rest(sam_arm.pose.bones["mixamorig:LeftLeg"],    Vector((0.08, -0.04, -0.99)), roll_deg=12.0)
        bpy.context.view_layer.update()
        rot_from_rest(sam_arm.pose.bones["mixamorig:LeftFoot"],   rx_deg=0.0, ry_deg=0.0, rz_deg=14.0)
        bpy.context.view_layer.update()

        aim_from_rest(sam_arm.pose.bones["mixamorig:RightUpLeg"], Vector((-0.16, 0.08, -0.98)), roll_deg=-10.0)
        bpy.context.view_layer.update()
        aim_from_rest(sam_arm.pose.bones["mixamorig:RightLeg"],   Vector((-0.09, 0.06, -0.99)), roll_deg=-10.0)
        bpy.context.view_layer.update()
        rot_from_rest(sam_arm.pose.bones["mixamorig:RightFoot"],  rx_deg=0.0, ry_deg=0.0, rz_deg=-12.0)
        bpy.context.view_layer.update()

        # Tall sovereign spine expanding slowly on inhale
        rot_from_rest(sam_arm.pose.bones["mixamorig:Spine"],  rx_deg=-2.5 - 1.1 * breath, ry_deg=1.5 - 0.35 * sway, rz_deg=5.0 + 0.6 * sway)
        bpy.context.view_layer.update()
        rot_from_rest(sam_arm.pose.bones["mixamorig:Spine1"], rx_deg=-4.0 - 1.5 * breath, ry_deg=1.0 - 0.25 * sway, rz_deg=3.5 + 0.4 * sway)
        bpy.context.view_layer.update()
        rot_from_rest(sam_arm.pose.bones["mixamorig:Spine2"], rx_deg=-3.5 - 1.3 * breath, ry_deg=0.0, rz_deg=2.0 + 0.3 * sway)
        bpy.context.view_layer.update()

        # Mysterious poised kabuto gaze surveying the twilight realm
        rot_from_rest(sam_arm.pose.bones["mixamorig:Neck"], rx_deg=-1.0 + 0.4 * breath, ry_deg=0.45 * survey_tilt, rz_deg=-1.5 + 0.38 * survey_yaw)
        bpy.context.view_layer.update()
        rot_from_rest(sam_arm.pose.bones["mixamorig:Head"], rx_deg=-2.5 + survey_pitch, ry_deg=-2.0 + survey_tilt, rz_deg=-3.0 + survey_yaw)
        bpy.context.view_layer.update()

        # Proud squared shoulders + natural draped crimson sode + armor-clear crossed gauntlets rising on breath
        sh_lift = 0.028 * breath
        arm_lift = 0.024 * breath_lag
        arm_specs = [
            ("mixamorig:LeftShoulder",  Vector((0.97, -0.18, -0.14 + sh_lift)),   0.0),
            ("mixamorig:RightShoulder", Vector((-0.97, -0.18, -0.14 + sh_lift)),  0.0),
            ("mixamorig:LeftArm",       Vector((0.28, -0.68 - 0.015 * breath_lag, -0.68 + arm_lift)), -12.0),
            ("mixamorig:RightArm",      Vector((-0.28, -0.74 - 0.015 * breath_lag, -0.61 + arm_lift)), 12.0),
            ("mixamorig:RightForeArm",  Vector((0.92, -0.34, 0.16 + 0.02 * breath_lag)), -78.0),
            ("mixamorig:LeftForeArm",   Vector((-0.94, -0.26, -0.12 + 0.02 * breath_lag)), 78.0),
            ("mixamorig:RightHand",     Vector((0.90, 0.24, 0.08 + 0.012 * breath_lag)), -95.0),
            ("mixamorig:LeftHand",      Vector((-0.90, 0.24, -0.08 + 0.012 * breath_lag)), 95.0),
        ]
        for bname, tdir, rdeg in arm_specs:
            pb = sam_arm.pose.bones.get(bname)
            if pb:
                aim_from_rest(pb, tdir, rdeg)
                bpy.context.view_layer.update()

        grip_mod = 2.8 * breath_lag
        set_fingers("Left",  32.0 + grip_mod, 42.0 + grip_mod, 24.0 + grip_mod * 0.6)
        set_fingers("Right", 32.0 + grip_mod, 42.0 + grip_mod, 24.0 + grip_mod * 0.6)
        bpy.context.view_layer.update()

        # Ground sandals cleanly at Z = 0 once from frame 0, plus whisper-subtle vertical breath poise
        if base_min_z is None:
            dg = bpy.context.evaluated_depsgraph_get()
            ev = mesh_obj.evaluated_get(dg)
            tm = ev.to_mesh()
            base_min_z = min((mesh_obj.matrix_world @ v.co).z for v in tm.vertices)
            ev.to_mesh_clear()

        world_hips_shift = Vector((0.004 * sway, 0.0, -base_min_z + 0.002 * breath))
        hips_pb.location = hips_rest_inv @ (arm_mat3_inv @ world_hips_shift)
        bpy.context.view_layer.update()

        for pb in sam_arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
            if pb.name == "mixamorig:Hips":
                pb.keyframe_insert(data_path="location", frame=f)

    # Set smooth AUTO_CLAMPED Bezier handles for liquid-smooth looping
    if hasattr(act, "layers"):
        for layer in act.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = "BEZIER"
                            kp.handle_left_type = "AUTO_CLAMPED"
                            kp.handle_right_type = "AUTO_CLAMPED"
                        fc.update()

    sam_arm.animation_data.action = None
    return act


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


def apply_cyan_eye_glow_material(mesh_obj):
    """Assign a dedicated bright emissive cyan-blue material to the samurai's angular eye lenses."""
    import numpy as np

    face_mat = bpy.data.materials.get("MI_1034505_Equip_01")
    if not face_mat or not face_mat.use_nodes or not face_mat.node_tree:
        return
    try:
        face_idx = list(mesh_obj.data.materials).index(face_mat)
    except ValueError:
        return

    tex_node = next((n for n in face_mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
    if not tex_node or not tex_node.image:
        return

    img = tex_node.image
    w, h = img.size
    if w == 0 or h == 0:
        return
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    uv_layer = mesh_obj.data.uv_layers.active.data if mesh_obj.data.uv_layers.active else None
    if not uv_layer:
        return

    # Find exact eye-lens polygons on the helmet faceplate (high-cyan UV pixels on front face above Z=1.50)
    eye_polys = []
    for p in mesh_obj.data.polygons:
        if p.material_index != face_idx:
            continue
        c_world = mesh_obj.matrix_world @ p.center
        if c_world.z < 1.50 or c_world.z > 1.66 or c_world.y > -0.04 or abs(c_world.x) > 0.085:
            continue
        uvs = [uv_layer[li].uv for li in p.loop_indices]
        u = (sum(uv.x for uv in uvs) / len(uvs)) % 1.0
        v = (sum(uv.y for uv in uvs) / len(uvs)) % 1.0
        r, g, b, _ = px[min(h - 1, int(v * h)), min(w - 1, int(u * w))]
        if b > r + 0.10 and g > r + 0.06:
            eye_polys.append(p)

    if not eye_polys:
        print("[WARN] No cyan eye polygons detected on MI_1034505_Equip_01")
        return

    eye_mat = bpy.data.materials.get("SamuraiEyesCyanGlow")
    if not eye_mat:
        eye_mat = bpy.data.materials.new(name="SamuraiEyesCyanGlow")
        eye_mat.use_nodes = True
        nt = eye_mat.node_tree
        nt.nodes.clear()
        out_n = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.18, 0.96, 1.0, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.08
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (0.04, 0.88, 1.0, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 4.2
        nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

    mesh_obj.data.materials.append(eye_mat)
    eye_mat_idx = len(mesh_obj.data.materials) - 1
    for p in eye_polys:
        p.material_index = eye_mat_idx
    print(f"[OK] Assigned SamuraiEyesCyanGlow to {len(eye_polys)} eye lens polygons")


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

    # Give the samurai's angular helmet eyes a dedicated luminous cyan-blue emissive material
    apply_cyan_eye_glow_material(mesh_obj)

    # Cap textures at 1024px for fast WebP loading
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(img.size[0], 1024), min(img.size[1], 1024))

    fbx_files = sorted(f for f in os.listdir(ANIM_DIR) if f.lower().endswith(".fbx"))
    baked_actions = [native_walk] if native_walk else []

    # Custom procedural Majestic Sovereign King crossed-arms Idle (144 frames / 4.8s seamless loop)
    king_idle = build_majestic_king_idle(sam_arm, mesh_obj, clip_name="Idle", num_frames=144)
    if king_idle:
        baked_actions.append(king_idle)
        print(f"[OK] Built procedural 'Idle' (Majestic Sovereign King) range={king_idle.frame_range[:]}")

    if os.path.exists(IDLE_FOLDARMS_GLB):
        fold_idle = retarget_glb_clip(sam_arm, mesh_obj, IDLE_FOLDARMS_GLB, "IdleFoldAlt")
        if fold_idle:
            fold_idle = apply_armored_foldarms_clearance(sam_arm, fold_idle)
            baked_actions.append(fold_idle)
            print(f"[OK] Retargeted & armor-fitted GLB 'IdleFoldAlt' ({os.path.basename(IDLE_FOLDARMS_GLB)}) range={fold_idle.frame_range[:]}")

    if os.path.exists(RUNNING_FBX):
        custom_run = retarget_fbx_clip(sam_arm, RUNNING_FBX, "Run")
        if custom_run:
            baked_actions.append(custom_run)
            print(f"[OK] Retargeted 'Run' ({os.path.basename(RUNNING_FBX)}) range={custom_run.frame_range[:]}")

    for fname in fbx_files:
        clip_name = GAMEPLAY_ALIASES.get(fname.lower(), os.path.splitext(fname)[0])
        fbx_path = os.path.join(ANIM_DIR, fname)
        act = retarget_fbx_clip(sam_arm, fbx_path, clip_name)
        if act:
            if clip_name == "RunAlt":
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
