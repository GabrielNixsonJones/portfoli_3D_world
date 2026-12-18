import bpy
import bmesh
import json
import math
import os
import random
from mathutils import Vector, Matrix

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEMO_BLEND = os.path.join(ROOT_DIR, "demo 02.blend")
SAKURA_GLB = os.path.join(ROOT_DIR, "jabami_anime_sakura_blossom.glb")
OUT_WORLD_GLB = os.path.join(ROOT_DIR, "public", "models", "island_world.glb")
OUT_COLLIDERS_GLB = os.path.join(ROOT_DIR, "public", "models", "island_colliders.glb")
OUT_LANDMARKS_JSON = os.path.join(ROOT_DIR, "src", "data", "generated_landmarks.json")

CITY_SCALE = 4.4
BASE_CITY_SCALE = 3.5
CITY_RATIO = CITY_SCALE / BASE_CITY_SCALE
WALL_X = 58.5 * CITY_RATIO
WALL_Y = 55.5 * CITY_RATIO
DX_WALL = WALL_X - 58.5
DY_WALL = WALL_Y - 55.5
EAST_GATE_Y = 10.5 * CITY_RATIO
DY_EAST = EAST_GATE_Y - 10.5
RAW_CENTER_X = 20.5
RAW_CENTER_Y = -32.5
WATER_Z = -1.35


def ensure_material(name, color, roughness=0.7, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name)
    if not mat:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def split_clusters(objs, gap=0.35):
    pts = []
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        mw = o.matrix_world
        bb = [mw @ Vector(c) for c in o.bound_box]
        mn = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
        mx = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
        pts.append((o, mn, mx))
    visited = [False] * len(pts)
    clusters = []
    for i in range(len(pts)):
        if visited[i]:
            continue
        stack = [i]
        visited[i] = True
        comp = []
        while stack:
            cur = stack.pop()
            comp.append(pts[cur])
            _, cmin, cmax = pts[cur]
            for j in range(len(pts)):
                if visited[j]:
                    continue
                _, jmin, jmax = pts[j]
                if max(0.0, max(cmin.x - jmax.x, jmin.x - cmax.x)) < gap and max(0.0, max(cmin.y - jmax.y, jmin.y - cmax.y)) < gap:
                    visited[j] = True
                    stack.append(j)
        clusters.append(comp)
    return clusters


def extract_single_prefab(col_name, target_col):
    col = bpy.data.collections.get(col_name)
    if not col:
        return None
    objs = [o for o in col.all_objects if o.type == "MESH" and o.data]
    clusters = split_clusters(objs, gap=0.35)
    if not clusters:
        return None
    comp = max(clusters, key=len)

    min_v = Vector((float("inf"), float("inf"), float("inf")))
    max_v = Vector((float("-inf"), float("-inf"), float("-inf")))
    for o, mn, mx in comp:
        min_v.x = min(min_v.x, mn.x)
        min_v.y = min(min_v.y, mn.y)
        min_v.z = min(min_v.z, mn.z)
        max_v.x = max(max_v.x, mx.x)
        max_v.y = max(max_v.y, mx.y)
        max_v.z = max(max_v.z, mx.z)

    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5
    base_z = min_v.z

    dups = []
    for o, _, _ in comp:
        d = o.copy()
        d.data = o.data.copy()
        target_col.objects.link(d)
        mw = o.matrix_world.copy()
        d.matrix_world = Matrix.Scale(CITY_SCALE, 4) @ Matrix.Translation((-cx, -cy, -base_z)) @ mw
        dups.append(d)

    bpy.ops.object.select_all(action="DESELECT")
    for d in dups:
        d.select_set(True)
    bpy.context.view_layer.objects.active = dups[0]
    if len(dups) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return joined


