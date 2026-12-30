"""
Samurai Yoroi Armor Articulated Rigging, Strict Rigid Skinning,
Damped Spring-Damper Secondary Motion & Visual Baking Pipeline (Blender 5.0).

Workflow:
  1. Loads `public/models/samurai.glb` (preserving all 51 animations, scale, eye glow & textures).
  2. Separates and classifies all connected mesh islands of `Object_578` by material & 3D spatial bounds:
       - Helmet dome/mask/crest/eyes -> 100% `mixamorig:Head`
       - Chest cuirass (do) & emblem -> 100% `mixamorig:Spine2`
       - Shin guards (suneate)       -> 100% `mixamorig:LeftLeg` / `mixamorig:RightLeg`
       - Hanging articulated chains  -> 20 armor bones:
           * Left/Right Sode (3 bones each, parented to LeftShoulder / RightShoulder)
           * Front/Back/Left/Right Kusazuri & Haidate (3 bones each, parented to Hips)
           * Rear Shikoro neck guard (2 bones, parented to Head)
  3. Clears soft falloff weights on every classified rigid plate island and assigns 100.0% weight (1.0)
     to its single corresponding bone so plates stay 100% rigid and articulate only at laced joints.
  4. Aligns every armor bone frame cleanly (+Y down flap, +Z outward normal, +X hinge axis so +rot_x = outward flare)
     and attaches `LIMIT_ROTATION` constraints in LOCAL space.
  5. Runs damped spring-damper secondary motion + body/arm/thigh capsule clearance push across every action
     (with seamless pre-roll warmup for looping clips), then runs `bpy.ops.nla.bake` with
     `visual_keying=True`, `clear_constraints=True`, `only_selected=True`.
  6. Audits every baked frame against local angle limits, prints a detailed report, and exports to `.glb`.
"""

import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
IN_GLB = os.path.join(ROOT_DIR, "public", "models", "samurai.glb")
OUT_GLB = os.path.join(ROOT_DIR, "public", "models", "samurai.glb")

# Local-space rotation limits (degrees):
#   local +X rotation = outward flare away from body (min_x negative = inward swing, strictly clamped 0..5 deg)
#   local +Y rotation = twist along flap centerline axis (strictly clamped +/- 8 deg)
#   local +Z rotation = lateral side sway across hinge
ARMOR_CHAIN_SPECS = {
    "Sode_L": {
        "parent": "mixamorig:LeftShoulder",
        "outward": Vector((0.86, 0.04, 0.50)).normalized(),
        "limits_deg": {"inward": 3.0, "outward": 36.0, "twist": 8.0, "sway": 7.0},
        "spring": {"k": 72.0, "damping": 11.0, "inertia": 0.85, "gravity": 0.30},
        "capsules": ("arm_L",),
    },
    "Sode_R": {
        "parent": "mixamorig:RightShoulder",
        "outward": Vector((-0.86, 0.04, 0.50)).normalized(),
        "limits_deg": {"inward": 3.0, "outward": 36.0, "twist": 8.0, "sway": 7.0},
        "spring": {"k": 72.0, "damping": 11.0, "inertia": 0.85, "gravity": 0.30},
        "capsules": ("arm_R",),
    },
    "Kusazuri_F": {
        "parent": "mixamorig:Hips",
        "outward": Vector((0.0, -0.96, 0.28)).normalized(),
        "limits_deg": {"inward": 2.0, "outward": 38.0, "twist": 8.0, "sway": 6.0},
        "spring": {"k": 64.0, "damping": 10.2, "inertia": 0.95, "gravity": 0.38},
        "capsules": ("thigh_L", "thigh_R"),
    },
    "Kusazuri_B": {
        "parent": "mixamorig:Hips",
        "outward": Vector((0.0, 0.96, 0.28)).normalized(),
        "limits_deg": {"inward": 2.0, "outward": 34.0, "twist": 8.0, "sway": 6.0},
        "spring": {"k": 64.0, "damping": 10.2, "inertia": 0.92, "gravity": 0.38},
        "capsules": ("thigh_L", "thigh_R"),
    },
    "Kusazuri_L": {
        "parent": "mixamorig:Hips",
        "outward": Vector((0.96, -0.08, 0.26)).normalized(),
        "limits_deg": {"inward": 2.0, "outward": 36.0, "twist": 8.0, "sway": 6.0},
        "spring": {"k": 66.0, "damping": 10.4, "inertia": 0.92, "gravity": 0.36},
        "capsules": ("thigh_L",),
    },
    "Kusazuri_R": {
        "parent": "mixamorig:Hips",
        "outward": Vector((-0.96, -0.08, 0.26)).normalized(),
        "limits_deg": {"inward": 2.0, "outward": 36.0, "twist": 8.0, "sway": 6.0},
        "spring": {"k": 66.0, "damping": 10.4, "inertia": 0.92, "gravity": 0.36},
        "capsules": ("thigh_R",),
    },
    "Shikoro": {
        "parent": "mixamorig:Head",
        "outward": Vector((0.0, 0.92, 0.39)).normalized(),
        "limits_deg": {"inward": 4.0, "outward": 26.0, "twist": 6.0, "sway": 6.0},
        "spring": {"k": 84.0, "damping": 12.0, "inertia": 0.78, "gravity": 0.26},
        "capsules": ("upper_back",),
    },
}