def terrain_height(x, y):
    """Flat city plateau inside the scaled perimeter walls, sloping smoothly into coastal beaches & East Shrine Islet."""
    box_dx = max(0.0, abs(x) - WALL_X)
    box_dy = max(0.0, abs(y) - WALL_Y)
    box_dist = math.hypot(box_dx, box_dy)

    # Organic main island outer shoreline (~28m beach/grass skirt outside the walls)
    wobble = 2.6 * math.sin(x * 0.08) * math.cos(y * 0.07) + 1.6 * math.sin((x + y) * 0.12)
    effective_dist = max(0.0, box_dist + wobble)

    # Gate approach peninsulas bounded cleanly to their own segment boxes outside each wall
    south_pen = math.hypot(max(0.0, abs(x) - 6.5), max(0.0, (-64.0 - DY_WALL) - y, y + WALL_Y))
    north_pen = math.hypot(max(0.0, abs(x) - 9.0), max(0.0, y - (68.0 + DY_WALL), WALL_Y - y))
    west_pen = math.hypot(max(0.0, (-70.0 - DX_WALL) - x, x + WALL_X), max(0.0, abs(y - EAST_GATE_Y) - 9.0))

    coast_r = min(effective_dist, south_pen + 10.0, north_pen + 11.0, west_pen + 11.0)

    def smoothstep(e0, e1, v):
        t = max(0.0, min(1.0, (v - e0) / (e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    h_main = -0.02 - 3.2 * smoothstep(8.0, 22.0, coast_r)
    if box_dist == 0.0:
        h_main = -0.02

    # East Shrine Islet centered opposite the scaled East Gate
    islet_cx = 104.0 + DX_WALL
    islet_cy = EAST_GATE_Y
    d_islet = math.hypot((x - islet_cx) / 16.0, (y - islet_cy) / 15.0) + 0.04 * math.sin(x * 0.2) * math.cos(y * 0.2)
    h_islet = 1.25 - 4.2 * smoothstep(0.70, 1.08, d_islet)

    # Submerged dark reef shelf directly under the Moonstone Dais & Sea-Stacks (always underwater z <= -1.55)
    cove_cy = -91.0 - DY_WALL
    d_cove = math.hypot(x / 18.0, (y - cove_cy) / 14.0) + 0.05 * math.sin(x * 0.25) * math.cos(y * 0.22)
    h_cove = -1.60 - 1.8 * smoothstep(0.60, 1.15, d_cove)

    return max(h_main, h_islet, h_cove)


def build_island_terrain(world_col, walk_objs):
    mat_terrain = bpy.data.materials.new("CoastalTerrainMat")
    mat_terrain.use_nodes = True
    nt = mat_terrain.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    vcol_node = nt.nodes.new("ShaderNodeVertexColor")
    vcol_node.layer_name = "Col"
    nt.links.new(vcol_node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.86

    bm = bmesh.new()
    color_layer = bm.loops.layers.color.new("Col")
    nx, ny = 156, 144
    min_x, max_x = -96.0 - DX_WALL - 4.0, 130.0 + DX_WALL + 4.0
    min_y, max_y = -112.0 - DY_WALL - 2.0, 100.0 + DY_WALL + 2.0

    verts_grid = []
    for iy in range(ny + 1):
        row = []
        y = min_y + (max_y - min_y) * (iy / ny)
        for ix in range(nx + 1):
            x = min_x + (max_x - min_x) * (ix / nx)
            z = terrain_height(x, y)
            row.append(bm.verts.new((x, y, z)))
        verts_grid.append(row)

    c_sand = Vector((0.91, 0.82, 0.59))
    c_grass = Vector((0.32, 0.59, 0.25))
    c_city = Vector((0.26, 0.30, 0.24))

    def smooth_t(e0, e1, v):
        t = max(0.0, min(1.0, (v - e0) / (e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    bm.verts.ensure_lookup_table()
    for iy in range(ny):
        for ix in range(nx):
            v00 = verts_grid[iy][ix]
            v10 = verts_grid[iy][ix + 1]
            v11 = verts_grid[iy + 1][ix + 1]
            v01 = verts_grid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for loop in f.loops:
                co = loop.vert.co
                sand_to_grass = smooth_t(-0.75, -0.10, co.z)
                col = c_sand.lerp(c_grass, sand_to_grass)
                in_city = (abs(co.x) < 57.0 * CITY_RATIO and abs(co.y) < 54.0 * CITY_RATIO)
                if in_city:
                    col = col.lerp(c_city, 0.65)
                loop[color_layer] = (col.x, col.y, col.z, 1.0)

    mesh = bpy.data.meshes.new("IslandTerrain")
    bm.to_mesh(mesh)
    bm.free()

    terrain = bpy.data.objects.new("IslandTerrain", mesh)
    world_col.objects.link(terrain)
    terrain.data.materials.append(mat_terrain)

    walk_copy = terrain.copy()
    walk_copy.data = terrain.data.copy()
    walk_copy.name = "Walk_Terrain"
    walk_objs.append(walk_copy)


def add_box(col, name, center, size, rot_z=0.0, mat=None, walkable_list=None, collider_list=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.scale = size
    obj.rotation_euler = (0.0, 0.0, rot_z)
    if mat:
        obj.data.materials.append(mat)
    col.objects.link(obj)

    if walkable_list is not None:
        w = obj.copy()
        w.data = obj.data.copy()
        walkable_list.append(w)
    if collider_list is not None:
        c = obj.copy()
        c.data = obj.data.copy()
        collider_list.append(c)
    return obj


def add_octa_platform(col, name, center, radius, depth, mat, rot_z=0.0, segments=8, walkable_list=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius * 0.985,
        depth=depth,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.rotation_euler = (0.0, 0.0, rot_z)
    if mat:
        obj.data.materials.append(mat)
    col.objects.link(obj)
    if walkable_list is not None:
        w = obj.copy()
        w.data = obj.data.copy()
        walkable_list.append(w)
    return obj


def load_sakura_prefabs(tmp_col):
    """Import the 3 trunk + volumetric canopy anime sakura tree pairs from jabami_anime_sakura_blossom.glb."""
    existing = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SAKURA_GLB)
    imported = [o for o in bpy.data.objects if o not in existing]
    prefabs = []
    for idx in range(3):
        trunk = next((o for o in imported if o.type == "MESH" and o.name.startswith(f"SakuraTrunk_{idx}")), None)
        canopy = next((o for o in imported if o.type == "MESH" and o.name.startswith(f"SakuraCanopy_{idx}")), None)
        if trunk and canopy:
            for part in (trunk, canopy):
                for c in list(part.users_collection):
                    c.objects.unlink(part)
                tmp_col.objects.link(part)
            prefabs.append((trunk, canopy))
    for o in imported:
        if all(o not in pair for pair in prefabs) and o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # Ensure AnimeSakuraBlossomMat vertex color node points to the imported color attribute name ("Color")
    canopy_attr = ""
    if prefabs and prefabs[0][1].data.color_attributes:
        canopy_attr = prefabs[0][1].data.color_attributes[0].name
    for mat in bpy.data.materials:
        if "anime" in mat.name.lower() or "blossom" in mat.name.lower():
            mat.blend_method = "OPAQUE"
            if mat.use_nodes and mat.node_tree and canopy_attr:
                for n in mat.node_tree.nodes:
                    if n.type == "VERTEX_COLOR":
                        n.layer_name = canopy_attr
        elif "tronc" in mat.name.lower():
            mat.blend_method = "OPAQUE"
            mat.use_backface_culling = False
    return prefabs


def spawn_sakura_instance(world_col, col_objs, prefabs, name, loc, scale, rot_euler=(0.0, 0.0, 0.0), variant_idx=0, add_col=True, col_radius=0.52):
    if not prefabs:
        return None
    trunk, canopy = prefabs[variant_idx % len(prefabs)]
    for part_name, src_part in (("Trunk", trunk), ("Canopy", canopy)):
        obj = bpy.data.objects.new(f"SakuraInst_{part_name}_{name}", src_part.data)
        obj.location = loc
        obj.scale = (scale, scale, scale)
        obj.rotation_euler = rot_euler
        world_col.objects.link(obj)
    if add_col and col_objs is not None:
        add_box(world_col, f"TreeCol_{name}", (loc[0], loc[1], loc[2] + 1.5), (col_radius * 2.0, col_radius * 2.0, 3.0), 0.0, None, collider_list=col_objs)
    return True


def build_mysterious_sanctuary(world_col, walk_objs, col_objs, sakura_prefabs):
    """Build a dramatic Sunken Torii Sanctuary starting cove shifted cleanly beyond the South Gate."""
    def sy(y):
        return y - DY_WALL

    mat_slate = ensure_material("sanctuary_slate", (0.16, 0.19, 0.22), roughness=0.72, metallic=0.08)
    mat_moss = ensure_material("sanctuary_moss_stone", (0.17, 0.26, 0.22), roughness=0.86)
    mat_charred = ensure_material("sanctuary_charred_wood", (0.18, 0.12, 0.09), roughness=0.76)
    mat_basalt = ensure_material("sanctuary_basalt", (0.14, 0.15, 0.18), roughness=0.88)
    mat_torii_red = ensure_material("sanctuary_torii_red", (0.56, 0.10, 0.09), roughness=0.52)
    mat_obsidian = ensure_material("sanctuary_obsidian", (0.09, 0.10, 0.12), roughness=0.45, metallic=0.18)
    mat_gold = ensure_material("sanctuary_gold_trim", (0.78, 0.62, 0.28), roughness=0.35, metallic=0.65)
    mat_jade = ensure_material("spirit_jade", (0.24, 0.96, 0.84), roughness=0.22, emission=(0.24, 0.96, 0.84), emission_strength=3.4)
    mat_amber = ensure_material("lantern_glow", (1.0, 0.82, 0.42), roughness=0.3, emission=(1.0, 0.72, 0.28), emission_strength=2.6)
    mat_lantern_stone = ensure_material("toro_stone", (0.34, 0.36, 0.37), roughness=0.84)
    mat_trunk = ensure_material("tree_trunk", (0.26, 0.18, 0.13), roughness=0.86)
    mat_sakura = ensure_material("foliage_sakura", (0.94, 0.56, 0.68), roughness=0.66)
    mat_pine = ensure_material("foliage_pine", (0.14, 0.34, 0.24), roughness=0.74)

    # 1. Octagonal Sanctuary Pier & Stepped Moonstone Dais at spawn (0, sy(-90))
    add_octa_platform(world_col, "SanctuaryBaseSkirt", (0.0, sy(-90.0), -0.55), 9.7, 1.45, mat_moss, rot_z=math.pi / 8.0)
    add_octa_platform(world_col, "SanctuaryOuterDeck", (0.0, sy(-90.0), 0.05), 9.1, 0.62, mat_slate, rot_z=math.pi / 8.0, walkable_list=walk_objs)
    add_octa_platform(world_col, "SanctuaryMoonDais", (0.0, sy(-90.0), 0.42), 5.1, 0.40, mat_slate, rot_z=math.pi / 8.0, walkable_list=walk_objs)
    add_octa_platform(world_col, "SanctuaryDaisRim", (0.0, sy(-90.0), 0.46), 5.35, 0.14, mat_moss, rot_z=math.pi / 8.0)

    # Subtle golden-jade ring inlaid atop the Moonstone Dais
    bm_ring = bmesh.new()
    segs = 32
    r_in, r_out = 3.15, 3.42
    v_in = [bm_ring.verts.new((math.cos(2 * math.pi * i / segs) * r_in, math.sin(2 * math.pi * i / segs) * r_in, 0.0)) for i in range(segs)]
    v_out = [bm_ring.verts.new((math.cos(2 * math.pi * i / segs) * r_out, math.sin(2 * math.pi * i / segs) * r_out, 0.0)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        bm_ring.faces.new((v_in[i], v_out[i], v_out[j], v_in[j]))
    m_ring = bpy.data.meshes.new("SanctuaryDaisInlay")
    bm_ring.to_mesh(m_ring)
    bm_ring.free()
    ring_obj = bpy.data.objects.new("SanctuaryDaisInlay", m_ring)
    ring_obj.location = (0.0, sy(-90.0), 0.628)
    ring_obj.data.materials.append(mat_gold)
    world_col.objects.link(ring_obj)

    # Smooth sloped stone ramp from Moonstone Dais (y=-85.8, z_top=0.62) -> Causeway (y=-82.6, z_top=0.36)
    ramp_len = 3.6
    ramp_pitch = math.atan2(0.36 - 0.62, ramp_len)
    bm_ramp = bmesh.new()
    bmesh.ops.create_cube(bm_ramp, size=1.0)
    m_ramp = bpy.data.meshes.new("SanctuaryDaisRamp")
    bm_ramp.to_mesh(m_ramp)
    bm_ramp.free()
    ramp_obj = bpy.data.objects.new("SanctuaryDaisRamp", m_ramp)
    ramp_obj.location = (0.0, sy(-84.2), 0.34)
    ramp_obj.scale = (5.4, ramp_len + 0.6, 0.30)
    ramp_obj.rotation_euler = (ramp_pitch, 0.0, 0.0)
    ramp_obj.data.materials.append(mat_slate)
    world_col.objects.link(ramp_obj)
    w_ramp = ramp_obj.copy()
    w_ramp.data = ramp_obj.data.copy()
    walk_objs.append(w_ramp)

    # Stepped decorative plinth slabs flanking the ramp
    for side in (-1.0, 1.0):
        add_box(world_col, f"RampCheek_{side}", (side * 2.95, sy(-84.2), 0.45), (0.65, 3.6, 0.46), 0.0, mat_moss, collider_list=col_objs)

    # 2. Sanctuary Causeway bridging Octagonal Deck -> SouthApproach
    cw_start = Vector((0.0, sy(-83.5), 0.36))
    cw_end = Vector((0.0, sy(-68.5), 0.04))
    cw_mid = (cw_start + cw_end) * 0.5
    cw_len = (cw_end - cw_start).length
    cw_pitch = math.atan2(cw_end.z - cw_start.z, cw_end.y - cw_start.y)

    bm_cw = bmesh.new()
    bmesh.ops.create_cube(bm_cw, size=1.0)
    m_cw = bpy.data.meshes.new("SanctuaryCauseway")
    bm_cw.to_mesh(m_cw)
    bm_cw.free()
    cw_obj = bpy.data.objects.new("SanctuaryCauseway", m_cw)
    cw_obj.location = (cw_mid.x, cw_mid.y, cw_mid.z - 0.18)
    cw_obj.scale = (6.8, cw_len + 1.8, 0.36)
    cw_obj.rotation_euler = (cw_pitch, 0.0, 0.0)
    cw_obj.data.materials.append(mat_charred)
    world_col.objects.link(cw_obj)
    w_cw = cw_obj.copy()
    w_cw.data = cw_obj.data.copy()
    walk_objs.append(w_cw)

    # Stone curbs & pilings along causeway
    for sign in (-1.0, 1.0):
        curb = bpy.data.objects.new(f"CausewayCurb_{sign}", m_cw.copy())
        curb.location = (sign * 3.55, cw_mid.y, cw_mid.z + 0.05)
        curb.scale = (0.55, cw_len + 1.4, 0.48)
        curb.rotation_euler = (cw_pitch, 0.0, 0.0)
        curb.data.materials.append(mat_slate)
        world_col.objects.link(curb)
        for py in [sy(-81.0), sy(-76.0), sy(-71.0)]:
            add_box(world_col, f"SanctuaryPiling_{sign}_{py:.1f}", (sign * 3.3, py, -0.75), (0.45, 0.45, 2.2), 0.0, mat_moss)

    # Invisible water-edge safety guard colliders around Causeway & Octagonal Sanctuary Deck
    add_box(world_col, "Col_SanctuaryGuardCW_L", (-3.75, sy(-75.5), 0.7), (0.55, 16.0, 1.5), 0.0, None, collider_list=col_objs)
    add_box(world_col, "Col_SanctuaryGuardCW_R", (3.75, sy(-75.5), 0.7), (0.55, 16.0, 1.5), 0.0, None, collider_list=col_objs)
    # 7-segment octagonal perimeter fence around the Sanctuary Pier (North face facing causeway stays open)
    for seg_i in range(8):
        ang_mid = seg_i * (math.pi * 2.0 / 8.0)
        if math.sin(ang_mid) > 0.90:
            continue
        gx = math.cos(ang_mid) * 8.25
        gy = sy(-90.0) + math.sin(ang_mid) * 8.25
        add_box(world_col, f"Col_SanctuaryRim_{seg_i}", (gx, gy, 0.8), (0.55, 6.8, 1.6), ang_mid, None, collider_list=col_objs)
        add_box(
            world_col,
            f"SanctuaryLowBollard_{seg_i}",
            (math.cos(ang_mid) * 8.05, sy(-90.0) + math.sin(ang_mid) * 8.05, 0.48),
            (0.46, 6.3, 0.28),
            ang_mid,
            mat_moss,
        )

    # 3. Three Crimson-Obsidian Spirit Torii Gates spanning the Sanctuary Approach
    def make_spirit_torii(idx, y_pos, scale=1.0):
        pillar_x = 2.85 * scale
        z_floor = cw_start.z + ((y_pos - cw_start.y) / (cw_end.y - cw_start.y)) * (cw_end.z - cw_start.z)
        h_pillar = 4.9 * scale
        for sign in (-1.0, 1.0):
            px = sign * pillar_x
            add_box(world_col, f"ToriiPlinth_{idx}_{sign}", (px, y_pos, z_floor + 0.28 * scale), (0.85 * scale, 0.85 * scale, 0.65 * scale), 0.0, mat_obsidian)
            bm_p = bmesh.new()
            bmesh.ops.create_cone(bm_p, cap_ends=True, cap_tris=False, segments=12, radius1=0.28 * scale, radius2=0.24 * scale, depth=h_pillar)
            mp = bpy.data.meshes.new(f"ToriiPillar_{idx}_{sign}")
            bm_p.to_mesh(mp)
            bm_p.free()
            po = bpy.data.objects.new(f"ToriiPillar_{idx}_{sign}", mp)
            po.location = (px - sign * 0.08 * scale, y_pos, z_floor + h_pillar * 0.5)
            po.rotation_euler = (0.0, -sign * 0.035, 0.0)
            po.data.materials.append(mat_torii_red)
            world_col.objects.link(po)
            add_box(world_col, f"Col_SanctuaryTorii_{idx}_{sign}", (px, y_pos, z_floor + 1.5), (0.95 * scale, 0.95 * scale, 3.0), 0.0, None, collider_list=col_objs)

        # Lower Nuki tie beam + Central Gakuzuka plaque
        add_box(world_col, f"ToriiNuki_{idx}", (0.0, y_pos, z_floor + 3.75 * scale), (7.2 * scale, 0.32 * scale, 0.34 * scale), 0.0, mat_torii_red)
        add_box(world_col, f"ToriiPlaque_{idx}", (0.0, y_pos, z_floor + 4.30 * scale), (0.62 * scale, 0.38 * scale, 0.82 * scale), 0.0, mat_obsidian)
        add_box(world_col, f"ToriiPlaqueTrim_{idx}", (0.0, y_pos, z_floor + 4.30 * scale), (0.36 * scale, 0.41 * scale, 0.52 * scale), 0.0, mat_gold)

        # Curved top Kasagi + Shimaki lintels (center + upward-swept wings)
        add_box(world_col, f"ToriiShimaki_{idx}", (0.0, y_pos, z_floor + 4.78 * scale), (6.4 * scale, 0.46 * scale, 0.32 * scale), 0.0, mat_torii_red)
        add_box(world_col, f"ToriiKasagiMid_{idx}", (0.0, y_pos, z_floor + 5.05 * scale), (5.8 * scale, 0.62 * scale, 0.28 * scale), 0.0, mat_obsidian)
        for sign in (-1.0, 1.0):
            wing = add_box(world_col, f"ToriiKasagiWing_{idx}_{sign}", (sign * 3.45 * scale, y_pos, z_floor + 5.18 * scale), (1.75 * scale, 0.62 * scale, 0.26 * scale), 0.0, mat_obsidian)
            wing.rotation_euler = (0.0, -sign * 0.19, 0.0)

    make_spirit_torii(0, sy(-83.8), scale=1.08)
    make_spirit_torii(1, sy(-76.8), scale=1.00)
    make_spirit_torii(2, sy(-69.8), scale=1.00)

    # 4. Six Tiered Stone Toro Lanterns with Warm Spirit Flame
    def make_toro_lantern(idx, x, y, z_base):
        add_box(world_col, f"ToroBase_{idx}", (x, y, z_base + 0.18), (0.72, 0.72, 0.36), 0.0, mat_lantern_stone)
        add_box(world_col, f"ToroPost_{idx}", (x, y, z_base + 0.75), (0.34, 0.34, 0.85), 0.0, mat_lantern_stone)
        add_box(world_col, f"ToroDeck_{idx}", (x, y, z_base + 1.24), (0.68, 0.68, 0.18), 0.0, mat_lantern_stone)
        add_box(world_col, f"ToroFlame_{idx}", (x, y, z_base + 1.54), (0.34, 0.34, 0.42), 0.0, mat_amber)
        for sx in (-0.21, 0.21):
            for sy in (-0.21, 0.21):
                add_box(world_col, f"ToroBar_{idx}_{sx}_{sy}", (x + sx, y + sy, z_base + 1.54), (0.08, 0.08, 0.44), 0.0, mat_lantern_stone)
        bm_cap = bmesh.new()
        bmesh.ops.create_cone(bm_cap, cap_ends=True, cap_tris=False, segments=6, radius1=0.62, radius2=0.08, depth=0.38)
        m_cap = bpy.data.meshes.new(f"ToroRoof_{idx}")
        bm_cap.to_mesh(m_cap)
        bm_cap.free()
        cap_o = bpy.data.objects.new(f"ToroRoof_{idx}", m_cap)
        cap_o.location = (x, y, z_base + 1.94)
        cap_o.data.materials.append(mat_lantern_stone)
        world_col.objects.link(cap_o)
        add_box(world_col, f"ToroFinial_{idx}", (x, y, z_base + 2.18), (0.14, 0.14, 0.18), 0.0, mat_gold)
        add_box(world_col, f"Col_Toro_{idx}", (x, y, z_base + 1.0), (0.8, 0.8, 2.2), 0.0, None, collider_list=col_objs)

    lantern_coords = [
        (-4.5, sy(-86.6), 0.35), (4.5, sy(-86.6), 0.35),
        (-3.65, sy(-80.2), 0.28), (3.65, sy(-80.2), 0.28),
        (-3.65, sy(-73.2), 0.14), (3.65, sy(-73.2), 0.14),
    ]
    for idx, (lx, ly, lz) in enumerate(lantern_coords):
        make_toro_lantern(idx, lx, ly, lz)

    # 5. Twin Carved Ancient Spirit-Rune Monolith Steles flanking the Spawn Dais
    for side_idx, (mx, my, mrot) in enumerate([(-6.0, sy(-93.2), 0.52), (6.0, sy(-93.2), -0.52)]):
        add_box(world_col, f"RunePedestal_{side_idx}", (mx, my, 0.50), (1.75, 1.35, 0.44), mrot, mat_moss)
        bm_stele = bmesh.new()
        bmesh.ops.create_cone(bm_stele, cap_ends=True, cap_tris=False, segments=6, radius1=0.68, radius2=0.22, depth=3.5)
        m_stele = bpy.data.meshes.new(f"RuneObelisk_{side_idx}")
        bm_stele.to_mesh(m_stele)
        bm_stele.free()
        ob = bpy.data.objects.new(f"RuneObelisk_{side_idx}", m_stele)
        ob.location = (mx, my, 2.35)
        ob.scale = (1.15, 0.72, 1.0)
        ob.rotation_euler = (-0.06, 0.0, mrot)
        ob.data.materials.append(mat_obsidian)
        world_col.objects.link(ob)

        # Three staggered glowing jade crystal fissures/diamonds along the stele face
        for g_idx, (gz, gscale) in enumerate([(1.75, 0.34), (2.40, 0.44), (3.00, 0.28)]):
            bm_gem = bmesh.new()
            bmesh.ops.create_icosphere(bm_gem, subdivisions=1, radius=gscale)
            m_gem = bpy.data.meshes.new(f"RuneCrystal_{side_idx}_{g_idx}")
            bm_gem.to_mesh(m_gem)
            bm_gem.free()
            gem_o = bpy.data.objects.new(f"RuneCrystal_{side_idx}_{g_idx}", m_gem)
            gem_o.location = (mx, my, gz)
            gem_o.scale = (0.45, 1.35, 1.15)
            gem_o.rotation_euler = (-0.06, 0.0, mrot)
            gem_o.data.materials.append(mat_jade)
            world_col.objects.link(gem_o)
        add_box(world_col, f"Col_RuneStone_{side_idx}", (mx, my, 1.8), (1.8, 1.4, 3.2), mrot, None, collider_list=col_objs)

    # 6. Jagged Basalt Sea-Stack Crescent Grotto surrounding the Sanctuary Cove
    # Notice: kept lower behind y=-98, x in [1..5] so initial camera sightline stays crisp and unblocked!
    rng_cov = random.Random(42)

    def add_basalt_spire(idx, x, y, base_z, radius, height, tilt_x=0.0, tilt_y=0.0):
        bm_b = bmesh.new()
        bmesh.ops.create_cone(bm_b, cap_ends=True, cap_tris=False, segments=7, radius1=radius, radius2=radius * 0.14, depth=height)
        for v in bm_b.verts:
            if v.co.z > -height * 0.4:
                v.co.x += rng_cov.uniform(-0.26, 0.26) * radius
                v.co.y += rng_cov.uniform(-0.26, 0.26) * radius
                if v.co.z > height * 0.35:
                    v.co.z += rng_cov.uniform(-0.45, 0.65)
        mb = bpy.data.meshes.new(f"BasaltSpire_{idx}")
        bm_b.to_mesh(mb)
        bm_b.free()
        bo = bpy.data.objects.new(f"BasaltSpire_{idx}", mb)
        bo.location = (x, y, base_z + height * 0.5)
        bo.rotation_euler = (tilt_x, tilt_y, rng_cov.uniform(0, math.pi))
        bo.data.materials.append(mat_basalt)
        world_col.objects.link(bo)

    spires = [
        # West Sea-Stacks (stepped coastal crags framing without burying the sakura trees)
        (-10.2, sy(-91.5), -1.4, 2.3, 5.4, 0.06, 0.14),
        (-12.0, sy(-94.2), -1.4, 2.6, 7.2, -0.05, 0.10),
        (-8.6, sy(-96.0), -1.4, 2.0, 4.4, -0.08, 0.12),
        (-13.2, sy(-88.2), -1.4, 1.9, 3.8, 0.08, 0.08),
        # East Sea-Stacks
        (10.4, sy(-91.2), -1.4, 2.2, 5.2, 0.05, -0.14),
        (12.2, sy(-94.0), -1.4, 2.5, 6.8, -0.06, -0.10),
        (8.8, sy(-96.0), -1.4, 1.9, 4.2, -0.09, -0.11),
        (13.0, sy(-88.0), -1.4, 1.8, 3.6, 0.06, -0.08),
        # Southern Reef Backdrop (framed cleanly below starting camera ray)
        (-5.6, sy(-98.4), -1.4, 2.0, 4.8, -0.12, 0.06),
        (-2.6, sy(-99.6), -1.4, 1.8, 3.2, -0.08, 0.02),
        (0.2, sy(-99.8), -1.4, 1.7, 2.8, -0.06, -0.02),
        (6.6, sy(-97.8), -1.4, 1.9, 3.8, -0.10, -0.08),
        # Natural mossy rock ledges seating the two flanking cove sakura trees above water
        (-9.8, sy(-86.2), -1.4, 2.1, 2.2, 0.04, 0.06),
        (9.8, sy(-86.0), -1.4, 2.1, 2.2, -0.04, -0.06),
    ]
    for idx, sp in enumerate(spires):
        add_basalt_spire(idx, *sp)

    # 7. Anime Sakura Trees Crowning the Sea-Stack Ledges (clear of rock cones!)
    cove_trees = [
        (0, (-9.8, sy(-86.2), 0.15), 0.54, (0.0, 0.14, 0.6)),
        (1, (9.8, sy(-86.0), 0.15), 0.52, (0.0, -0.14, 2.4)),
        (2, (-9.4, sy(-94.4), 1.9), 0.48, (0.0, 0.12, 4.1)),
    ]
    for tidx, tloc, tsc, trot in cove_trees:
        spawn_sakura_instance(world_col, None, sakura_prefabs, f"Cove_{tidx}", tloc, tsc, trot, variant_idx=tidx, add_col=False)

    # 8. Two Mysterious Spirit-Lantern Skiffs Moored in Open Cove Water Beside the Sanctuary
    for b_idx, (bx, by, brot) in enumerate([(-11.2, sy(-81.8), 0.48), (11.4, sy(-80.5), -0.44)]):
        add_box(world_col, f"SpiritSkiffHull_{b_idx}", (bx, by, -1.08), (6.4, 2.0, 0.72), brot, mat_charred)
        prow_x = bx + math.cos(brot) * 2.85
        prow_y = by + math.sin(brot) * 2.85
        stern_x = bx - math.cos(brot) * 2.4
        stern_y = by - math.sin(brot) * 2.4
        add_box(world_col, f"SpiritSkiffProw_{b_idx}", (prow_x, prow_y, -0.62), (1.3, 1.2, 0.55), brot, mat_charred)
        add_box(world_col, f"SpiritSkiffCanopy_{b_idx}", (stern_x, stern_y, -0.25), (2.2, 1.5, 1.05), brot, mat_obsidian)
        add_box(world_col, f"SpiritSkiffPole_{b_idx}", (prow_x, prow_y, 0.35), (0.14, 0.14, 1.75), brot, mat_charred)
        add_box(world_col, f"SpiritSkiffLantern_{b_idx}", (prow_x + math.cos(brot) * 0.35, prow_y + math.sin(brot) * 0.35, 0.92), (0.34, 0.34, 0.44), brot, mat_jade)


def build_coastal_extensions(world_col, walk_objs, col_objs, tmp_col, sakura_prefabs):
    mat_stone = ensure_material("road_stone", (0.62, 0.60, 0.56), roughness=0.78)
    mat_wood = ensure_material("pier_wood", (0.42, 0.25, 0.13), roughness=0.72)
    mat_post = ensure_material("pier_post", (0.28, 0.16, 0.08), roughness=0.80)
    mat_rail_red = ensure_material("bridge_red", (0.65, 0.12, 0.10), roughness=0.55)
    mat_lantern = ensure_material("lantern_glow", (1.0, 0.82, 0.42), roughness=0.3, emission=(1.0, 0.72, 0.28), emission_strength=2.2)

    # 1. Cobblestone approach roads outside South, North, West, East gates
    add_box(world_col, "SouthApproach", (0.0, -59.5 - DY_WALL, -0.04), (10.5 * CITY_RATIO, 20.0 + DY_WALL * 0.25, 0.14), 0.0, mat_stone, walkable_list=walk_objs)
    add_box(world_col, "NorthApproach", (0.0, 62.5 + DY_WALL, -0.04), (10.5 * CITY_RATIO, 18.0, 0.14), 0.0, mat_stone, walkable_list=walk_objs)
    add_box(world_col, "WestApproach", (-65.0 - DX_WALL, EAST_GATE_Y, -0.04), (18.0, 10.0 * CITY_RATIO, 0.14), 0.0, mat_stone, walkable_list=walk_objs)
    add_box(world_col, "EastApproach", (63.5 + DX_WALL, EAST_GATE_Y, -0.04), (16.0, 10.0 * CITY_RATIO, 0.14), 0.0, mat_stone, walkable_list=walk_objs)

    # 2. Mysterious Sunken Torii Sanctuary Starting Cove beyond the South Gate
    build_mysterious_sanctuary(world_col, walk_objs, col_objs, sakura_prefabs)

    # 3. Arched Red Bridge from East Gate Approach -> East Shrine Islet
    p0 = Vector((69.5 + DX_WALL, EAST_GATE_Y, 0.05))
    p1 = Vector((93.5 + DX_WALL, EAST_GATE_Y, 1.25))
    b_dir = p1 - p0
    b_steps = 12
    seg_len = b_dir.length / b_steps + 0.3
    for i in range(b_steps):
        t = (i + 0.5) / b_steps
        pos = p0.lerp(p1, t)
        pos.z += 2.0 * math.sin(t * math.pi)
        t_next = min(1.0, (i + 1.0) / b_steps)
        t_prev = max(0.0, i / b_steps)
        z_next = p0.lerp(p1, t_next).z + 2.0 * math.sin(t_next * math.pi)
        z_prev = p0.lerp(p1, t_prev).z + 2.0 * math.sin(t_prev * math.pi)
        pitch = -math.atan2(z_next - z_prev, b_dir.length / b_steps)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        m_seg = bpy.data.meshes.new(f"BridgeDeck_{i}")
        bm.to_mesh(m_seg)
        bm.free()

        seg = bpy.data.objects.new(f"BridgeDeck_{i}", m_seg)
        seg.location = (pos.x, pos.y, pos.z - 0.18)
        seg.scale = (seg_len, 5.0, 0.36)
        seg.rotation_euler = (0.0, pitch, 0.0)
        seg.data.materials.append(mat_wood)
        world_col.objects.link(seg)
        w = seg.copy()
        w.data = seg.data.copy()
        walk_objs.append(w)

        for s_idx, sign in enumerate([-1.0, 1.0]):
            rail = bpy.data.objects.new(f"BridgeRail_{i}_{s_idx}", m_seg.copy())
            rail.location = (pos.x, pos.y + sign * 2.4, pos.z + 0.55)
            rail.scale = (seg_len, 0.25, 1.1)
            rail.rotation_euler = (0.0, pitch, 0.0)
            rail.data.materials.append(mat_rail_red)
            world_col.objects.link(rail)
            c = rail.copy()
            c.data = rail.data.copy()
            col_objs.append(c)

        if i % 3 == 1:
            for sign in (-1.0, 1.0):
                add_box(world_col, f"BridgePiling_{i}_{sign}", (pos.x, pos.y + sign * 2.15, -0.5), (0.4, 0.4, pos.z + 2.5), 0.0, mat_post)

    # 4. East Shrine Islet Gazebo (ting 1) + Torii Archway (fang) + All 4 Perimeter Main Gates (fang)
    add_box(world_col, "IsletPlaza", (104.0 + DX_WALL, EAST_GATE_Y, 1.15), (16.0, 16.0, 0.35), 0.0, mat_stone, walkable_list=walk_objs)
    fang_prefab = extract_single_prefab("fang", tmp_col)
    ting_prefab = extract_single_prefab("ting 1", tmp_col)
    if fang_prefab:
        gate_configs = [
            ("South", 0.02 * CITY_RATIO, -53.49 * CITY_RATIO, 0.0),
            ("North", -0.02 * CITY_RATIO, 53.48 * CITY_RATIO, 180.0),
            ("West", -56.99 * CITY_RATIO, 10.47 * CITY_RATIO, 90.0),
            ("East", 56.99 * CITY_RATIO, 10.52 * CITY_RATIO, -90.0),
        ]
        for gname, gx, gy, grot in gate_configs:
            g_obj = fang_prefab.copy()
            g_obj.data = fang_prefab.data.copy()
            g_obj.location = (gx, gy, 0.0)
            g_obj.rotation_euler = (0.0, 0.0, math.radians(grot))
            world_col.objects.link(g_obj)

            # Side pillar colliders leaving the wide central archway unobstructed
            rad = math.radians(grot)
            px_off = math.cos(rad) * 4.4 * CITY_RATIO
            py_off = math.sin(rad) * 4.4 * CITY_RATIO
            add_box(
                world_col,
                f"FangGateCol_{gname}_L",
                (gx - px_off, gy - py_off, 3.0 * CITY_RATIO),
                (2.2 * CITY_RATIO, 4.0 * CITY_RATIO, 6.0 * CITY_RATIO),
                rad,
                None,
                collider_list=col_objs,
            )
            add_box(
                world_col,
                f"FangGateCol_{gname}_R",
                (gx + px_off, gy + py_off, 3.0 * CITY_RATIO),
                (2.2 * CITY_RATIO, 4.0 * CITY_RATIO, 6.0 * CITY_RATIO),
                rad,
                None,
                collider_list=col_objs,
            )

        # East Shrine Islet entrance archway (kept at original human scale on the outer islet)
        f_obj = fang_prefab.copy()
        f_obj.data = fang_prefab.data.copy()
        f_obj.location = (95.0 + DX_WALL, EAST_GATE_Y, 1.25)
        f_obj.scale = (1.0 / CITY_RATIO, 1.0 / CITY_RATIO, 1.0 / CITY_RATIO)
        f_obj.rotation_euler = (0.0, 0.0, math.radians(90))
        world_col.objects.link(f_obj)
        add_box(world_col, "IsletFangL", (95.0 + DX_WALL, EAST_GATE_Y - 4.3, 4.5), (2.4, 1.8, 6.5), 0.0, None, collider_list=col_objs)
        add_box(world_col, "IsletFangR", (95.0 + DX_WALL, EAST_GATE_Y + 4.3, 4.5), (2.4, 1.8, 6.5), 0.0, None, collider_list=col_objs)
    if ting_prefab:
        t_obj = ting_prefab.copy()
        t_obj.data = ting_prefab.data.copy()
        t_obj.location = (106.0 + DX_WALL, EAST_GATE_Y, 1.25)
        t_obj.scale = (1.0 / CITY_RATIO, 1.0 / CITY_RATIO, 1.0 / CITY_RATIO)
        world_col.objects.link(t_obj)
        add_box(world_col, "IsletTingCol", (106.0 + DX_WALL, EAST_GATE_Y, 4.5), (7.0, 7.0, 6.5), 0.0, None, collider_list=col_objs)

    # 5. Coastal Anime Sakura Trees (Jabami Sakura) & Shoreline Rocks outside the walls
    mat_rock = ensure_material("coastal_boulder", (0.44, 0.43, 0.41), roughness=0.88)

    rng = random.Random(7)

    trees = [
        (-18 * CITY_RATIO, -64 - DY_WALL, 0.54), (18 * CITY_RATIO, -64 - DY_WALL, 0.54),
        (-38 * CITY_RATIO, -62 - DY_WALL, 0.60), (38 * CITY_RATIO, -62 - DY_WALL, 0.58),
        (-68 - DX_WALL, -28 * CITY_RATIO, 0.56), (-68 - DX_WALL, -4 * CITY_RATIO, 0.60),
        (-68 - DX_WALL, 28 * CITY_RATIO, 0.54), (-65 - DX_WALL, 48 * CITY_RATIO, 0.58),
        (-28 * CITY_RATIO, 64 + DY_WALL, 0.56), (24 * CITY_RATIO, 64 + DY_WALL, 0.56), (48 * CITY_RATIO, 62 + DY_WALL, 0.60),
        (66 + DX_WALL, -34 * CITY_RATIO, 0.54), (66 + DX_WALL, -10 * CITY_RATIO, 0.58),
        (66 + DX_WALL, 32 * CITY_RATIO, 0.56), (65 + DX_WALL, 48 * CITY_RATIO, 0.58),
        (97.5 + DX_WALL, 1.8 + DY_EAST, 0.42), (111.0 + DX_WALL, 1.8 + DY_EAST, 0.44),
        (110.5 + DX_WALL, 19.2 + DY_EAST, 0.44), (97.5 + DX_WALL, 19.2 + DY_EAST, 0.42),
    ]
    for idx, (tx, ty, sc) in enumerate(trees):
        tz = terrain_height(tx, ty)
        if tz > -0.7:
            spawn_sakura_instance(
                world_col,
                col_objs,
                sakura_prefabs,
                f"Coast_{idx}",
                (tx, ty, tz),
                sc,
                (0.0, 0.0, rng.uniform(0.0, math.pi * 2.0)),
                variant_idx=idx,
                add_col=True,
                col_radius=0.55,
            )

    rocks = [
        (-62 - DX_WALL, -62 - DY_WALL, 2.5), (62 + DX_WALL, -62 - DY_WALL, 2.4),
        (-78 - DX_WALL, -22 * CITY_RATIO, 2.8), (-78 - DX_WALL, 36 * CITY_RATIO, 2.6),
        (-52 * CITY_RATIO, 70 + DY_WALL, 2.4), (52 * CITY_RATIO, 70 + DY_WALL, 2.6),
        (76 + DX_WALL, -24 * CITY_RATIO, 2.5), (76 + DX_WALL, 38 * CITY_RATIO, 2.3),
        (114 + DX_WALL, 18 + DY_EAST, 2.4), (114 + DX_WALL, 1 + DY_EAST, 2.2), (94 + DX_WALL, 22 + DY_EAST, 2.0),
        (-26 * CITY_RATIO, -72 - DY_WALL, 2.1), (26 * CITY_RATIO, -72 - DY_WALL, 2.2),
    ]
    for idx, (rx, ry, sc) in enumerate(rocks):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=sc)
        for v in bm.verts:
            v.co.x *= rng.uniform(0.85, 1.25)
            v.co.y *= rng.uniform(0.85, 1.25)
            v.co.z *= rng.uniform(0.55, 0.85)
        mr = bpy.data.meshes.new(f"CoastRock_{idx}")
        bm.to_mesh(mr)
        bm.free()
        ro = bpy.data.objects.new(f"CoastRock_{idx}", mr)
        ro.location = (rx, ry, terrain_height(rx, ry) + 0.1)
        ro.rotation_euler = (0.0, 0.0, rng.uniform(0, 6.28))
        ro.data.materials.append(mat_rock)
        world_col.objects.link(ro)


def bring_original_city_and_colliders(orig_meshes, world_col, walk_objs, col_objs):
    """Transform the exact original demo 02.blend city centered at (0,0) * 3.5x without moving buildings."""
    xform = Matrix.Scale(CITY_SCALE, 4) @ Matrix.Translation((-RAW_CENTER_X, -RAW_CENTER_Y, 0.0))
    depsgraph = bpy.context.evaluated_depsgraph_get()

    for o in orig_meshes:
        eval_obj = o.evaluated_get(depsgraph)
        baked_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
        mw_orig = o.matrix_world.copy()

        # Compute exact scaled world bounds from baked mesh (includes ARRAY/MIRROR modifiers!)
        min_v = Vector((float("inf"), float("inf"), float("inf")))
        max_v = Vector((float("-inf"), float("-inf"), float("-inf")))
        full_mw = xform @ mw_orig
        for v in baked_mesh.vertices:
            wv = full_mw @ v.co
            min_v.x = min(min_v.x, wv.x)
            min_v.y = min(min_v.y, wv.y)
            min_v.z = min(min_v.z, wv.z)
            max_v.x = max(max_v.x, wv.x)
            max_v.y = max(max_v.y, wv.y)
            max_v.z = max(max_v.z, wv.z)

        min_z, max_z = min_v.z, max_v.z
        dim_x = max_v.x - min_v.x
        dim_y = max_v.y - min_v.y
        dim_z = max_z - min_z

        dup = bpy.data.objects.new(f"Orig_{o.name}", baked_mesh)
        dup.matrix_world = full_mw
        world_col.objects.link(dup)

        # Flat street/curb/step slabs become WalkableSurface if near ground
        if min_z < 0.35 * CITY_RATIO and max_z < 0.45 * CITY_RATIO and max(dim_x, dim_y) > 0.6:
            w = dup.copy()
            w.data = dup.data.copy()
            walk_objs.append(w)

        # Vertical walls/pillars/solid blocks at samurai waist height become ObstacleColliders
        # Overhead lintels/beams/arches (min_z >= 1.35m) and flat ground slabs stay unobstructed!
        if min_z < 1.35 and max_z > 0.42 * CITY_RATIO and dim_z > 0.25:
            c = dup.copy()
            c.data = dup.data.copy()
            col_objs.append(c)


def merge_visual_world_by_material(world_col):
    meshes = [
        o for o in world_col.objects
        if o.type == "MESH"
        and not o.name.startswith("SakuraInst_")
        and not o.name.startswith("Col_")
        and not o.name.startswith("FangGateCol_")
        and not o.name.startswith("IsletFang")
        and not o.name.startswith("IsletTingCol")
        and not o.name.startswith("TreeCol_")
    ]
    if not meshes:
        return
    for o in meshes:
        o.data = o.data.copy()
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    merged.name = "CoastalIslandWorld"
    bpy.ops.mesh.separate(type="MATERIAL")


def main():
    os.makedirs(os.path.dirname(OUT_WORLD_GLB), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_LANDMARKS_JSON), exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=DEMO_BLEND)

    def is_original_courtyard_tree(o):
        if o.type != "MESH" or not o.data:
            return False
        mats = {m.name for m in o.data.materials if m}
        return mats == {"leaf", "deep wood"}

    def should_skip_original_mesh(o):
        col_names = {c.name for c in o.users_collection}
        # Remove the two interior 'fang' archways along the central avenue
        if "fang" in col_names:
            return True
        # Remove all 4 stone gatehouses while preserving the 8 long straight perimeter wall segments
        if "gate" in col_names and max(o.dimensions) < 5.0:
            return True
        # Replace all original courtyard trees with Jabami Anime Sakura trees
        if is_original_courtyard_tree(o):
            return True
        return False

    orig_courtyard_trees = [
        o for o in bpy.data.objects
        if is_original_courtyard_tree(o) and len(o.users_collection) > 0
    ]

    orig_meshes = [
        o for o in bpy.data.objects
        if o.type == "MESH" and o.data and o.name != "平面.032"
        and len(o.users_collection) > 0
        and not should_skip_original_mesh(o)
    ]

    tmp_col = bpy.data.collections.new("PrefabsTmp")
    bpy.context.scene.collection.children.link(tmp_col)
    world_col = bpy.data.collections.new("ExportWorld")
    bpy.context.scene.collection.children.link(world_col)
    col_col = bpy.data.collections.new("ExportColliders")
    bpy.context.scene.collection.children.link(col_col)

    sakura_prefabs = load_sakura_prefabs(tmp_col)

    walk_objs = []
    col_objs = []

    build_island_terrain(world_col, walk_objs)
    build_coastal_extensions(world_col, walk_objs, col_objs, tmp_col, sakura_prefabs)
    bring_original_city_and_colliders(orig_meshes, world_col, walk_objs, col_objs)

    # Replace all 24 original courtyard trees inside the walled city with scaled Jabami Sakura instances
    xform = Matrix.Scale(CITY_SCALE, 4) @ Matrix.Translation((-RAW_CENTER_X, -RAW_CENTER_Y, 0.0))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    rng_city = random.Random(21)
    for c_idx, ct in enumerate(orig_courtyard_trees):
        ev = ct.evaluated_get(depsgraph)
        bm_tmp = bpy.data.meshes.new_from_object(ev)
        full_mw = xform @ ct.matrix_world
        pts = [full_mw @ v.co for v in bm_tmp.vertices]
        bpy.data.meshes.remove(bm_tmp)
        if not pts:
            continue
        cx = (min(p.x for p in pts) + max(p.x for p in pts)) * 0.5
        cy = (min(p.y for p in pts) + max(p.y for p in pts)) * 0.5
        cz = max(0.0, min(p.z for p in pts))
        csc = rng_city.uniform(0.30, 0.35)
        spawn_sakura_instance(
            world_col,
            col_objs,
            sakura_prefabs,
            f"City_{c_idx}",
            (cx, cy, cz),
            csc,
            (0.0, 0.0, rng_city.uniform(0.0, math.pi * 2.0)),
            variant_idx=c_idx,
            add_col=True,
            col_radius=0.42,
        )

    # Remove placeholder-only collider meshes from ExportWorld before merging visuals
    for obj in list(world_col.objects):
        if obj.name.startswith("Col_") or obj.name.startswith("FangGateCol_") or obj.name.startswith("IsletFang") or obj.name.startswith("IsletTingCol") or obj.name.startswith("TreeCol_"):
            world_col.objects.unlink(obj)

    merge_visual_world_by_material(world_col)

    # Join WalkableSurface
    for idx, w in enumerate(walk_objs):
        w.name = f"Walk_{idx}"
        col_col.objects.link(w)
    bpy.ops.object.select_all(action="DESELECT")
    for w in walk_objs:
        w.select_set(True)
    bpy.context.view_layer.objects.active = walk_objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(walk_objs) > 1:
        bpy.ops.object.join()
    walk_merged = bpy.context.view_layer.objects.active
    walk_merged.name = "WalkableSurface"
    walk_merged.data.materials.clear()

    # Join ObstacleColliders
    for idx, c in enumerate(col_objs):
        c.name = f"Col_{idx}"
        col_col.objects.link(c)
    bpy.ops.object.select_all(action="DESELECT")
    for c in col_objs:
        c.select_set(True)
    bpy.context.view_layer.objects.active = col_objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(col_objs) > 1:
        bpy.ops.object.join()
    col_merged = bpy.context.view_layer.objects.active
    col_merged.name = "ObstacleColliders"
    col_merged.data.materials.clear()

    # Export World GLB
    bpy.ops.object.select_all(action="DESELECT")
    for o in world_col.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = list(world_col.objects)[0]
    bpy.ops.export_scene.gltf(
        filepath=OUT_WORLD_GLB,
        export_format="GLB",
        use_selection=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )

    # Export Colliders GLB
    bpy.ops.object.select_all(action="DESELECT")
    walk_merged.select_set(True)
    col_merged.select_set(True)
    bpy.context.view_layer.objects.active = walk_merged
    bpy.ops.export_scene.gltf(
        filepath=OUT_COLLIDERS_GLB,
        export_format="GLB",
        use_selection=True,
        export_materials="NONE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )

    # Convert Blender (x, y, z) -> Three.js (x, z, -y) for landmark metadata
    def to_three(x, y, z):
        return [round(x, 2), round(z, 2), round(-y, 2)]

    landmarks = {
        "spawn": {"position": to_three(0.0, -90.0 - DY_WALL, 0.65), "rotationY": math.pi},
        "waterLevel": WATER_Z,
        "landmarks": [
            {
                "id": "harbor_pier",
                "title": "Sunken Torii Sanctuary",
                "zone": "Spirit-Gate Cove",
                "subtitle": "Moonstone Dais & South Approach",
                "description": "Awaken upon the mossy Moonstone Dais cradled by coastal basalt sea-stacks, drifting spirit wisps, and crimson Torii gates guarding the South Sea Gate.",
                "position": to_three(0.0, -86.5 - DY_WALL, 0.55),
                "bubbleHeight": 5.2,
                "radius": 9.0,
                "cameraOffset": [14, 10, 16]
            },
            {
                "id": "iron_forge",
                "title": "South-West Blacksmith",
                "zone": "Craft Quarter",
                "subtitle": "Anvil & Timber Lane",
                "description": "Just inside the South-West wall, ironworkers and stone masons keep the city gates and tools forged.",
                "position": to_three(-20.8 * CITY_RATIO, -47.3 * CITY_RATIO, 0.0),
                "bubbleHeight": round(6.5 * CITY_RATIO, 1),
                "radius": 9.0,
                "cameraOffset": [15, 11, 16]
            },
            {
                "id": "spice_market",
                "title": "South-East Bazaar",
                "zone": "Merchant District",
                "subtitle": "Market Square & Gazebo",
                "description": "Open-air market stalls and a shady resting pavilion sit beside the main avenue in the south-eastern quarter.",
                "position": to_three(22.9 * CITY_RATIO, -19.5 * CITY_RATIO, 0.0),
                "bubbleHeight": round(6.0 * CITY_RATIO, 1),
                "radius": 9.5,
                "cameraOffset": [16, 12, 17]
            },
            {
                "id": "grand_market",
                "title": "North Grand Market",
                "zone": "Central Boulevard",
                "subtitle": "Archway & Tea Shops",
                "description": "At the crossroads beyond the crimson Paifang archways, merchants gather along the wide northern avenue.",
                "position": to_three(-11.9 * CITY_RATIO, 22.6 * CITY_RATIO, 0.0),
                "bubbleHeight": round(7.0 * CITY_RATIO, 1),
                "radius": 9.5,
                "cameraOffset": [16, 12, 17]
            },
            {
                "id": "grand_pagoda",
                "title": "Three-Tier Pagoda (Lou)",
                "zone": "North-East Citadel",
                "subtitle": "Tallest Landmark (20m)",
                "description": "Rising three stories above the north-eastern courtyard, the grand pagoda commands views across all four city walls and the sea.",
                "position": to_three(26.2 * CITY_RATIO, 22.8 * CITY_RATIO, 0.0),
                "bubbleHeight": round(17.0 * CITY_RATIO, 1),
                "radius": 10.5,
                "cameraOffset": [21, 17, 23]
            },
            {
                "id": "sun_temple",
                "title": "East Courtyard Temple",
                "zone": "North-East Citadel",
                "subtitle": "Sanctuary & Bamboo Garden",
                "description": "Tucked beside the North-East watchtower and pagoda, this walled temple courtyard offers serene shade.",
                "position": to_three(26.3 * CITY_RATIO, 40.3 * CITY_RATIO, 0.0),
                "bubbleHeight": round(6.5 * CITY_RATIO, 1),
                "radius": 9.5,
                "cameraOffset": [16, 12, 17]
            },
            {
                "id": "pond_temple",
                "title": "Lotus Pond Temple",
                "zone": "North-West Citadel",
                "subtitle": "Reflecting Water Courtyard",
                "description": "An ancient sanctuary in the north-west corner featuring a calm stone reflecting pool and manicured garden.",
                "position": to_three(-43.8 * CITY_RATIO, 40.2 * CITY_RATIO, 0.0),
                "bubbleHeight": round(6.5 * CITY_RATIO, 1),
                "radius": 9.5,
                "cameraOffset": [16, 12, 17]
            },
            {
                "id": "islet_shrine",
                "title": "East Ocean Shrine Islet",
                "zone": "Outer Islet",
                "subtitle": "Beyond the East Gate Bridge",
                "description": "Exit through the East Gate and cross the red arched bridge over turquoise swells to reach the outer blossom shrine.",
                "position": to_three(106.0 + DX_WALL, EAST_GATE_Y, 1.25),
                "bubbleHeight": 10.5,
                "radius": 8.0,
                "cameraOffset": [15, 11, 15]
            }
        ]
    }
    with open(OUT_LANDMARKS_JSON, "w", encoding="utf-8") as f:
        json.dump(landmarks, f, indent=2)

    world_mb = os.path.getsize(OUT_WORLD_GLB) / (1024 * 1024)
    col_mb = os.path.getsize(OUT_COLLIDERS_GLB) / (1024 * 1024)
    print(f"[DONE] Exported {OUT_WORLD_GLB} ({world_mb:.2f} MB), draw-call meshes={len(world_col.objects)}")
    print(f"[DONE] Exported {OUT_COLLIDERS_GLB} ({col_mb:.2f} MB)")


if __name__ == "__main__":
    main()