# Graduated outward flare multiplier down each 3-bone laced plate chain (prevents excessive cumulative curl or plate gapping)
TIER_OUTWARD_MULT = (1.0, 0.38, 0.26)
TIER_TWIST_MULT = (1.0, 0.75, 0.60)

LOOPING_KEYWORDS = ("idle", "walk", "run", "crouch", "block idle")


def clamp(val, lo, hi):
    return lo if val < lo else (hi if val > hi else val)


def extract_mesh_islands(mesh_obj):
    """Find all connected vertex islands in `mesh_obj` with world-space centroids, bounds & dominant material."""
    me = mesh_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    visited = [False] * len(bm.verts)
    islands = []
    mw = mesh_obj.matrix_world

    for v in bm.verts:
        if visited[v.index]:
            continue
        stack = [v]
        visited[v.index] = True
        comp = []
        mat_counts = {}
        while stack:
            cur = stack.pop()
            comp.append(cur.index)
            for f in cur.link_faces:
                mn = me.materials[f.material_index].name if f.material_index < len(me.materials) and me.materials[f.material_index] else "None"
                mat_counts[mn] = mat_counts.get(mn, 0) + 1
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if not visited[ov.index]:
                    visited[ov.index] = True
                    stack.append(ov)

        dom_mat = max(mat_counts.items(), key=lambda kv: kv[1])[0] if mat_counts else "None"
        pts = [mw @ me.vertices[vi].co for vi in comp]
        xs = [p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        islands.append({
            "verts": comp,
            "mat": dom_mat,
            "ctr": Vector((sum(xs) / len(xs), sum(ys) / len(ys), sum(zs) / len(zs))),
            "min": Vector((min(xs), min(ys), min(zs))),
            "max": Vector((max(xs), max(ys), max(zs))),
        })

    bm.free()
    return islands


def classify_islands(islands):
    """
    Classify every armor plate island into either:
      - Fixed rigid bone: `mixamorig:Head`, `mixamorig:Spine2`, `mixamorig:LeftLeg`, `mixamorig:RightLeg`, `mixamorig:Hips`
      - Articulated hanging chain: `Sode_L`, `Sode_R`, `Kusazuri_F`, `Kusazuri_B`, `Kusazuri_L`, `Kusazuri_R`, `Shikoro`
      - `None` (soft cloth sleeves `Equip_05`, hakama trousers `Equip_07`, forearms/hands `Equip_10`, sandals `Equip_08` Z<0.16)
    """
    rigid_map = {}   # bone_name -> list[island]
    chain_map = {k: [] for k in ARMOR_CHAIN_SPECS}

    for isl in islands:
        mat = isl["mat"]
        cx, cy, cz = isl["ctr"]

        # 1. Helmet (Kabuto) + Glowing Eyes + Rear Neck Guard (Shikoro)
        if mat == "SamuraiEyesCyanGlow":
            rigid_map.setdefault("mixamorig:Head", []).append(isl)
            continue

        if mat == "MI_1034505_Equip_01":
            if cy > 0.042 and cz < 1.612:
                chain_map["Shikoro"].append(isl)
            else:
                rigid_map.setdefault("mixamorig:Head", []).append(isl)
            continue

        if mat == "MI_1034505_Equip_02":
            # Helmet Maedate crest, Fukigaeshi side wings, chin mask straps -> rigid Head (except lowest throat cord < 1.465)
            if cz >= 1.465:
                rigid_map.setdefault("mixamorig:Head", []).append(isl)
            else:
                rigid_map.setdefault("mixamorig:Neck", []).append(isl)
            continue

        # 2. Chest Cuirass (Do) + Center Emblem
        if mat == "MI_1034505_Equip_09":
            rigid_map.setdefault("mixamorig:Spine2", []).append(isl)
            continue

        if mat == "MI_1034505_Equip_03":
            # Neck collar rings above 1.49 stay on Neck; rigid chest/back cuirass 100% on Spine2
            if cz > 1.492:
                rigid_map.setdefault("mixamorig:Neck", []).append(isl)
            elif cz >= 1.135:
                rigid_map.setdefault("mixamorig:Spine2", []).append(isl)
            else:
                # Lower abdominal rim right at waist seam
                rigid_map.setdefault("mixamorig:Spine", []).append(isl)
            continue

        # 3. Shoulder Guards (Sode) + Torso Shoulder Knots / Upper Backplate
        if mat == "MI_1034505_Equip_04":
            if cx > 0.212:
                chain_map["Sode_L"].append(isl)
            elif cx < -0.212:
                chain_map["Sode_R"].append(isl)
            else:
                # Chest cords, shoulder-tie knots & upper back carapace -> rigid chest Spine2
                rigid_map.setdefault("mixamorig:Spine2", []).append(isl)
            continue

        # 4. Hip Tassets (Kusazuri) & Side Thigh Guards (Haidate) + Right-Hip Wakizashi Hilt
        if mat == "MI_1034505_Equip_06":
            # Wakizashi/tanto hilt protruding at right waist above tasset top hinge
            if cx <= -0.105 and cz > 1.072:
                rigid_map.setdefault("mixamorig:Hips", []).append(isl)
            elif abs(cx) < 0.115 and cy < -0.04:
                chain_map["Kusazuri_F"].append(isl)
            elif abs(cx) < 0.125 and cy > 0.03:
                chain_map["Kusazuri_B"].append(isl)
            elif cx >= 0.115:
                chain_map["Kusazuri_L"].append(isl)
            elif cx <= -0.115:
                chain_map["Kusazuri_R"].append(isl)
            else:
                rigid_map.setdefault("mixamorig:Hips", []).append(isl)
            continue

        # 5. Shin Guards (Suneate) — strictly rigid on calf bones (keep ankles/sandals Z<0.165 & upper knee caps Z>0.555 natural)
        if mat == "MI_1034505_Equip_08":
            if 0.165 <= cz <= 0.555:
                bone = "mixamorig:LeftLeg" if cx >= 0.0 else "mixamorig:RightLeg"
                rigid_map.setdefault(bone, []).append(isl)
            continue

    return rigid_map, chain_map


def compute_chain_geometry(chain_name, islands, num_bones):
    """
    Partition a hanging flap's plate islands into `num_bones` ordered vertical tiers (top hinge -> bottom edge)
    and compute centerline joint positions in world space.
    """
    if not islands:
        return [], []

    # Sort islands top-to-bottom by Z centroid and partition evenly across the Z span of the flap
    z_max = max(isl["max"].z for isl in islands)
    z_min = min(isl["min"].z for isl in islands)
    z_span = max(0.04, z_max - z_min)

    tiers = [[] for _ in range(num_bones)]
    for isl in islands:
        frac = (z_max - isl["ctr"].z) / z_span  # 0 at top hinge -> 1 at bottom edge
        t_idx = min(num_bones - 1, max(0, int(frac * num_bones)))
        tiers[t_idx].append(isl)

    # Ensure no empty tier (fallback split by sorted rank if needed)
    if any(len(t) == 0 for t in tiers):
        sorted_isl = sorted(islands, key=lambda r: -r["ctr"].z)
        tiers = [[] for _ in range(num_bones)]
        for i, isl in enumerate(sorted_isl):
            t_idx = min(num_bones - 1, int((i / max(1, len(sorted_isl))) * num_bones))
            tiers[t_idx].append(isl)

    # Compute centerline points along the flap (head of tier 0 at top hinge, joints between tiers, tail at bottom edge)
    tier_ctrs = []
    for t in tiers:
        tot_w = sum(len(x["verts"]) for x in t)
        c = sum((x["ctr"] * len(x["verts"]) for x in t), Vector((0, 0, 0))) / max(1, tot_w)
        tier_ctrs.append(c)

    # Smooth centerline X/Y/Z from top edge down through tier centers to bottom edge
    top_isl = max(tiers[0], key=lambda x: x["max"].z)
    bot_isl = min(tiers[-1], key=lambda x: x["min"].z)

    # For symmetric Front/Back/Shikoro center flaps, keep X centered cleanly on 0
    center_x = chain_name in ("Kusazuri_F", "Kusazuri_B", "Shikoro")

    joints = []
    top_pt = Vector((
        0.0 if center_x else tier_ctrs[0].x * 0.88 + (0.12 * (0.20 if "L" in chain_name else -0.20)),
        tier_ctrs[0].y,
        min(z_max, tier_ctrs[0].z + (z_span / num_bones) * 0.45),
    ))
    joints.append(top_pt)

    for i in range(num_bones - 1):
        mid = (tier_ctrs[i] + tier_ctrs[i + 1]) * 0.5
        if center_x:
            mid.x = 0.0
        joints.append(mid)

    bot_pt = Vector((
        0.0 if center_x else tier_ctrs[-1].x,
        tier_ctrs[-1].y,
        max(z_min, tier_ctrs[-1].z - (z_span / num_bones) * 0.45),
    ))
    joints.append(bot_pt)

    # Enforce monotonic downward centerline length >= 0.035m per bone
    for i in range(len(joints) - 1):
        if (joints[i + 1] - joints[i]).length < 0.035:
            joints[i + 1] = joints[i] + Vector((0.0, 0.0, -0.05))

    return tiers, joints


def build_armor_bone_chains(sam_arm, chain_map):
    """Create articulated armor bone chains in Edit Mode with standardized local axes (+Y down, +Z outward, +X hinge)."""
    arm_inv = sam_arm.matrix_world.inverted()
    arm_rot_inv = arm_inv.to_3x3()

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    sam_arm.select_set(True)
    bpy.context.view_layer.objects.active = sam_arm
    bpy.ops.object.mode_set(mode="EDIT")

    edit_bones = sam_arm.data.edit_bones
    created_chains = {}  # chain_name -> list[(bone_name, tier_islands)]

    for chain_name, spec in ARMOR_CHAIN_SPECS.items():
        islands = chain_map.get(chain_name, [])
        if not islands:
            continue
        num_bones = 2 if chain_name == "Shikoro" else 3
        tiers, joints = compute_chain_geometry(chain_name, islands, num_bones)

        parent_eb = edit_bones.get(spec["parent"])
        if not parent_eb:
            raise RuntimeError(f"Parent bone {spec['parent']} not found in armature")

        outward_local = (arm_rot_inv @ spec["outward"]).normalized()
        chain_entries = []
        prev_eb = parent_eb

        for idx in range(num_bones):
            bname = f"Armor_{chain_name}_{idx + 1:02d}"
            if bname in edit_bones:
                edit_bones.remove(edit_bones[bname])
            eb = edit_bones.new(bname)
            eb.head = arm_inv @ joints[idx]
            eb.tail = arm_inv @ joints[idx + 1]
            eb.parent = prev_eb
            eb.use_connect = (idx > 0)
            eb.use_deform = True
            # Align local +Z to the outward plate normal so local +X rotation = outward flare!
            eb.align_roll(outward_local)
            prev_eb = eb
            chain_entries.append((bname, tiers[idx]))

        created_chains[chain_name] = chain_entries

    bpy.ops.object.mode_set(mode="OBJECT")
    return created_chains


def apply_strict_rigid_skinning(mesh_obj, rigid_map, created_chains):
    """
    Clear ALL soft falloff weights on every classified armor plate island and assign 100.0% weight (1.0)
    to its single corresponding bone so plates stay strictly rigid with zero rubbery bending.
    """
    all_vgs = mesh_obj.vertex_groups

    def get_or_create_vg(name):
        vg = all_vgs.get(name)
        if not vg:
            vg = all_vgs.new(name=name)
        return vg

    def assign_rigid_islands(bone_name, island_list):
        vg_target = get_or_create_vg(bone_name)
        v_indices = []
        for isl in island_list:
            v_indices.extend(isl["verts"])
        if not v_indices:
            return 0
        # Remove vertices from ALL existing vertex groups to eliminate soft blending completely
        for vg in all_vgs:
            vg.remove(v_indices)
        vg_target.add(v_indices, 1.0, "REPLACE")
        return len(v_indices)

    stats = {}
    for bone_name, isls in rigid_map.items():
        stats[bone_name] = assign_rigid_islands(bone_name, isls)

    for chain_name, entries in created_chains.items():
        for bname, tier_isls in entries:
            stats[bname] = assign_rigid_islands(bname, tier_isls)

    return stats


def attach_limit_rotation_constraints(sam_arm, created_chains):
    """Attach LOCAL-space LIMIT_ROTATION constraints on every armor bone to prevent inward clipping & over-twist."""
    for chain_name, entries in created_chains.items():
        lim = ARMOR_CHAIN_SPECS[chain_name]["limits_deg"]
        for idx, (bname, _) in enumerate(entries):
            pb = sam_arm.pose.bones[bname]
            pb.rotation_mode = "XYZ"
            for c in list(pb.constraints):
                pb.constraints.remove(c)
            con = pb.constraints.new("LIMIT_ROTATION")
            con.name = "ArmorPlateLimit"
            con.owner_space = "LOCAL"
            con.use_transform_limit = True
            # Graduated outward limits down the laced chain keep silhouettes cohesive with zero plate gapping
            out_deg = lim["outward"] * TIER_OUTWARD_MULT[min(idx, 2)]
            in_deg = lim["inward"]
            twist_deg = lim["twist"] * TIER_TWIST_MULT[min(idx, 2)]
            sway_deg = lim["sway"] * TIER_TWIST_MULT[min(idx, 2)]

            con.use_limit_x = True
            con.min_x = -math.radians(in_deg)
            con.max_x = math.radians(out_deg)
            con.use_limit_y = True
            con.min_y = -math.radians(twist_deg)
            con.max_y = math.radians(twist_deg)
            con.use_limit_z = True
            con.min_z = -math.radians(sway_deg)
            con.max_z = math.radians(sway_deg)


def dist_point_to_segment(pt, a, b):
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-8:
        return (pt - a).length, a
    t = clamp((pt - a).dot(ab) / len_sq, 0.0, 1.0)
    closest = a + ab * t
    return (pt - closest).length, closest


def eval_body_capsules(sam_arm):
    """Compute simplified world-space torso, upper-arm, thigh & upper-back collision capsules at current frame."""
    mw = sam_arm.matrix_world
    pbs = sam_arm.pose.bones

    def head(name):
        return mw @ pbs[name].head

    def tail(name):
        return mw @ pbs[name].tail

    return {
        "torso":      (head("mixamorig:Hips"), head("mixamorig:Spine2"), 0.162),
        "upper_back": (head("mixamorig:Spine2") + Vector((0, 0.02, 0)), head("mixamorig:Head") + Vector((0, 0.01, 0)), 0.092),
        "arm_L":      (head("mixamorig:LeftArm"), head("mixamorig:LeftForeArm"), 0.074),
        "arm_R":      (head("mixamorig:RightArm"), head("mixamorig:RightForeArm"), 0.074),
        "thigh_L":    (head("mixamorig:LeftUpLeg"), head("mixamorig:LeftLeg"), 0.084),
        "thigh_R":    (head("mixamorig:RightUpLeg"), head("mixamorig:RightLeg"), 0.084),
    }


def select_only_armor_pose_bones(sam_arm, armor_bone_names):
    """Select ONLY the articulated armor bones in Pose Mode for targeted `bpy.ops.nla.bake(only_selected=True)`."""
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    sam_arm.select_set(True)
    bpy.context.view_layer.objects.active = sam_arm
    bpy.ops.object.mode_set(mode="POSE")

    armor_set = set(armor_bone_names)
    for pb in sam_arm.pose.bones:
        sel = pb.name in armor_set
        if hasattr(pb, "select"):
            pb.select = sel
        if hasattr(pb.bone, "select"):
            pb.bone.select = sel


def calibrate_rest_capsule_thresholds(sam_arm, created_chains):
    """
    Measure exact rest-pose distances between each armor bone probe point and its body collision capsules
    so standing/idle poses keep their exact sculpted drape (zero false flare) while moving limbs push plates outward cleanly.
    """
    prev_pose_pos = sam_arm.data.pose_position
    sam_arm.data.pose_position = "REST"
    bpy.context.view_layer.update()

    mw = sam_arm.matrix_world
    rest_caps = eval_body_capsules(sam_arm)
    thresholds = {}  # (bname, cap_key, frac) -> effective_min_dist

    for chain_name, entries in created_chains.items():
        spec = ARMOR_CHAIN_SPECS[chain_name]
        for idx, (bname, _) in enumerate(entries):
            b = sam_arm.data.bones[bname]
            p_head = mw @ b.head_local
            p_tail = mw @ b.tail_local
            for cap_key in spec["capsules"]:
                cap_a, cap_b, cap_r = rest_caps[cap_key]
                for frac in (0.55, 0.98):
                    probe = p_head.lerp(p_tail, frac)
                    d_rest, _ = dist_point_to_segment(probe, cap_a, cap_b)
                    # Only trigger outward push when animated limb gets CLOSER than sculpted rest clearance!
                    thresholds[(bname, cap_key, frac)] = min(cap_r + 0.012, max(0.025, d_rest - 0.004))

    sam_arm.data.pose_position = prev_pose_pos
    bpy.context.view_layer.update()
    return thresholds


def simulate_and_bake_action(sam_arm, action, created_chains, armor_bone_names, rest_thresholds, fps=30.0):
    """
    Simulate damped spring-damper secondary armor lag, gravity settle & body-capsule clearance push
    across `action`'s full frame range, apply `LIMIT_ROTATION` constraints, and bake with
    `bpy.ops.nla.bake(..., visual_keying=True, clear_constraints=True, only_selected=True)`.
    """
    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = action
    if len(action.slots) > 0 and hasattr(sam_arm.animation_data, "action_slot"):
        sam_arm.animation_data.action_slot = action.slots[0]

    start_f = int(round(action.frame_range[0]))
    end_f = max(start_f + 1, int(round(action.frame_range[1])))
    dt = 1.0 / fps
    mw = sam_arm.matrix_world
    mw_rot = mw.to_3x3().normalized()
    grav_world = Vector((0.0, 0.0, -9.81))

    # Re-attach fresh LOCAL LIMIT_ROTATION constraints prior to simulation & bake
    attach_limit_rotation_constraints(sam_arm, created_chains)

    # Zero armor pose rotations before evaluating pure parent body motion
    for bname in armor_bone_names:
        pb = sam_arm.pose.bones[bname]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")

    # Determine if clip is a seamless cycle (pre-roll 1 pass so frame start & end match continuously)
    lname = action.name.lower()
    is_loop = any(kw in lname for kw in LOOPING_KEYWORDS)
    passes = 2 if is_loop else 1

    # State per armor bone: local Euler angles (rx, ry, rz) and angular velocities (vx, vy, vz)
    state = {bname: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0] for bname in armor_bone_names}
    prev_head_pos = {}
    prev_head_vel = {}

    # Pre-fetch bone rest lengths & per-bone limits
    bone_meta = {}
    for chain_name, entries in created_chains.items():
        spec = ARMOR_CHAIN_SPECS[chain_name]
        lim = spec["limits_deg"]
        for idx, (bname, _) in enumerate(entries):
            blen = max(0.04, sam_arm.data.bones[bname].length * sam_arm.scale.z)
            out_max = math.radians(lim["outward"] * TIER_OUTWARD_MULT[min(idx, 2)])
            in_min = -math.radians(lim["inward"])
            tw_lim = math.radians(lim["twist"] * TIER_TWIST_MULT[min(idx, 2)])
            sw_lim = math.radians(lim["sway"] * TIER_TWIST_MULT[min(idx, 2)])
            bone_meta[bname] = {
                "chain": chain_name,
                "idx": idx,
                "len": blen,
                "min_x": in_min,
                "max_x": out_max,
                "max_y": tw_lim,
                "max_z": sw_lim,
                "k": spec["spring"]["k"] * (1.0 - idx * 0.10),
                "damping": spec["spring"]["damping"] * (1.0 - idx * 0.06),
                "inertia": spec["spring"]["inertia"] * (1.0 if idx == 0 else (0.55 if idx == 1 else 0.40)),
                "gravity": spec["spring"]["gravity"] * (1.0 if idx == 0 else 0.50),
                "capsules": spec["capsules"],
            }

    for pass_i in range(passes):
        record = (pass_i == passes - 1)
        for f in range(start_f, end_f + 1):
            bpy.context.scene.frame_set(f)
            # Zero armor rotations momentarily only to sample clean un-rotated parent frames? No — compute in parent chain order!
            bpy.context.view_layer.update()
            capsules = eval_body_capsules(sam_arm)

            for chain_name, entries in created_chains.items():
                for idx, (bname, _) in enumerate(entries):
                    pb = sam_arm.pose.bones[bname]
                    meta = bone_meta[bname]
                    st = state[bname]

                    # Current world head position & bone basis BEFORE adding this bone's own spring rotation
                    # (parent rotation already applied via `view_layer.update()`!)
                    p_world = mw @ pb.head
                    # Compute parent-driven rest orientation of this bone (remove its current local rotation)
                    cur_rot_m = pb.rotation_euler.to_matrix().to_4x4()
                    base_mat = (mw @ pb.matrix) @ cur_rot_m.inverted()
                    b_rot = base_mat.to_3x3().normalized()
                    ax_x = b_rot @ Vector((1.0, 0.0, 0.0))  # hinge axis
                    ax_y = b_rot @ Vector((0.0, 1.0, 0.0))  # down flap
                    ax_z = b_rot @ Vector((0.0, 0.0, 1.0))  # outward normal

                    # Parent linear acceleration (finite difference)
                    if bname in prev_head_pos:
                        vel = (p_world - prev_head_pos[bname]) / dt
                        # Clamp spike on loop wrap
                        if vel.length > 9.0:
                            vel = Vector((0.0, 0.0, 0.0))
                        acc = (vel - prev_head_vel.get(bname, vel)) / dt
                        if acc.length > 35.0:
                            acc = acc.normalized() * 35.0
                    else:
                        vel = Vector((0.0, 0.0, 0.0))
                        acc = Vector((0.0, 0.0, 0.0))
                    prev_head_pos[bname] = p_world.copy()
                    prev_head_vel[bname] = vel.copy()

                    # Inertial lag force (-acc) + gentle gravity settle projecting along outward (+Z) & lateral (+X) axes
                    f_ext = (-acc * meta["inertia"]) + (grav_world * meta["gravity"])
                    # Torque about local X (hinge) is driven by force along local +Z (outward): +f_z flares outward (+rx)
                    # Gravity neutral bias: subtract rest gravity projection so rest pose sits cleanly near 0 deg
                    rest_grav_z = grav_world.dot(ARMOR_CHAIN_SPECS[chain_name]["outward"]) * meta["gravity"]
                    tau_x = (f_ext.dot(ax_z) - rest_grav_z) / max(0.14, meta["len"]) * 0.42
                    # Lateral sway about local Z driven by side acceleration along local -X
                    tau_z = (-f_ext.dot(ax_x)) / max(0.14, meta["len"]) * 0.22
                    # Subtle micro-twist from diagonal whip
                    tau_y = clamp((acc.dot(ax_x) * 0.045), -1.8, 1.8)

                    # Semi-implicit Euler damped spring-damper integration (2 substeps for rock-solid stability)
                    rx, ry, rz, vx, vy, vz = st
                    sub_dt = dt * 0.5
                    for _ in range(2):
                        vx += (tau_x - meta["k"] * rx - meta["damping"] * vx) * sub_dt
                        vy += (tau_y - (meta["k"] * 1.4) * ry - (meta["damping"] * 1.2) * vy) * sub_dt
                        vz += (tau_z - (meta["k"] * 1.3) * rz - (meta["damping"] * 1.15) * vz) * sub_dt
                        rx += vx * sub_dt
                        ry += vy * sub_dt
                        rz += vz * sub_dt

                    # Rest-calibrated Body / Arm / Thigh Capsule Clearance Push
                    min_clear_rx = meta["min_x"]
                    for cap_key in meta["capsules"]:
                        cap_a, cap_b, _ = capsules[cap_key]
                        for frac in (0.55, 0.98):
                            req_dist = rest_thresholds[(bname, cap_key, frac)]
                            probe_local = Vector((0.0, meta["len"] * frac * math.cos(rx), meta["len"] * frac * math.sin(rx)))
                            probe_world = p_world + (b_rot @ probe_local)
                            d_seg, closest = dist_point_to_segment(probe_world, cap_a, cap_b)
                            pen = req_dist - d_seg
                            if pen > 0.0:
                                push_dir = probe_world - closest
                                if push_dir.dot(ax_z) > -0.30:
                                    req_d_angle = math.atan2(pen, max(0.05, meta["len"] * frac))
                                    min_clear_rx = max(min_clear_rx, rx + req_d_angle * 1.05)

                    if rx < min_clear_rx:
                        rx = min_clear_rx
                        if vx < 0.0:
                            vx *= -0.15

                    # Strictly enforce local angle limits
                    rx_c = clamp(rx, meta["min_x"], meta["max_x"])
                    ry_c = clamp(ry, -meta["max_y"], meta["max_y"])
                    rz_c = clamp(rz, -meta["max_z"], meta["max_z"])
                    if rx_c != rx:
                        vx = 0.0
                    if ry_c != ry:
                        vy = 0.0
                    if rz_c != rz:
                        vz = 0.0

                    st[:] = [rx_c, ry_c, rz_c, vx, vy, vz]
                    pb.rotation_euler = Euler((rx_c, ry_c, rz_c), "XYZ")
                    if record:
                        pb.keyframe_insert(data_path="rotation_euler", frame=f)

                # Update view layer so child armor bones inherit live parent transforms
                bpy.context.view_layer.update()

    # Bake visual transforms onto ONLY the selected armor bones with constraints cleared!
    select_only_armor_pose_bones(sam_arm, armor_bone_names)
    bpy.ops.nla.bake(
        frame_start=start_f,
        frame_end=end_f,
        only_selected=True,
        visual_keying=True,
        clear_constraints=True,
        use_current_action=True,
        bake_types={"POSE"},
    )
    bpy.ops.object.mode_set(mode="OBJECT")

    # Audit every baked frame for strict local-angle limit compliance & peak deflection stats
    peak_stats = {}
    violations = 0
    eps = math.radians(0.35)
    for f in range(start_f, end_f + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        for chain_name, entries in created_chains.items():
            for idx, (bname, _) in enumerate(entries):
                pb = sam_arm.pose.bones[bname]
                meta = bone_meta[bname]
                e = pb.matrix_basis.to_euler("XYZ")
                if e.x < meta["min_x"] - eps or e.x > meta["max_x"] + eps or abs(e.y) > meta["max_y"] + eps or abs(e.z) > meta["max_z"] + eps:
                    violations += 1
                deg_x = math.degrees(e.x)
                cur_peak = peak_stats.get(chain_name)
                if cur_peak is None or abs(deg_x) > abs(cur_peak[0]):
                    peak_stats[chain_name] = (deg_x, f, bname)

    return peak_stats, violations


def main():
    print(f"[INFO] Loading {IN_GLB} ...")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Match native 30 FPS before glTF import so all 51 actions preserve exact integer frame ranges
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=IN_GLB)

    sam_arm = bpy.data.objects.get("Armature")
    mesh_obj = bpy.data.objects.get("Object_578")
    if not sam_arm or not mesh_obj:
        raise RuntimeError("Expected 'Armature' and 'Object_578' in samurai.glb")

    # Remove glTF helper Icosphere widget if present
    for o in list(bpy.data.objects):
        if o not in (sam_arm, mesh_obj):
            bpy.data.objects.remove(o, do_unlink=True)

    # Put armature cleanly in REST pose to classify mesh islands & construct armor chains accurately
    sam_arm.data.pose_position = "REST"
    bpy.context.view_layer.update()

    islands = extract_mesh_islands(mesh_obj)
    rigid_map, chain_map = classify_islands(islands)

    print("\n=== 1. ARMOR CLASSIFICATION SUMMARY ===")
    for bname, isls in sorted(rigid_map.items()):
        print(f"  RIGID  {bname:24s} | islands={len(isls):4d} | verts={sum(len(x['verts']) for x in isls):5d}")
    for cname, isls in sorted(chain_map.items()):
        print(f"  CHAIN  {cname:24s} | islands={len(isls):4d} | verts={sum(len(x['verts']) for x in isls):5d}")

    created_chains = build_armor_bone_chains(sam_arm, chain_map)
    armor_bone_names = [bname for entries in created_chains.values() for bname, _ in entries]

    skin_stats = apply_strict_rigid_skinning(mesh_obj, rigid_map, created_chains)
    print(f"\n=== 2. ARTICULATED ARMOR BONES ADDED ({len(armor_bone_names)}) ===")
    for chain_name, entries in created_chains.items():
        spec = ARMOR_CHAIN_SPECS[chain_name]
        lim = spec["limits_deg"]
        bnames = ", ".join(f"{b}({skin_stats.get(b, 0)}v)" for b, _ in entries)
        print(
            f"  {chain_name:12s} | parent={spec['parent']:22s} | limits: in={lim['inward']:.0f}deg out={lim['outward']:.0f}deg twist=+/-{lim['twist']:.0f}deg | {bnames}"
        )

    # Verify strict rigid skinning on all armor chains (zero blended vertices!)
    me = mesh_obj.data
    blended_armor_verts = 0
    armor_vg_indices = {mesh_obj.vertex_groups[b].index for b in armor_bone_names if b in mesh_obj.vertex_groups}
    for v in me.vertices:
        a_groups = [g for g in v.groups if g.group in armor_vg_indices and g.weight > 1e-4]
        if a_groups:
            if len(v.groups) != 1 or abs(a_groups[0].weight - 1.0) > 1e-4:
                blended_armor_verts += 1
    print(f"[CHECK] Blended/non-rigid vertices across all articulated armor chains: {blended_armor_verts}")

    # Calibrate rest-pose capsule thresholds before switching to POSE simulation
    rest_thresholds = calibrate_rest_capsule_thresholds(sam_arm, created_chains)

    # Switch back to POSE mode and simulate + bake secondary armor motion across ALL actions
    sam_arm.data.pose_position = "POSE"
    bpy.context.view_layer.update()

    all_actions = sorted(list(bpy.data.actions), key=lambda a: a.name)
    print(f"\n=== 3. SIMULATING & BAKING SECONDARY ARMOR MOTION ({len(all_actions)} actions) ===")
    total_violations = 0
    global_peaks = {}  # chain -> (deg, action_name, frame, bone)

    for act in all_actions:
        peaks, viols = simulate_and_bake_action(sam_arm, act, created_chains, armor_bone_names, rest_thresholds, fps=30.0)
        total_violations += viols
        for cname, (deg, frame, bname) in peaks.items():
            prev = global_peaks.get(cname)
            if prev is None or abs(deg) > abs(prev[0]):
                global_peaks[cname] = (deg, act.name, frame, bname)
        if act.name in ("Idle", "IdleAlt", "Walk", "Run", "Jump", "JumpRun", "Emote"):
            p_str = " | ".join(f"{k}:{v[0]:+5.1f}deg@f{v[1]}" for k, v in sorted(peaks.items()))
            print(f"  [{act.name:10s}] viol={viols} | {p_str}")

    print(f"\n=== 4. LIMIT AUDIT & GLOBAL PEAK DEFLECTIONS ===")
    print(f"  Total local angle limit violations across all {len(all_actions)} actions: {total_violations}")
    for cname, (deg, aname, frame, bname) in sorted(global_peaks.items()):
        print(f"  {cname:12s} | peak={deg:+6.2f} deg | bone={bname:22s} | action={aname!r} frame={frame}")

    # Rebuild clean NLA tracks so all 51 actions (now containing baked armor chains) export cleanly to GLB
    if not sam_arm.animation_data:
        sam_arm.animation_data_create()
    sam_arm.animation_data.action = None
    for trk in list(sam_arm.animation_data.nla_tracks):
        sam_arm.animation_data.nla_tracks.remove(trk)

    for act in all_actions:
        act.use_fake_user = True
        trk = sam_arm.animation_data.nla_tracks.new()
        trk.name = act.name
        start_f = int(round(act.frame_range[0]))
        strip = trk.strips.new(act.name, start_f, act)
        strip.name = act.name

    # Rest on Idle frame 0 for clean default pose
    idle_act = bpy.data.actions.get("Idle")
    if idle_act:
        sam_arm.animation_data.action = idle_act
        if len(idle_act.slots) > 0 and hasattr(sam_arm.animation_data, "action_slot"):
            sam_arm.animation_data.action_slot = idle_act.slots[0]
        bpy.context.scene.frame_set(int(round(idle_act.frame_range[0])))
        bpy.context.view_layer.update()

    # Export final rigged & baked character to GLB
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
    print(f"\n[DONE] Exported {OUT_GLB} ({size_mb:.2f} MB) | bones={len(sam_arm.data.bones)} (57 base + {len(armor_bone_names)} armor) | actions={len(all_actions)}")


if __name__ == "__main__":
    main()
