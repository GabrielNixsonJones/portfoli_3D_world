import bpy
import bmesh
import json
import math
import os
import random
from mathutils import Vector, Matrix

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SAKURA_GLB = os.path.join(ROOT_DIR, "jabami_anime_sakura_blossom.glb")
NATURE_GLB = os.path.join(ROOT_DIR, "Nature_Library_1087.glb")
OUT_WORLD_GLB = os.path.join(ROOT_DIR, "public", "models", "island_world.glb")
OUT_COLLIDERS_GLB = os.path.join(ROOT_DIR, "public", "models", "island_colliders.glb")
OUT_LANDMARKS_JSON = os.path.join(ROOT_DIR, "src", "data", "generated_landmarks.json")

WATER_Z = -1.35

# Stairway & boardwalk corridors depressed slightly below terrain deck so ramps never clip steps
STAIR_CORRIDORS = [
    # (x0, y0, x1, y1, half_width)
    (0.0, -23.0, 0.0, -9.0, 4.4),      # South Lower -> Mid Plaza Grand Stairs
    (0.0, 14.5, 0.0, 31.0, 4.4),       # Mid Plaza -> Summit Citadel Grand Stairs
    (-19.5, 2.0, -34.5, 2.0, 3.6),     # Mid Plaza -> West Lookout Bluff Ramp/Stairs
    (-21.0, 13.5, -23.5, 24.5, 3.4),   # Mid Plaza -> Upper-West Shrine Stairs
    (12.5, -30.0, 21.0, -23.0, 3.4),   # Lower Village -> Bridge Approach
]


def smoothstep(e0, e1, v):
    if abs(e1 - e0) < 1e-6:
        return 1.0 if v >= e1 else 0.0
    t = max(0.0, min(1.0, (v - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def ensure_material(
    name,
    color,
    roughness=0.72,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    use_vcol=False,
):
    mat = bpy.data.materials.get(name)
    if not mat:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        if use_vcol:
            vcol = nt.nodes.new("ShaderNodeVertexColor")
            vcol.layer_name = "Col"
            nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_materials():
    return {
        "terrain": ensure_material("VillageTerrainMat", (0.3, 0.5, 0.25), roughness=0.88, use_vcol=True),
        "waterfall": ensure_material(
            "WaterfallMat",
            (0.6, 0.9, 1.0),
            roughness=0.22,
            emission=(0.35, 0.78, 0.95),
            emission_strength=0.55,
            use_vcol=True,
        ),
        "waterfall_stream": ensure_material(
            "WaterfallStreamMat",
            (0.42, 0.84, 0.98),
            roughness=0.22,
            emission=(0.35, 0.78, 0.95),
            emission_strength=0.55,
        ),
        "stone_plinth": ensure_material("ishigaki_stone", (0.28, 0.31, 0.35), roughness=0.86),
        "stone_path": ensure_material("cobble_path", (0.48, 0.49, 0.52), roughness=0.82),
        "stone_step": ensure_material("stair_stone", (0.58, 0.58, 0.59), roughness=0.78),
        "plaster": ensure_material("shikkui_plaster", (0.93, 0.90, 0.84), roughness=0.76),
        "timber": ensure_material("dark_timber", (0.16, 0.11, 0.08), roughness=0.74),
        "wood_warm": ensure_material("warm_cedar", (0.42, 0.24, 0.13), roughness=0.72),
        "roof_slate": ensure_material("slate_tile_roof", (0.12, 0.15, 0.20), roughness=0.58, metallic=0.06),
        "roof_teal": ensure_material("teal_tile_roof", (0.10, 0.24, 0.27), roughness=0.56, metallic=0.06),
        "roof_trim": ensure_material("roof_ridge_trim", (0.22, 0.25, 0.30), roughness=0.50, metallic=0.10),
        "lacquer_red": ensure_material("lacquer_crimson", (0.64, 0.11, 0.10), roughness=0.46),
        "gold": ensure_material("temple_gold", (0.86, 0.68, 0.28), roughness=0.32, metallic=0.72),
        "shoji_glow": ensure_material(
            "shoji_warm_glow",
            (1.0, 0.76, 0.36),
            roughness=0.38,
            emission=(1.0, 0.60, 0.16),
            emission_strength=1.45,
        ),
        "lantern_glow": ensure_material(
            "lantern_glow",
            (1.0, 0.80, 0.40),
            roughness=0.28,
            emission=(1.0, 0.65, 0.20),
            emission_strength=1.95,
        ),
        "jade": ensure_material(
            "spirit_jade",
            (0.24, 0.96, 0.84),
            roughness=0.22,
            emission=(0.24, 0.96, 0.84),
            emission_strength=3.4,
        ),
        "obsidian": ensure_material("sanctuary_obsidian", (0.09, 0.10, 0.13), roughness=0.44, metallic=0.18),
        "moss_stone": ensure_material("sanctuary_moss_stone", (0.19, 0.29, 0.23), roughness=0.86),
        "slate_dark": ensure_material("sanctuary_slate", (0.17, 0.20, 0.24), roughness=0.72, metallic=0.08),
        "sail_cloth": ensure_material("sail_canvas", (0.94, 0.90, 0.81), roughness=0.84),
        "awning_teal": ensure_material("market_awning_teal", (0.16, 0.38, 0.44), roughness=0.78),
        "awning_red": ensure_material("market_awning_red", (0.68, 0.18, 0.16), roughness=0.78),
    }


def terrain_height(x, y):
    """Multi-tiered organic Japanese coastal mountain island with sandy bays and waterfall gorge."""
    # Main island radial envelope with organic bays and promontories
    rx = 66.0 + 5.5 * math.sin(y * 0.05) + 4.0 * math.cos((x + y) * 0.04)
    ry = 60.0 + 5.0 * math.cos(x * 0.055)
    r_main = math.hypot(x / rx, y / ry)

    # Extra rocky peninsula headlands (West Lookout, East Cliff Pagoda, South-West Cove Wing)
    r_west_head = math.hypot((x + 44.0) / 18.0, (y - 2.0) / 18.0)
    r_east_pen = math.hypot((x - 48.0) / 16.5, (y + 23.0) / 16.5)
    r_south_pier = math.hypot(x / 10.5, (y + 49.0) / 11.0)

    # Base sea-bed & shoreline rise from -4.2m -> +1.4m
    base_land = -4.2 + 5.6 * (1.0 - smoothstep(0.74, 1.03, min(r_main, r_west_head * 0.96, r_east_pen * 0.96, r_south_pier)))

    # Sand beach coves softening South-West (-26, -42) and South-East (46, -42)
    d_sw_beach = math.hypot((x + 25.0) / 18.0, (y + 42.0) / 12.0)
    if d_sw_beach < 1.0 and base_land < 1.5:
        beach_h = -1.6 + 2.4 * (1.0 - smoothstep(0.45, 1.0, d_sw_beach))
        base_land = max(base_land, beach_h)

    # Tiered rocky mountain terraces rising Northward (each blends from base_land -> terrace elevation!)
    z = base_land

    # East Cliff Peninsula plateau (+48, -23 -> z=2.8)
    e_pen_mask = 1.0 - smoothstep(0.60, 0.96, math.hypot((x - 48.0) / 14.5, (y + 23.0) / 14.0))
    if e_pen_mask > 0.0:
        z = max(z, base_land + (2.8 - base_land) * e_pen_mask)

    # Tier 2: Middle Village Plateau (x in [-24, 24], y in [-14, 23] -> z = 6.2m)
    dx_t2 = max(0.0, abs(x) - 21.5)
    dy_t2 = max(0.0, -10.5 - y, y - 22.0)
    t2_mask = 1.0 - smoothstep(0.0, 6.2, math.hypot(dx_t2, dy_t2))
    if t2_mask > 0.0:
        z = max(z, base_land + (6.2 - base_land) * t2_mask)

    # West Lookout Cliff Bluff (x in [-52, -32], y in [-9, 13] -> z = 8.4m) + connecting ridge
    dx_wb = max(0.0, abs(x + 42.0) - 9.0)
    dy_wb = max(0.0, abs(y - 2.0) - 10.5)
    wb_mask = 1.0 - smoothstep(0.0, 5.5, math.hypot(dx_wb, dy_wb))
    if wb_mask > 0.0:
        z = max(z, base_land + (8.4 - base_land) * wb_mask)

    # Ridge bridge linking Mid Terrace (-22, 2) -> West Bluff (-33, 2)
    dx_wr = max(0.0, x + 22.0, -34.0 - x)
    dy_wr = max(0.0, abs(y - 2.0) - 4.2)
    wr_mask = 1.0 - smoothstep(0.0, 4.0, math.hypot(dx_wr, dy_wr))
    if wr_mask > 0.0:
        t_ridge = smoothstep(-20.0, -34.0, x)
        ridge_z = 6.2 + (8.4 - 6.2) * t_ridge
        z = max(z, base_land + (ridge_z - base_land) * wr_mask)

    # Upper-West Shrine Terrace (x in [-32, -13], y in [22, 38] -> z = 9.4m)
    dx_uw = max(0.0, abs(x + 22.5) - 9.0)
    dy_uw = max(0.0, abs(y - 30.0) - 7.5)
    uw_mask = 1.0 - smoothstep(0.0, 5.2, math.hypot(dx_uw, dy_uw))
    if uw_mask > 0.0:
        z = max(z, base_land + (9.4 - base_land) * uw_mask)

    # Tier 3: Summit Citadel Plateau (x in [-22, 25], y in [28, 52] -> z = 13.4m)
    dx_t3 = max(0.0, -19.5 - x, x - 24.5)
    dy_t3 = max(0.0, 30.0 - y, y - 50.0)
    t3_mask = 1.0 - smoothstep(0.0, 6.0, math.hypot(dx_t3, dy_t3))
    if t3_mask > 0.0:
        z = max(z, base_land + (13.4 - base_land) * t3_mask)

    # East-North Ridge backing the Waterfall Cliff (x in [25, 45], y in [9.5, 38] -> z = 12.2m)
    dx_ef = max(0.0, 25.0 - x, x - 44.0)
    dy_ef = max(0.0, 9.5 - y, y - 38.0)
    ef_mask = 1.0 - smoothstep(0.0, 4.5, math.hypot(dx_ef, dy_ef))
    if ef_mask > 0.0:
        z = max(z, base_land + (12.2 - base_land) * ef_mask)

    # Subtle natural undulation on open coastal edges (never inside building plazas or stairs)
    if z > -0.6 and t2_mask < 0.8 and t3_mask < 0.8 and wb_mask < 0.8:
        z += 0.14 * math.sin(x * 0.22) * math.cos(y * 0.20)

    # Carve dramatic East Waterfall Plunge Gorge & Lagoon Channel connecting cleanly out to the South Sea!
    if x > 18.0 and y < 10.0:
        gorge_cx = 30.5 + 1.2 * math.sin(y * 0.08)
        gorge_w = 8.8 if y > -26.0 else 11.5
        d_gorge = abs(x - gorge_cx) / gorge_w
        if y < 9.2 and d_gorge < 1.35:
            cut_mask = (1.0 - smoothstep(0.45, 1.28, d_gorge)) * smoothstep(9.2, 4.5, y)
            z = z * (1.0 - cut_mask) + (-3.4) * cut_mask

    # Smooth stair-bed slope along STAIR_CORRIDORS so terrain never pokes through stone steps
    for sx0, sy0, sx1, sy1, hw in STAIR_CORRIDORS:
        vx, vy = sx1 - sx0, sy1 - sy0
        seg_l2 = vx * vx + vy * vy
        if seg_l2 > 1e-4:
            t_proj = ((x - sx0) * vx + (y - sy0) * vy) / seg_l2
            if -0.05 <= t_proj <= 1.05:
                px = sx0 + t_proj * vx
                py = sy0 + t_proj * vy
                d_perp = math.hypot(x - px, y - py)
                if d_perp < hw:
                    blend = 1.0 - smoothstep(hw * 0.65, hw, d_perp)
                    # Gently lower ground under stone stair bedding
                    z = min(z, z * (1.0 - blend * 0.35) + (z - 0.8) * (blend * 0.35))

    # Gently carve South Arrival Harbor Cove mouth right under the pier
    if abs(x) < 15.0 and y < -48.5:
        cove_cut = (1.0 - smoothstep(6.0, 14.5, abs(x))) * smoothstep(-47.5, -53.0, y)
        z = min(z, -2.5 * cove_cut + z * (1.0 - cove_cut))

    # Submerged Sanctuary reef shelf under pier dais (x=0, y=-78)
    d_re = math.hypot(x / 16.0, (y + 78.0) / 15.0)
    if d_re < 1.2:
        z = max(z, -1.75 - 1.8 * smoothstep(0.55, 1.15, d_re))

    return z


def add_box(col, name, center, size, rot_euler=(0.0, 0.0, 0.0), mat=None, walkable_list=None, collider_list=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.scale = size
    obj.rotation_euler = rot_euler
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


def add_cylinder(col, name, center, radius1, radius2, height, segments=12, rot_euler=(0.0, 0.0, 0.0), mat=None, walkable_list=None, collider_list=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=height,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.rotation_euler = rot_euler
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


def build_island_terrain(world_col, walk_objs, mats):
    bm = bmesh.new()
    color_layer = bm.loops.layers.color.new("Col")
    nx, ny = 188, 184
    min_x, max_x = -82.0, 82.0
    min_y, max_y = -98.0, 78.0

    verts_grid = []
    for iy in range(ny + 1):
        row = []
        y = min_y + (max_y - min_y) * (iy / ny)
        for ix in range(nx + 1):
            x = min_x + (max_x - min_x) * (ix / nx)
            z = terrain_height(x, y)
            row.append(bm.verts.new((x, y, z)))
        verts_grid.append(row)

    c_sand = Vector((0.89, 0.80, 0.58))
    c_wet_sand = Vector((0.68, 0.60, 0.44))
    c_grass = Vector((0.30, 0.56, 0.23))
    c_grass_rich = Vector((0.23, 0.46, 0.20))
    c_rock = Vector((0.27, 0.30, 0.34))
    c_plaza = Vector((0.34, 0.39, 0.31))

    bm.verts.ensure_lookup_table()
    for iy in range(ny):
        for ix in range(nx):
            v00 = verts_grid[iy][ix]
            v10 = verts_grid[iy][ix + 1]
            v11 = verts_grid[iy + 1][ix + 1]
            v01 = verts_grid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True

    bm.faces.ensure_lookup_table()
    bm.normal_update()

    for f in bm.faces:
        fn = f.normal
        slope = 1.0 - max(0.0, min(1.0, fn.z))  # 0 flat -> 1 vertical cliff
        rock_blend = smoothstep(0.18, 0.38, slope)

        for loop in f.loops:
            co = loop.vert.co
            sand_t = smoothstep(-0.45, 0.45, co.z)
            base_g = c_grass.lerp(c_grass_rich, 0.5 + 0.5 * math.sin(co.x * 0.14) * math.cos(co.y * 0.14))
            col = c_wet_sand.lerp(c_sand, smoothstep(-1.45, -0.35, co.z)).lerp(base_g, sand_t)

            # Subtle earthy plaza tones inside flat village centers
            in_t2 = abs(co.x) < 19.0 and -10.0 < co.y < 19.0
            in_t3 = abs(co.x) < 16.0 and 31.0 < co.y < 49.0
            if (in_t2 or in_t3) and slope < 0.14:
                col = col.lerp(c_plaza, 0.35)

            # Cliff slopes & steep gorge faces become cool slate cliff stone
            col = col.lerp(c_rock, rock_blend)
            if co.z < -0.85:
                col = col.lerp(c_rock, smoothstep(-0.85, -2.0, co.z) * 0.60)
            loop[color_layer] = (col.x, col.y, col.z, 1.0)

    mesh = bpy.data.meshes.new("IslandTerrain")
    bm.to_mesh(mesh)
    bm.free()

    terrain = bpy.data.objects.new("IslandTerrain", mesh)
    world_col.objects.link(terrain)
    terrain.data.materials.append(mats["terrain"])

    walk_copy = terrain.copy()
    walk_copy.data = terrain.data.copy()
    walk_copy.name = "Walk_Terrain"
    walk_objs.append(walk_copy)


def build_curved_roof(
    col,
    name,
    base_center,
    w,
    d,
    peak_h,
    overhang=1.1,
    flare=0.45,
    mat_roof=None,
    mat_trim=None,
    mat_wood=None,
    mat_gold=None,
    rot_z=0.0,
    is_square_pagoda=False,
    spire_h=0.0,
):
    """Build a curved Japanese irimoya/pagoda roof with upturned corners, under-eaves, ridge beam, and optional gold spire."""
    cx, cy, cz = base_center
    rot_m = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z")

    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    nx, ny = 8, 8

    bm = bmesh.new()
    grid = []
    thickness = 0.24
    for iy in range(ny + 1):
        v = (iy / ny) * 2.0 - 1.0  # -1..1
        row = []
        for ix in range(nx + 1):
            u = (ix / nx) * 2.0 - 1.0  # -1..1
            x_l = u * hw
            y_l = v * hd

            if is_square_pagoda or abs(hw - hd) < 0.8:
                dist = max(abs(u), abs(v))
                slope_t = max(0.0, 1.0 - dist)
                z_l = peak_h * (slope_t ** 1.45)
                # Upturned eave corners
                corner = (abs(u) ** 2.2) * (abs(v) ** 2.2)
                z_l += flare * corner
            else:
                # Hip-and-gable irimoya style along main axis (longest axis gets ridge)
                if hw >= hd:
                    ridge_frac = max(0.0, (hw - hd * 0.72) / hw)
                    au = max(0.0, (abs(u) - ridge_frac) / max(0.08, 1.0 - ridge_frac))
                    dist = max(au, abs(v))
                else:
                    ridge_frac = max(0.0, (hd - hw * 0.72) / hd)
                    av = max(0.0, (abs(v) - ridge_frac) / max(0.08, 1.0 - ridge_frac))
                    dist = max(abs(u), av)
                slope_t = max(0.0, 1.0 - dist)
                z_l = peak_h * (slope_t ** 1.42)
                corner = (abs(u) ** 2.3) * (abs(v) ** 2.3)
                z_l += flare * corner

            top_v = bm.verts.new(rot_m @ Vector((x_l, y_l, z_l)))
            bot_v = bm.verts.new(rot_m @ Vector((x_l * 0.985, y_l * 0.985, z_l - thickness)))
            row.append((top_v, bot_v))
        grid.append(row)

    for iy in range(ny):
        for ix in range(nx):
            t00, b00 = grid[iy][ix]
            t10, b10 = grid[iy][ix + 1]
            t11, b11 = grid[iy + 1][ix + 1]
            t01, b01 = grid[iy + 1][ix]
            bm.faces.new((t00, t10, t11, t01))
            bm.faces.new((b00, b01, b11, b10))

    # Perimeter fascia rim faces
    for ix in range(nx):
        t0, b0 = grid[0][ix]
        t1, b1 = grid[0][ix + 1]
        bm.faces.new((b0, b1, t1, t0))
        t0n, b0n = grid[ny][ix]
        t1n, b1n = grid[ny][ix + 1]
        bm.faces.new((t0n, t1n, b1n, b0n))
    for iy in range(ny):
        t0, b0 = grid[iy][0]
        t1, b1 = grid[iy + 1][0]
        bm.faces.new((t0, t1, b1, b0))
        t0e, b0e = grid[iy][nx]
        t1e, b1e = grid[iy + 1][nx]
        bm.faces.new((b0e, b1e, t1e, t0e))

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    roof_obj = bpy.data.objects.new(name, mesh)
    if mat_roof:
        roof_obj.data.materials.append(mat_roof)
    col.objects.link(roof_obj)

    # Wood under-eave soffit box slightly recessed inside roof perimeter
    if mat_wood:
        add_box(
            col,
            f"{name}_EaveBox",
            (cx, cy, cz + 0.02),
            (w + overhang * 0.85, d + overhang * 0.85, 0.22),
            (0.0, 0.0, rot_z),
            mat_wood,
        )

    # Ridge beam along roof crest
    if mat_trim and not is_square_pagoda and abs(hw - hd) >= 0.8:
        if hw >= hd:
            r_len = max(1.2, (hw - hd * 0.72) * 2.05)
            r_size = (r_len, 0.34, 0.36)
        else:
            r_len = max(1.2, (hd - hw * 0.72) * 2.05)
            r_size = (0.34, r_len, 0.36)
        add_box(
            col,
            f"{name}_Ridge",
            (cx, cy, cz + peak_h + 0.14),
            r_size,
            (0.0, 0.0, rot_z),
            mat_trim,
        )
        # Golden ridge end ornaments (kutsugata/oni-gawara accents)
        if mat_gold:
            for side in (-1.0, 1.0):
                off = Vector((side * r_len * 0.5, 0.0, peak_h + 0.28)) if hw >= hd else Vector((0.0, side * r_len * 0.5, peak_h + 0.28))
                wp = rot_m @ off
                add_box(col, f"{name}_RidgeGold_{side}", wp, (0.38, 0.38, 0.44), (0.0, 0.0, rot_z), mat_gold)

    # Pagoda Spire (Sorin)
    if spire_h > 0.1 and mat_gold:
        add_cylinder(
            col,
            f"{name}_SpireBase",
            (cx, cy, cz + peak_h + 0.25),
            0.48,
            0.34,
            0.45,
            segments=8,
            mat=mat_trim or mat_roof,
        )
        add_cylinder(
            col,
            f"{name}_SpirePole",
            (cx, cy, cz + peak_h + 0.45 + spire_h * 0.5),
            0.16,
            0.06,
            spire_h,
            segments=8,
            mat=mat_gold,
        )


def build_building_body(
    col,
    col_objs,
    name,
    loc,
    w,
    d,
    h,
    rot_z,
    mats,
    pillar_mat_key="timber",
    add_porch=True,
    door_front=True,
    windows_per_side=2,
):
    """Build a plaster-and-timber Japanese story with pillars, crossbeams, glowing shoji panels & door."""
    cx, cy, cz = loc
    rot_m = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z")

    # Main plaster core (slightly inset so framing pillars & shoji stand proud)
    add_box(
        col,
        f"{name}_Core",
        (cx, cy, cz + h * 0.5),
        (w - 0.18, d - 0.18, h),
        (0.0, 0.0, rot_z),
        mats["plaster"],
        collider_list=col_objs,
    )

    p_mat = mats[pillar_mat_key]
    # 4 corner posts + mid beams
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            wp = rot_m @ Vector((sx * (w * 0.5 - 0.10), sy * (d * 0.5 - 0.10), h * 0.5))
            add_box(col, f"{name}_Post_{sx}_{sy}", wp, (0.30, 0.30, h + 0.06), (0.0, 0.0, rot_z), p_mat)

    # Top & mid horizontal timber bands
    for bh_frac in (0.58, 0.94):
        wp = rot_m @ Vector((0.0, 0.0, h * bh_frac))
        add_box(col, f"{name}_Beam_{bh_frac:.1f}", wp, (w + 0.12, d + 0.12, 0.20), (0.0, 0.0, rot_z), p_mat)

    # Glowing shoji windows along all 4 faces (front face at -Y local)
    win_w = min(1.35, (w - 1.4) / max(1, windows_per_side + 1))
    win_h = min(1.25, h * 0.42)
    win_z = h * 0.56

    for face_idx, (ny_sign, span, along_x) in enumerate([
        (-1.0, w, True),
        (1.0, w, True),
        (-1.0, d, False),
        (1.0, d, False),
    ]):
        count = windows_per_side if along_x else max(1, windows_per_side - 1)
        for i in range(count):
            t = (i + 1) / (count + 1) - 0.5
            offset = t * (span - 0.9)
            if door_front and face_idx == 0 and abs(offset) < 0.75:
                continue
            local_p = Vector((offset, ny_sign * (d * 0.5 - 0.03), win_z)) if along_x else Vector((ny_sign * (w * 0.5 - 0.03), offset, win_z))
            wp = rot_m @ local_p
            w_size = (win_w, 0.14, win_h) if along_x else (0.14, win_w, win_h)
            add_box(col, f"{name}_Win_{face_idx}_{i}", wp, w_size, (0.0, 0.0, rot_z), mats["shoji_glow"])
            f_size = (win_w + 0.18, 0.10, win_h + 0.18) if along_x else (0.10, win_w + 0.18, win_h + 0.18)
            add_box(col, f"{name}_WinF_{face_idx}_{i}", wp, f_size, (0.0, 0.0, rot_z), mats["timber"])

    # Warm glowing entrance doorway on front (-Y local)
    if door_front:
        dw = min(1.85, w * 0.28)
        dh = min(2.35, h * 0.72)
        wp = rot_m @ Vector((0.0, -(d * 0.5 - 0.02), dh * 0.5 + 0.05))
        add_box(col, f"{name}_DoorGlow", wp, (dw, 0.16, dh), (0.0, 0.0, rot_z), mats["shoji_glow"])
        add_box(col, f"{name}_DoorFrame", rot_m @ Vector((0.0, -(d * 0.5 + 0.02), dh + 0.12)), (dw + 0.55, 0.32, 0.22), (0.0, 0.0, rot_z), p_mat)

    if add_porch:
        pw, pd = w + 1.15, d + 1.15
        add_box(col, f"{name}_Deck", (cx, cy, cz - 0.05), (pw, pd, 0.26), (0.0, 0.0, rot_z), mats["wood_warm"])


def build_village_house(col, col_objs, name, x, y, rot_z, mats, w=6.8, d=5.6, stories=1, red_pillars=False, teal_roof=False):
    z0 = terrain_height(x, y)
    plinth_h = 1.4
    plinth_top = z0 + 0.55
    add_box(col, f"{name}_Plinth", (x, y, plinth_top - plinth_h * 0.5), (w + 1.2, d + 1.2, plinth_h), (0.0, 0.0, rot_z), mats["stone_plinth"], collider_list=col_objs)

    rot_m = Matrix.Translation((x, y, plinth_top)) @ Matrix.Rotation(rot_z, 4, "Z")
    # Small stone step in front (-Y local)
    step_p = rot_m @ Vector((0.0, -(d * 0.5 + 0.9), -0.15))
    add_box(col, f"{name}_Step", step_p, (min(3.0, w * 0.42), 1.1, 0.42), (0.0, 0.0, rot_z), mats["stone_step"])

    roof_mat = mats["roof_teal"] if teal_roof else mats["roof_slate"]
    pk = "lacquer_red" if red_pillars else "timber"

    h1 = 3.2
    build_building_body(col, col_objs, f"{name}_S1", (x, y, plinth_top), w, d, h1, rot_z, mats, pillar_mat_key=pk, add_porch=True, door_front=True, windows_per_side=2)

    # Hanging front paper lantern by the door
    lan_p = rot_m @ Vector((1.2, -(d * 0.5 + 0.55), h1 - 0.55))
    add_box(col, f"{name}_Lantern", lan_p, (0.34, 0.34, 0.48), (0.0, 0.0, rot_z), mats["lantern_glow"])

    if stories == 1:
        build_curved_roof(col, f"{name}_Roof1", (x, y, plinth_top + h1), w, d, 2.25, overhang=1.15, flare=0.45, mat_roof=roof_mat, mat_trim=mats["roof_trim"], mat_wood=mats["wood_warm"], mat_gold=mats["gold"], rot_z=rot_z)
    else:
        # 1st floor skirt awning eave
        build_curved_roof(col, f"{name}_SkirtRoof", (x, y, plinth_top + h1 - 0.05), w, d, 1.15, overhang=1.15, flare=0.35, mat_roof=roof_mat, mat_trim=mats["roof_trim"], mat_wood=mats["wood_warm"], rot_z=rot_z)
        h2 = 2.7
        w2, d2 = w * 0.78, d * 0.78
        z2 = plinth_top + h1 + 0.55
        build_building_body(col, col_objs, f"{name}_S2", (x, y, z2), w2, d2, h2, rot_z, mats, pillar_mat_key=pk, add_porch=True, door_front=False, windows_per_side=2)
        build_curved_roof(col, f"{name}_Roof2", (x, y, z2 + h2), w2, d2, 2.15, overhang=1.1, flare=0.48, mat_roof=roof_mat, mat_trim=mats["roof_trim"], mat_wood=mats["wood_warm"], mat_gold=mats["gold"], rot_z=rot_z)


def build_pagoda_tower(col, col_objs, name, x, y, rot_z, mats, tiers=2, base_w=6.2, z_override=None, red_style=True):
    z0 = z_override if z_override is not None else terrain_height(x, y)
    plinth_h = 2.2
    plinth_top = z0 + 0.95
    add_box(col, f"{name}_BasePlinth", (x, y, plinth_top - plinth_h * 0.5), (base_w + 2.0, base_w + 2.0, plinth_h), (0.0, 0.0, rot_z), mats["stone_plinth"], collider_list=col_objs)

    rot_m = Matrix.Translation((x, y, plinth_top)) @ Matrix.Rotation(rot_z, 4, "Z")
    add_box(col, f"{name}_FrontStair1", rot_m @ Vector((0.0, -(base_w * 0.5 + 1.25), -0.35)), (3.0, 1.4, 0.7), (0.0, 0.0, rot_z), mats["stone_step"])
    add_box(col, f"{name}_FrontStair2", rot_m @ Vector((0.0, -(base_w * 0.5 + 1.85), -0.65)), (3.2, 1.1, 0.4), (0.0, 0.0, rot_z), mats["stone_step"])

    cur_z = plinth_top
    cur_w = base_w
    pk = "lacquer_red" if red_style else "timber"
    for t in range(tiers):
        th = 3.2 - t * 0.45
        build_building_body(
            col,
            col_objs if t == 0 else None,
            f"{name}_T{t}",
            (x, y, cur_z),
            cur_w,
            cur_w,
            th,
            rot_z,
            mats,
            pillar_mat_key=pk,
            add_porch=True,
            door_front=(t == 0),
            windows_per_side=1 if cur_w < 5.0 else 2,
        )
        is_top = (t == tiers - 1)
        build_curved_roof(
            col,
            f"{name}_Roof{t}",
            (x, y, cur_z + th),
            cur_w,
            cur_w,
            2.15 if is_top else 1.45,
            overhang=1.35 - t * 0.12,
            flare=0.62,
            mat_roof=mats["roof_slate"],
            mat_trim=mats["roof_trim"],
            mat_wood=mats["wood_warm"],
            mat_gold=mats["gold"],
            rot_z=rot_z,
            is_square_pagoda=True,
            spire_h=(2.8 if is_top else 0.0),
        )
        cur_z += th + (0.62 if not is_top else 0.0)
        cur_w *= 0.78


def build_summit_grand_keep(col, col_objs, walk_objs, x, y, z0, mats):
    """Build the crowning 3-tier Summit Japanese Keep + symmetrical red shrine wings + stone stair portico."""
    # Grand layered stone citadel plinth
    plinth_top = z0 + 1.35
    add_box(col, "SummitKeep_Base", (x, y, plinth_top - 1.5), (16.5, 14.0, 3.0), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)
    add_box(col, "SummitKeep_UpperDeck", (x, y, plinth_top - 0.1), (15.0, 12.6, 0.4), (0.0, 0.0, 0.0), mats["stone_step"], walkable_list=walk_objs)

    # Wide stone stairs leading onto Summit Keep portico (facing South toward staircase)
    for si in range(4):
        frac = si / 4.0
        sy = y - 6.8 - (3 - si) * 0.82
        sz = z0 + frac * 1.15 + 0.18
        add_box(col, f"SummitKeep_Step_{si}", (x, sy, sz * 0.5 + (z0 - 0.3) * 0.5), (6.2, 0.9, max(0.35, sz - z0 + 0.4)), (0.0, 0.0, 0.0), mats["stone_step"])
    # Flanking front stone lantern pedestals
    for sx in (-3.6, 3.6):
        add_box(col, f"SummitKeep_Cheek_{sx}", (x + sx, y - 7.8, z0 + 0.75), (0.9, 3.2, 1.5), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)

    # Central 3 tiers of the Grand Keep
    tiers = [
        (10.8, 9.2, 3.9, 1.45, 0.0),
        (8.0, 7.0, 3.1, 1.30, 0.0),
        (5.4, 5.0, 2.7, 2.40, 3.4),
    ]
    cur_z = plinth_top
    for idx, (tw, td, th, roof_h, spire) in enumerate(tiers):
        build_building_body(
            col,
            col_objs if idx == 0 else None,
            f"SummitKeep_Tier{idx}",
            (x, y, cur_z),
            tw,
            td,
            th,
            0.0,
            mats,
            pillar_mat_key="lacquer_red",
            add_porch=True,
            door_front=(idx == 0),
            windows_per_side=3 if idx == 0 else 2,
        )
        build_curved_roof(
            col,
            f"SummitKeep_Roof{idx}",
            (x, y, cur_z + th),
            tw,
            td,
            roof_h,
            overhang=1.45 - idx * 0.14,
            flare=0.68,
            mat_roof=mats["roof_slate"],
            mat_trim=mats["roof_trim"],
            mat_wood=mats["wood_warm"],
            mat_gold=mats["gold"],
            rot_z=0.0,
            is_square_pagoda=(idx == 2),
            spire_h=spire,
        )
        cur_z += th + 0.65

    # Symmetrical Left & Right Vermilion Pavilion Wings
    for sx, wname in ((-9.8, "WestWing"), (9.8, "EastWing")):
        wz = z0 + 0.75
        add_box(col, f"{wname}_Plinth", (x + sx, y + 0.5, wz - 0.7), (6.8, 6.2, 1.6), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)
        build_building_body(col, col_objs, f"{wname}_Body", (x + sx, y + 0.5, wz), 5.8, 5.2, 3.0, 0.0, mats, pillar_mat_key="lacquer_red", add_porch=True, door_front=True, windows_per_side=1)
        build_curved_roof(col, f"{wname}_Roof", (x + sx, y + 0.5, wz + 3.0), 5.8, 5.2, 2.0, overhang=1.05, flare=0.45, mat_roof=mats["roof_slate"], mat_trim=mats["roof_trim"], mat_wood=mats["wood_warm"], mat_gold=mats["gold"])


def build_torii_gate(col, col_objs, name, x, y, z_floor, rot_z, scale, mats):
    """Build a crisp crimson-and-obsidian Japanese Torii gate with hanging lantern pair."""
    rot_m = Matrix.Translation((x, y, z_floor)) @ Matrix.Rotation(rot_z, 4, "Z")
    pillar_x = 3.05 * scale
    h_pillar = 5.2 * scale

    for sign in (-1.0, 1.0):
        px = sign * pillar_x
        add_box(col, f"{name}_Plinth_{sign}", rot_m @ Vector((px, 0.0, 0.30 * scale)), (0.95 * scale, 0.95 * scale, 0.72 * scale), (0.0, 0.0, rot_z), mats["obsidian"])
        add_cylinder(
            col,
            f"{name}_Pillar_{sign}",
            rot_m @ Vector((px - sign * 0.08 * scale, 0.0, h_pillar * 0.5)),
            0.30 * scale,
            0.25 * scale,
            h_pillar,
            segments=12,
            rot_euler=(0.0, -sign * 0.03, rot_z),
            mat=mats["lacquer_red"],
        )
        add_box(col, f"Col_{name}_{sign}", rot_m @ Vector((px, 0.0, 1.6 * scale)), (1.1 * scale, 1.1 * scale, 3.2 * scale), (0.0, 0.0, rot_z), None, collider_list=col_objs)

        # Hanging warm lantern beneath nuki beam
        lan_p = rot_m @ Vector((px * 0.65, 0.0, 3.25 * scale))
        add_box(col, f"{name}_Lantern_{sign}", lan_p, (0.38 * scale, 0.38 * scale, 0.52 * scale), (0.0, 0.0, rot_z), mats["lantern_glow"])

    add_box(col, f"{name}_Nuki", rot_m @ Vector((0.0, 0.0, 3.92 * scale)), (7.8 * scale, 0.34 * scale, 0.36 * scale), (0.0, 0.0, rot_z), mats["lacquer_red"])
    add_box(col, f"{name}_Plaque", rot_m @ Vector((0.0, 0.0, 4.48 * scale)), (0.68 * scale, 0.42 * scale, 0.88 * scale), (0.0, 0.0, rot_z), mats["obsidian"])
    add_box(col, f"{name}_PlaqueGold", rot_m @ Vector((0.0, 0.0, 4.48 * scale)), (0.40 * scale, 0.45 * scale, 0.58 * scale), (0.0, 0.0, rot_z), mats["gold"])
    add_box(col, f"{name}_Shimaki", rot_m @ Vector((0.0, 0.0, 5.02 * scale)), (6.9 * scale, 0.50 * scale, 0.34 * scale), (0.0, 0.0, rot_z), mats["lacquer_red"])
    add_box(col, f"{name}_KasagiMid", rot_m @ Vector((0.0, 0.0, 5.32 * scale)), (6.2 * scale, 0.68 * scale, 0.30 * scale), (0.0, 0.0, rot_z), mats["obsidian"])
    for sign in (-1.0, 1.0):
        wing = add_box(col, f"{name}_KasagiWing_{sign}", rot_m @ Vector((sign * 3.75 * scale, 0.0, 5.48 * scale)), (1.95 * scale, 0.68 * scale, 0.28 * scale), (0.0, -sign * 0.20, rot_z), mats["obsidian"])


def build_toro_lantern(col, col_objs, name, x, y, z_base, mats, scale=1.0, with_col=True):
    add_box(col, f"{name}_Base", (x, y, z_base + 0.16 * scale), (0.68 * scale, 0.68 * scale, 0.34 * scale), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, f"{name}_Post", (x, y, z_base + 0.72 * scale), (0.30 * scale, 0.30 * scale, 0.85 * scale), (0.0, 0.0, 0.0), mats["stone_step"])
    add_box(col, f"{name}_Deck", (x, y, z_base + 1.22 * scale), (0.66 * scale, 0.66 * scale, 0.16 * scale), (0.0, 0.0, 0.0), mats["stone_step"])
    add_box(col, f"{name}_Flame", (x, y, z_base + 1.50 * scale), (0.34 * scale, 0.34 * scale, 0.42 * scale), (0.0, 0.0, 0.0), mats["lantern_glow"])
    add_cylinder(col, f"{name}_Roof", (x, y, z_base + 1.88 * scale), 0.60 * scale, 0.08 * scale, 0.36 * scale, segments=6, mat=mats["roof_slate"])
    add_box(col, f"{name}_Finial", (x, y, z_base + 2.10 * scale), (0.14 * scale, 0.14 * scale, 0.16 * scale), (0.0, 0.0, 0.0), mats["gold"])
    if with_col and col_objs is not None:
        add_box(col, f"Col_{name}", (x, y, z_base + 1.0 * scale), (0.75 * scale, 0.75 * scale, 2.2 * scale), (0.0, 0.0, 0.0), None, collider_list=col_objs)


def build_stairway(col, walk_objs, col_objs, name, p0, p1, width, steps, mats):
    """Build carved stone steps + cheek retaining walls + Toro lanterns + smooth inclined Walk_StairRamp."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    horiz_len = math.hypot(delta.x, delta.y)
    yaw = math.atan2(delta.y, delta.x) - math.pi * 0.5  # forward along +Y local
    pitch = math.atan2(delta.z, horiz_len)
    total_len = delta.length
    mid = (v0 + v1) * 0.5

    rot_m = Matrix.Translation(mid) @ Matrix.Rotation(yaw, 4, "Z")

    # Invisible smooth inclined ramp plane in WalkableSurface so character glides up without step jitter
    ramp_mat_rot = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "X")
    bm_r = bmesh.new()
    bmesh.ops.create_cube(bm_r, size=1.0)
    mr = bpy.data.meshes.new(f"Walk_{name}")
    bm_r.to_mesh(mr)
    bm_r.free()
    rw = bpy.data.objects.new(f"Walk_{name}", mr)
    rw.location = (mid.x, mid.y, mid.z - 0.12)
    rw.scale = (width - 0.4, total_len + 1.4, 0.35)
    rw.rotation_euler = ramp_mat_rot.to_euler("XYZ")
    walk_objs.append(rw)

    # Solid sloped stone bedding underneath steps
    bed = bpy.data.objects.new(f"{name}_Bed", mr.copy())
    bed.location = (mid.x, mid.y, mid.z - 0.55)
    bed.scale = (width, total_len + 1.0, 1.1)
    bed.rotation_euler = ramp_mat_rot.to_euler("XYZ")
    bed.data.materials.append(mats["stone_plinth"])
    col.objects.link(bed)

    # Individual visible carved stone risers
    step_depth = horiz_len / steps + 0.18
    step_rise = delta.z / steps
    for i in range(steps):
        t = (i + 0.5) / steps
        sp = v0.lerp(v1, t)
        add_box(col, f"{name}_Step_{i}", (sp.x, sp.y, sp.z - step_rise * 0.45), (width - 0.7, step_depth, max(0.32, step_rise * 1.4)), (0.0, 0.0, yaw), mats["stone_step"])

    # Side parapet curb cheeks + glowing lanterns at top & bottom
    for sign in (-1.0, 1.0):
        cheek_local = Vector((sign * (width * 0.5 - 0.25), 0.0, 0.22))
        cp = mid + (Matrix.Rotation(yaw, 3, "Z") @ cheek_local)
        cheek_obj = bpy.data.objects.new(f"{name}_Cheek_{sign}", mr.copy())
        cheek_obj.location = cp
        cheek_obj.scale = (0.65, total_len + 0.8, 0.95)
        cheek_obj.rotation_euler = ramp_mat_rot.to_euler("XYZ")
        cheek_obj.data.materials.append(mats["stone_plinth"])
        col.objects.link(cheek_obj)
        col_c = cheek_obj.copy()
        col_c.data = cheek_obj.data.copy()
        col_objs.append(col_c)

        for end_t, end_tag in ((0.06, "Bot"), (0.50, "Mid"), (0.94, "Top")):
            ep = v0.lerp(v1, end_t)
            off = Matrix.Rotation(yaw, 3, "Z") @ Vector((sign * (width * 0.5 + 0.1), 0.0, 0.0))
            lp = ep + off
            build_toro_lantern(col, col_objs, f"{name}_Lan_{sign}_{end_tag}", lp.x, lp.y, lp.z, mats, scale=0.88, with_col=False)


def build_arched_bridge(col, walk_objs, col_objs, name, p0, p1, width, mats):
    """Build a curved crimson Japanese drum bridge (taiko-bashi) across the waterfall gorge lagoon."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    steps = 16
    seg_len = delta.length / steps + 0.28
    yaw = math.atan2(delta.y, delta.x)

    for i in range(steps):
        t = (i + 0.5) / steps
        t_next = min(1.0, (i + 1.0) / steps)
        t_prev = max(0.0, i / steps)
        pos = v0.lerp(v1, t)
        pos.z += 2.6 * math.sin(t * math.pi)
        z_next = v0.lerp(v1, t_next).z + 2.6 * math.sin(t_next * math.pi)
        z_prev = v0.lerp(v1, t_prev).z + 2.6 * math.sin(t_prev * math.pi)
        pitch = -math.atan2(z_next - z_prev, delta.length / steps)

        rot_m = (Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "Y")).to_euler("XYZ")
        add_box(col, f"{name}_Deck_{i}", (pos.x, pos.y, pos.z - 0.18), (seg_len, width, 0.36), rot_m, mats["wood_warm"], walkable_list=walk_objs)

        for sign in (-1.0, 1.0):
            rail_off = Matrix.Rotation(yaw, 3, "Z") @ Vector((0.0, sign * (width * 0.5 - 0.15), 0.52))
            add_box(col, f"{name}_Rail_{i}_{sign}", pos + rail_off, (seg_len, 0.24, 0.95), rot_m, mats["lacquer_red"], collider_list=col_objs)
            if i in (0, 5, 10, 15):
                post_off = Matrix.Rotation(yaw, 3, "Z") @ Vector((0.0, sign * (width * 0.5 - 0.15), 0.72))
                add_box(col, f"{name}_Post_{i}_{sign}", pos + post_off, (0.34, 0.34, 1.45), (0.0, 0.0, yaw), mats["lacquer_red"])
                add_box(col, f"{name}_Giboshi_{i}_{sign}", pos + post_off + Vector((0.0, 0.0, 0.80)), (0.24, 0.24, 0.24), (0.0, 0.0, yaw), mats["gold"])
                if i % 5 == 0:
                    add_box(col, f"{name}_Lan_{i}_{sign}", pos + post_off + Vector((0.0, 0.0, 1.08)), (0.32, 0.32, 0.38), (0.0, 0.0, yaw), mats["lantern_glow"])

        if i in (3, 12):
            for sign in (-1.0, 1.0):
                pil_off = Matrix.Rotation(yaw, 3, "Z") @ Vector((0.0, sign * (width * 0.5 - 0.35), 0.0))
                pp = pos + pil_off
                add_cylinder(col, f"{name}_Piling_{i}_{sign}", (pp.x, pp.y, (pp.z + WATER_Z - 1.5) * 0.5), 0.24, 0.24, pp.z - WATER_Z + 1.8, segments=8, mat=mats["timber"])


def build_waterfall_and_gorge(col, mats):
    """Build multi-layered roaring mountain waterfall curtain plunging from the East Cliff (z=12.2) into the cove lagoon."""
    bm = bmesh.new()
    vcol_layer = bm.loops.layers.color.new("Col")

    c_top = Vector((0.32, 0.76, 0.94))
    c_mid = Vector((0.46, 0.86, 0.98))
    c_foam = Vector((0.92, 0.98, 1.00))

    # Cascade flows Southward hugging rocky gorge from y=9.8 (top lip z=12.25) down to y=-1.5 (lagoon z=-1.8) at x=30.5
    nx, nz = 12, 18
    x_center = 30.5
    width = 9.0
    grid = []
    for iz in range(nz + 1):
        t = iz / nz  # 0 at top lip -> 1 in water splash
        # Tight natural cliff-hugging waterfall arc
        y = 9.8 - (t ** 0.82) * 10.6
        z = 12.32 - (t ** 1.75) * 14.12
        row = []
        for ix in range(nx + 1):
            u = (ix / nx) * 2.0 - 1.0
            x = x_center + u * (width * 0.5) * (0.90 + 0.18 * t)
            y_rib = y - 0.34 * math.sin(u * math.pi * 4.0) * (1.0 - t * 0.35)
            row.append(bm.verts.new((x, y_rib, z)))
        grid.append((t, row))

    for iz in range(nz):
        t0, r0 = grid[iz]
        t1, r1 = grid[iz + 1]
        for ix in range(nx):
            f = bm.faces.new((r0[ix], r0[ix + 1], r1[ix + 1], r1[ix]))
            f.smooth = True
            for lp in f.loops:
                tz = iz / nz
                u_norm = abs((ix / nx) * 2.0 - 1.0)
                col_v = c_top.lerp(c_mid, smoothstep(0.0, 0.55, tz)).lerp(c_foam, smoothstep(0.60, 0.96, tz))
                # Bright white foam streaks along edges and ribs
                rib = 0.5 + 0.5 * math.sin(u_norm * 12.0 + tz * 6.0)
                col_v = col_v.lerp(c_foam, 0.35 * rib + 0.25 * smoothstep(0.75, 1.0, u_norm))
                lp[vcol_layer] = (col_v.x, col_v.y, col_v.z, 1.0)

    # Plunge pool center updated to match cliff-hugging waterfall base (y=-1.2)
    segs = 20
    c_v = bm.verts.new((x_center, -1.2, WATER_Z + 0.16))
    outer = [bm.verts.new((x_center + math.cos(2 * math.pi * i / segs) * 8.2, -1.2 + math.sin(2 * math.pi * i / segs) * 6.8, WATER_Z + 0.04)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((c_v, outer[i], outer[j]))
        f.smooth = True
        for lp in f.loops:
            dist_c = (lp.vert.co - Vector((x_center, -1.2, WATER_Z))).length
            cf = c_foam.lerp(c_mid, smoothstep(2.4, 8.2, dist_c))
            lp[vcol_layer] = (cf.x, cf.y, cf.z, 1.0)

    # Upper mountain stream bed feeding the waterfall lip (y: 16 -> 9.5, z = 12.35)
    add_box(col, "WaterfallTopStream", (x_center, 13.0, 12.30), (width * 0.85, 7.5, 0.25), (0.0, 0.0, 0.0), mats["waterfall_stream"])

    mw = bpy.data.meshes.new("WaterfallCascade")
    bm.to_mesh(mw)
    bm.free()
    wo = bpy.data.objects.new("WaterfallCascade", mw)
    wo.data.materials.append(mats["waterfall"])
    col.objects.link(wo)


def build_harbor_pier_and_boats(col, walk_objs, col_objs, sakura_prefabs, mats):
    """Build the welcoming South Harbor Pier + Moonstone Sanctuary Dais + Crimson Harbor Torii + Moored Sailboats."""
    # 1. Octagonal Sanctuary Dais at Spawn (0, -78, 0.65)
    for r, depth, zc, mat_k, walk_f, name in [
        (8.6, 1.45, -0.50, "moss_stone", False, "PierBaseSkirt"),
        (8.0, 0.60, 0.12, "slate_dark", True, "PierOuterDeck"),
        (4.6, 0.36, 0.48, "slate_dark", True, "PierMoonDais"),
    ]:
        add_cylinder(col, name, (0.0, -78.0, zc), r, r * 0.985, depth, segments=8, rot_euler=(0.0, 0.0, math.pi / 8.0), mat=mats[mat_k], walkable_list=walk_objs if walk_f else None)

    # Golden moonring inlay on Dais
    bm_ring = bmesh.new()
    segs = 32
    r_in, r_out = 2.9, 3.16
    v_in = [bm_ring.verts.new((math.cos(2 * math.pi * i / segs) * r_in, math.sin(2 * math.pi * i / segs) * r_in, 0.0)) for i in range(segs)]
    v_out = [bm_ring.verts.new((math.cos(2 * math.pi * i / segs) * r_out, math.sin(2 * math.pi * i / segs) * r_out, 0.0)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        bm_ring.faces.new((v_in[i], v_out[i], v_out[j], v_in[j]))
    m_ring = bpy.data.meshes.new("PierMoonRing")
    bm_ring.to_mesh(m_ring)
    bm_ring.free()
    ro = bpy.data.objects.new("PierMoonRing", m_ring)
    ro.location = (0.0, -78.0, 0.67)
    ro.data.materials.append(mats["gold"])
    col.objects.link(ro)

    # Pier perimeter safety fence
    for seg_i in range(8):
        ang = seg_i * (math.pi * 2.0 / 8.0)
        if math.sin(ang) > 0.85:
            continue
        gx = math.cos(ang) * 7.25
        gy = -78.0 + math.sin(ang) * 7.25
        add_box(col, f"Col_PierRim_{seg_i}", (gx, gy, 0.8), (0.55, 6.2, 1.5), (0.0, 0.0, ang), None, collider_list=col_objs)
        add_box(col, f"PierBollard_{seg_i}", (gx * 0.98, -78.0 + math.sin(ang) * 7.1, 0.50), (0.42, 5.6, 0.28), (0.0, 0.0, ang), mats["moss_stone"])

    # 2. Timber Harbor Pier stretching from Moonstone Dais (-71) -> Village Harbor Landing (-48, z=1.45)
    p_start = Vector((0.0, -72.0, 0.45))
    p_end = Vector((0.0, -47.0, 1.45))
    p_mid = (p_start + p_end) * 0.5
    p_len = (p_end - p_start).length
    p_pitch = math.atan2(p_end.z - p_start.z, p_end.y - p_start.y)

    add_box(col, "HarborPierDeck", (p_mid.x, p_mid.y, p_mid.z - 0.16), (6.6, p_len + 2.0, 0.36), (p_pitch, 0.0, 0.0), mats["wood_warm"], walkable_list=walk_objs)
    for sign in (-1.0, 1.0):
        add_box(col, f"HarborPierCurb_{sign}", (sign * 3.4, p_mid.y, p_mid.z + 0.05), (0.50, p_len + 1.4, 0.46), (p_pitch, 0.0, 0.0), mats["timber"])
        add_box(col, f"Col_PierSide_{sign}", (sign * 3.55, p_mid.y, p_mid.z + 0.7), (0.55, p_len + 1.6, 1.5), (p_pitch, 0.0, 0.0), None, collider_list=col_objs)
        for py in (-70.0, -64.0, -58.0, -52.0):
            add_cylinder(col, f"PierPost_{sign}_{py}", (sign * 3.2, py, -0.45), 0.22, 0.20, 2.4, segments=8, mat=mats["timber"])

    # Red Pier Entrance Torii + Grand Village Plaza Torii
    build_torii_gate(col, col_objs, "PierEntryTorii", 0.0, -68.5, 0.60, 0.0, 1.0, mats)
    build_torii_gate(col, col_objs, "VillageHarborTorii", 0.0, -48.5, 1.40, 0.0, 1.25, mats)

    # Warm Lanterns along pier & arrival deck
    for idx, (lx, ly, lz) in enumerate([
        (-4.2, -74.5, 0.40), (4.2, -74.5, 0.40),
        (-3.55, -62.5, 0.80), (3.55, -62.5, 0.80),
        (-3.55, -55.5, 1.10), (3.55, -55.5, 1.10),
    ]):
        build_toro_lantern(col, col_objs, f"PierLan_{idx}", lx, ly, lz, mats, scale=0.95)

    # Sea-stack ledges flanking the Pier Sanctuary with blooming Sakura trees (matching reference bottom-left!)
    for idx, (sx, sy, sc, rz) in enumerate([
        (-11.2, -73.5, 0.56, 0.8),
        (11.4, -72.8, 0.54, 2.4),
        (-9.6, -81.8, 0.48, 4.1),
    ]):
        add_cylinder(col, f"SanctuaryRockIsland_{idx}", (sx, sy, -0.75), 3.4, 2.1, 2.1, segments=7, rot_euler=(0.0, 0.0, rz), mat=mats["stone_plinth"])
        spawn_sakura_instance(col, None, sakura_prefabs, f"PierSakura_{idx}", (sx, sy, 0.25), sc, (0.0, 0.0, rz), variant_idx=idx, add_col=False)

    # Twin glowing spirit rune steles on pier corners
    for s_idx, (rx, ry, rrot) in enumerate([(-5.6, -81.0, 0.52), (5.6, -81.0, -0.52)]):
        add_box(col, f"RunePed_{s_idx}", (rx, ry, 0.50), (1.5, 1.2, 0.42), (0.0, 0.0, rrot), mats["moss_stone"])
        add_cylinder(col, f"RuneStele_{s_idx}", (rx, ry, 2.05), 0.56, 0.18, 2.9, segments=6, rot_euler=(-0.05, 0.0, rrot), mat=mats["obsidian"])
        add_box(col, f"RuneCrystal_{s_idx}", (rx, ry, 2.15), (0.30, 0.52, 0.72), (-0.05, 0.0, rrot), mats["jade"])

    # Traditional Japanese Sailboats moored around the cove & outer waters
    def add_sailboat(b_idx, bx, by, rot_z, sc=1.0):
        rm = Matrix.Translation((bx, by, WATER_Z + 0.18)) @ Matrix.Rotation(rot_z, 4, "Z")
        add_box(col, f"BoatHull_{b_idx}", rm @ Vector((0.0, 0.0, 0.10 * sc)), (6.2 * sc, 2.1 * sc, 0.75 * sc), (0.0, 0.0, rot_z), mats["wood_warm"])
        add_box(col, f"BoatProw_{b_idx}", rm @ Vector((3.3 * sc, 0.0, 0.45 * sc)), (1.5 * sc, 1.2 * sc, 0.60 * sc), (0.0, -0.25, rot_z), mats["wood_warm"])
        add_box(col, f"BoatCabin_{b_idx}", rm @ Vector((-1.4 * sc, 0.0, 0.85 * sc)), (2.1 * sc, 1.5 * sc, 0.95 * sc), (0.0, 0.0, rot_z), mats["timber"])
        add_cylinder(col, f"BoatMast_{b_idx}", rm @ Vector((0.4 * sc, 0.0, 2.9 * sc)), 0.11 * sc, 0.08 * sc, 4.8 * sc, segments=8, mat=mats["timber"])
        # Curved billowing white canvas sail
        add_box(col, f"BoatSail_{b_idx}", rm @ Vector((0.55 * sc, 0.0, 3.2 * sc)), (0.14 * sc, 2.6 * sc, 2.9 * sc), (0.0, 0.10, rot_z), mats["sail_cloth"])
        # Warm glowing bow lantern
        add_box(col, f"BoatLantern_{b_idx}", rm @ Vector((3.4 * sc, 0.0, 1.35 * sc)), (0.32 * sc, 0.32 * sc, 0.42 * sc), (0.0, 0.0, rot_z), mats["lantern_glow"])

    boats = [
        (0, -10.5, -60.5, 0.42, 1.05),
        (1, 11.2, -59.0, -0.38, 1.00),
        (2, -66.0, -24.0, 0.85, 1.15),
        (3, 68.0, -12.0, -0.95, 1.15),
        (4, -56.0, 38.0, 0.35, 1.10),
    ]
    for b in boats:
        add_sailboat(*b)


def load_sakura_prefabs(tmp_col):
    """Import the 3 sculpted volumetric anime sakura trees from jabami_anime_sakura_blossom.glb."""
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
        return
    trunk, canopy = prefabs[variant_idx % len(prefabs)]
    for part_name, src_part in (("Trunk", trunk), ("Canopy", canopy)):
        obj = bpy.data.objects.new(f"SakuraInst_{part_name}_{name}", src_part.data)
        obj.location = loc
        obj.scale = (scale, scale, scale)
        obj.rotation_euler = rot_euler
        world_col.objects.link(obj)
    if add_col and col_objs is not None:
        add_box(world_col, f"TreeCol_{name}", (loc[0], loc[1], loc[2] + 1.5), (col_radius * 2.0, col_radius * 2.0, 3.0), (0.0, 0.0, 0.0), None, collider_list=col_objs)


def load_nature_prefabs(tmp_col):
    """Import curated stylized low-poly rocks, shrubs, pines, reeds & meadow tufts from Nature_Library_1087.glb."""
    existing = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=NATURE_GLB)
    imported = [o for o in bpy.data.objects if o not in existing]

    wanted = {
        "rock_slate": ["rock_slate_01", "rock_slate_02", "rock_slate_05", "rock_slate_08", "rock_slate_12"],
        "rock_granite": ["rock_granite_01", "rock_granite_03", "rock_granite_06"],
        "rock_river": ["rock_river_01", "rock_river_02", "rock_river_04"],
        "shrub_boxwood": ["shrub_boxwood_01", "shrub_boxwood_03", "shrub_boxwood_06"],
        "shrub_azalea": ["shrub_azalea_01", "shrub_azalea_04"],
        "shrub_juniper": ["shrub_juniper_01", "shrub_juniper_04"],
        "spruce": ["tree_spruce_01", "tree_spruce_04", "tree_spruce_09"],
        "grass": ["grass_meadow_01", "grass_meadow_04"],
        "reed": ["grass_reed_01", "grass_reed_05"],
        "flower": ["flower_daisy_01", "flower_lavender_01"],
    }

    keep_names = {n for names in wanted.values() for n in names}
    bank = {k: [] for k in wanted}
    keep_objs = set()

    for o in imported:
        if o.type == "MESH" and o.name in keep_names:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            tmp_col.objects.link(o)

            # Bake current transform & normalize local vertices to centered X/Y and base Z = 0
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            pts = [v.co for v in o.data.vertices]
            if pts:
                cx = (min(p.x for p in pts) + max(p.x for p in pts)) * 0.5
                cy = (min(p.y for p in pts) + max(p.y for p in pts)) * 0.5
                mz = min(p.z for p in pts)
                for v in o.data.vertices:
                    v.co.x -= cx
                    v.co.y -= cy
                    v.co.z -= mz
                o.data.update()
            o.location = (0.0, 0.0, 0.0)

            keep_objs.add(o)
            for k, names in wanted.items():
                if o.name in names:
                    bank[k].append(o)

    for o in imported:
        if o not in keep_objs:
            bpy.data.objects.remove(o, do_unlink=True)

    # Ensure vertex-color attribute is linked cleanly on Nature | face colors
    for mat in bpy.data.materials:
        if "face colors" in mat.name.lower() or "nature" in mat.name.lower():
            mat.blend_method = "OPAQUE"
            if mat.use_nodes and mat.node_tree:
                bsdf = mat.node_tree.nodes.get("Principled BSDF")
                if bsdf:
                    bsdf.inputs["Roughness"].default_value = 0.85

    return bank


def spawn_nature_instance(world_col, col_objs, bank, cat, name, loc, scale, rot_euler=(0.0, 0.0, 0.0), variant_idx=0, col_r=0.0):
    items = bank.get(cat)
    if not items:
        return
    src = items[variant_idx % len(items)]
    obj = bpy.data.objects.new(f"NatureInst_{cat}_{name}", src.data)
    obj.location = loc
    if isinstance(scale, (int, float)):
        obj.scale = (scale, scale, scale)
    else:
        obj.scale = scale
    obj.rotation_euler = rot_euler
    world_col.objects.link(obj)
    if col_r > 0.0 and col_objs is not None:
        add_box(world_col, f"Col_Nat_{name}", (loc[0], loc[1], loc[2] + 1.2), (col_r * 2.0, col_r * 2.0, 2.4), (0.0, 0.0, 0.0), None, collider_list=col_objs)


def build_village_paths_and_stalls(col, walk_objs, col_objs, mats):
    """Add stone plazas, connecting walkways, and lively open market booths."""
    # Main Harbor Landing Plaza (z = 1.4)
    add_box(col, "HarborPlaza", (0.0, -34.0, 1.32), (24.0, 23.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Pier -> Harbor Torii short path
    add_box(col, "PierJoinPlaza", (0.0, -46.5, 1.32), (12.0, 6.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Mid Village Central Plaza (z = 6.2)
    add_box(col, "MidVillagePlaza", (0.0, 4.0, 6.10), (28.0, 26.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # West Lookout Cliff Courtyard (z = 8.4)
    add_box(col, "WestBluffPlaza", (-42.0, 2.0, 8.30), (15.0, 15.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Upper-West Guardian Terrace Courtyard (z = 9.4)
    add_box(col, "UpperWestPlaza", (-23.0, 30.0, 9.30), (14.0, 13.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # East Cliff Peninsula Courtyard (z = 2.8)
    add_box(col, "EastPenPlaza", (48.0, -23.0, 2.70), (16.0, 15.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Summit Grand Sanctuary Courtyard (z = 13.4)
    add_box(col, "SummitPlaza", (2.0, 37.0, 13.30), (34.0, 16.0, 0.32), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Summit East Cliff Waterfall Overlook Path (z = 13.4)
    add_box(col, "SummitEastOverlook", (26.0, 26.0, 12.80), (12.0, 14.0, 0.45), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)

    # Decorative cliff-edge stone parapet railings flanking main plazas (leaving stair openings wide clear)
    for rx_s, rx_e, ry, rz, bname in [
        (-15.0, -5.2, -9.2, 6.22, "MidSouthCurb_L"),
        (5.2, 15.0, -9.2, 6.22, "MidSouthCurb_R"),
        (-16.0, -5.2, 29.8, 13.42, "SummitSouthCurb_L"),
        (5.2, 16.0, 29.8, 13.42, "SummitSouthCurb_R"),
    ]:
        cx = (rx_s + rx_e) * 0.5
        clen = abs(rx_e - rx_s)
        add_box(col, bname, (cx, ry, rz + 0.35), (clen, 0.55, 0.72), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)

    # Grand Stairways stitching every elevation tier cleanly
    build_stairway(col, walk_objs, col_objs, "GrandLowerToMidStair", (0.0, -23.0, 1.45), (0.0, -8.5, 6.22), 7.8, 16, mats)
    build_stairway(col, walk_objs, col_objs, "GrandMidToSummitStair", (0.0, 15.5, 6.22), (0.0, 30.0, 13.42), 7.8, 22, mats)
    build_stairway(col, walk_objs, col_objs, "WestRidgeStair", (-14.0, 2.0, 6.22), (-34.5, 2.0, 8.42), 5.6, 12, mats)
    build_stairway(col, walk_objs, col_objs, "UpperWestStair", (-14.0, 15.0, 6.22), (-21.0, 24.5, 9.42), 5.2, 12, mats)
    build_stairway(col, walk_objs, col_objs, "LowerToBridgeStair", (11.5, -28.0, 1.45), (20.5, -23.0, 2.85), 5.4, 8, mats)
    build_stairway(col, walk_objs, col_objs, "SummitToCliffShrineStair", (18.5, 34.0, 13.42), (24.0, 29.0, 12.95), 4.6, 5, mats)

    # Arched Red Drum Bridge crossing Waterfall Lagoon (20.5, -23) -> (40.5, -23)
    build_arched_bridge(col, walk_objs, col_objs, "WaterfallDrumBridge", (20.2, -23.0, 2.82), (40.8, -23.0, 2.82), 5.2, mats)

    # Harbor Market Stalls flanking the Lower Plaza
    for idx, (sx, sy, rot, aw_key) in enumerate([
        (-8.2, -39.5, 0.2, "awning_red"),
        (-8.6, -34.0, 0.0, "awning_teal"),
        (8.4, -39.5, -0.2, "awning_teal"),
        (8.6, -34.0, 0.0, "awning_red"),
    ]):
        sz = terrain_height(sx, sy)
        rm = Matrix.Translation((sx, sy, sz)) @ Matrix.Rotation(rot, 4, "Z")
        add_box(col, f"StallCounter_{idx}", rm @ Vector((0.0, 0.0, 0.55)), (3.2, 1.8, 1.1), (0.0, 0.0, rot), mats["wood_warm"], collider_list=col_objs)
        add_box(col, f"StallAwning_{idx}", rm @ Vector((0.0, 0.0, 2.35)), (3.6, 2.4, 0.22), (0.18, 0.0, rot), mats[aw_key])
        add_box(col, f"StallLantern_{idx}", rm @ Vector((1.4, -1.0, 2.0)), (0.28, 0.28, 0.36), (0.0, 0.0, rot), mats["lantern_glow"])


def merge_visual_world_by_material(world_col):
    """Merge terrain + procedural architecture by material while keeping Sakura & Nature instances shared/instanced."""
    meshes = [
        o for o in world_col.objects
        if o.type == "MESH"
        and not o.name.startswith("SakuraInst_")
        and not o.name.startswith("NatureInst_")
        and not o.name.startswith("Col_")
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
    merged.name = "CoastalVillageWorld"
    bpy.ops.mesh.separate(type="MATERIAL")


def main():
    os.makedirs(os.path.dirname(OUT_WORLD_GLB), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_LANDMARKS_JSON), exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = create_materials()

    tmp_col = bpy.data.collections.new("PrefabsTmp")
    bpy.context.scene.collection.children.link(tmp_col)
    world_col = bpy.data.collections.new("ExportWorld")
    bpy.context.scene.collection.children.link(world_col)
    col_col = bpy.data.collections.new("ExportColliders")
    bpy.context.scene.collection.children.link(col_col)

    sakura_prefabs = load_sakura_prefabs(tmp_col)
    nature_bank = load_nature_prefabs(tmp_col)

    walk_objs = []
    col_objs = []

    # 1. Sculpt Organic Multi-Tiered Coastal Island Terrain + Waterfall Gorge
    build_island_terrain(world_col, walk_objs, mats)
    build_waterfall_and_gorge(world_col, mats)

    # 2. Harbor Pier Sanctuary, Torii Gates, Sailboats, Paths, Stairways & Crimson Bridge
    build_harbor_pier_and_boats(world_col, walk_objs, col_objs, sakura_prefabs, mats)
    build_village_paths_and_stalls(world_col, walk_objs, col_objs, mats)

    # 3. Coastal Village Buildings Across All Elevation Tiers (matching reference photo silhouette!)
    # Tier 1 Lower Village Houses & Inns (around South/East bays)
    build_village_house(world_col, col_objs, "HarborInn_W", -16.5, -33.0, 0.35, mats, w=9.2, d=6.8, stories=2, teal_roof=False)
    build_village_house(world_col, col_objs, "HarborInn_E", 16.5, -35.5, -0.45, mats, w=8.8, d=6.5, stories=2, red_pillars=True)
    build_village_house(world_col, col_objs, "BayTeaHouse_SW", -28.0, -24.0, 0.60, mats, w=6.8, d=5.6, stories=1, teal_roof=True)
    build_village_house(world_col, col_objs, "BayCottage_SE", 17.5, -45.0, -0.75, mats, w=6.4, d=5.2, stories=1, teal_roof=False)
    build_village_house(world_col, col_objs, "DockStore_W", -13.0, -45.5, 0.55, mats, w=6.6, d=5.0, stories=1, teal_roof=True)

    # Tier 2 Middle Village Terrace Houses, Market Inns & Blacksmith
    build_village_house(world_col, col_objs, "MidManor_W1", -15.5, -5.0, 0.12, mats, w=9.0, d=6.8, stories=2, red_pillars=True)
    build_village_house(world_col, col_objs, "MidCottage_W2", -17.5, 9.5, 0.15, mats, w=7.2, d=5.6, stories=1, teal_roof=True)
    build_village_house(world_col, col_objs, "MidManor_E1", 14.5, -4.0, -0.22, mats, w=9.4, d=7.0, stories=2, red_pillars=True)
    build_village_house(world_col, col_objs, "MidTeaShop_E2", 14.0, 10.5, -0.15, mats, w=7.4, d=5.8, stories=1, teal_roof=False)
    build_village_house(world_col, col_objs, "MidForge_W3", -11.5, 16.0, 0.30, mats, w=7.0, d=5.4, stories=1, teal_roof=True)
    build_village_house(world_col, col_objs, "MidShrineHouse_E3", 12.0, 18.5, -0.35, mats, w=6.8, d=5.4, stories=1, red_pillars=True)

    # Iconic Cliff Pagoda Towers (West Headland Lookout, Upper-West Shrine, East Cliff Seaside Pagoda)
    build_pagoda_tower(world_col, col_objs, "WestCliffPagoda", -43.5, 2.0, 0.45, mats, tiers=2, base_w=6.4, z_override=8.4, red_style=True)
    build_pagoda_tower(world_col, col_objs, "UpperWestPagoda", -24.0, 30.5, -0.35, mats, tiers=2, base_w=6.0, z_override=9.4, red_style=True)
    build_pagoda_tower(world_col, col_objs, "EastCliffPagoda", 48.5, -23.0, -0.55, mats, tiers=2, base_w=6.6, z_override=2.8, red_style=True)

    # Cliffside Small Overlook Shrine Pavilion beside Waterfall Crest (z=12.8)
    build_village_house(world_col, col_objs, "WaterfallCrestShrine", 26.5, 21.5, -0.42, mats, w=5.6, d=5.2, stories=1, red_pillars=True)

    # Crown Jewel: Grand 3-Tier Summit Sanctuary / Tenshu (0, 42.5, z=13.4)
    build_summit_grand_keep(world_col, col_objs, walk_objs, 0.0, 42.5, 13.4, mats)

    # 4. Rich Japanese Flora & Coastal Cliffscape (Existing Volumetric Sakura + Nature_Library_1087)
    rng = random.Random(2026)

    # Framing Volumetric Anime Sakura Trees across all tiers
    sakura_placements = [
        # Harbor & Sandy Bays
        (-21.5, -45.5, 0.56), (22.5, -46.5, 0.54), (-33.5, -34.0, 0.60), (-26.0, -14.0, 0.56),
        # Lower/Mid Plazas & Stairways
        (-8.2, -16.5, 0.52), (8.2, -16.0, 0.54), (-22.0, -14.0, 0.56), (22.0, -13.0, 0.52),
        # Bridge & East Cliff Pagoda Cove
        (41.5, -14.5, 0.58), (54.5, -29.5, 0.56), (43.5, -32.5, 0.52), (17.5, -28.0, 0.50),
        # West Headland & Upper-West Shrine Bluff
        (-36.5, 11.5, 0.56), (-49.0, -6.5, 0.54), (-31.5, 26.0, 0.58), (-15.0, 34.5, 0.52),
        # Waterfall Gorge & Summit Overlook
        (21.0, 12.0, 0.54), (35.5, 22.0, 0.56), (20.5, 36.5, 0.58), (-18.5, 42.0, 0.62),
        # Framing behind & beside Summit Grand Keep (extra majestic ancient sakura!)
        (-13.5, 51.0, 0.68), (13.5, 51.0, 0.68), (0.0, 54.5, 0.74), (24.5, 42.0, 0.60),
    ]
    for idx, (tx, ty, sc) in enumerate(sakura_placements):
        tz = terrain_height(tx, ty)
        if tz > -0.5:
            spawn_sakura_instance(
                world_col,
                col_objs,
                sakura_prefabs,
                f"Village_{idx}",
                (tx, ty, tz - 0.12),
                sc,
                (0.0, 0.0, rng.uniform(0.0, math.pi * 2.0)),
                variant_idx=idx,
                add_col=True,
                col_radius=0.52,
            )

    # Stylized Pines/Spruces from Nature_Library_1087 (accenting mountain cliffs & waterfall crest)
    spruce_spots = [
        (-48.0, 14.0, 2.8), (-39.0, 24.0, 3.0), (-29.0, 40.0, 3.2), (38.0, 14.0, 3.1),
        (41.0, 28.0, 3.3), (32.0, 36.0, 2.9), (-42.0, -14.0, 2.7), (56.0, -15.0, 2.9),
        (-36.0, -28.0, 2.5), (16.5, 48.0, 2.8), (-23.0, 48.0, 3.0),
    ]
    for idx, (sx, sy, sc) in enumerate(spruce_spots):
        sz = terrain_height(sx, sy)
        if sz > 0.2:
            spawn_nature_instance(world_col, col_objs, nature_bank, "spruce", f"Pine_{idx}", (sx, sy, sz - 0.1), sc, (0.0, 0.0, rng.uniform(0, 6.28)), variant_idx=idx, col_r=0.45)

    # Lush Rounded Shrubs (boxwood / azalea / juniper) bordering paths, houses & cliffs like the reference photo!
    shrub_spots = [
        (-5.5, -43.5, 2.2, "shrub_boxwood"), (5.5, -43.5, 2.2, "shrub_boxwood"),
        (-11.0, -24.0, 2.4, "shrub_azalea"), (10.5, -24.0, 2.5, "shrub_juniper"),
        (-6.2, -7.0, 2.2, "shrub_boxwood"), (6.2, -7.0, 2.2, "shrub_azalea"),
        (-12.0, 2.0, 2.4, "shrub_juniper"), (11.5, 3.0, 2.3, "shrub_boxwood"),
        (-28.0, 4.5, 2.3, "shrub_boxwood"), (-37.0, -3.5, 2.4, "shrub_azalea"),
        (44.0, -16.5, 2.2, "shrub_juniper"), (52.0, -28.0, 2.4, "shrub_boxwood"),
        (-6.0, 31.0, 2.5, "shrub_azalea"), (6.0, 31.0, 2.5, "shrub_azalea"),
        (-15.5, 36.5, 2.4, "shrub_boxwood"), (15.5, 36.5, 2.4, "shrub_boxwood"),
        (22.0, 18.0, 2.2, "shrub_juniper"), (-18.0, 22.0, 2.3, "shrub_boxwood"),
        (-25.0, -34.0, 2.1, "shrub_azalea"), (12.5, -42.0, 2.1, "shrub_juniper"),
    ]
    for idx, (bx, by, sc, cat) in enumerate(shrub_spots):
        bz = terrain_height(bx, by)
        if bz > -0.2:
            spawn_nature_instance(world_col, None, nature_bank, cat, f"Bush_{idx}", (bx, by, bz - 0.08), sc, (0.0, 0.0, rng.uniform(0, 6.28)), variant_idx=idx)

    # Dramatic Faceted Coastal Slate & Granite Sea Cliffs & Waterfall Gorge Boulders from Nature_Library_1087!
    cliff_rings = [
        # West cliff escarpment & coastal crags
        (-53.5, -12.0, 7.5, "rock_slate"), (-56.0, 2.0, 8.2, "rock_slate"), (-52.0, 16.0, 7.8, "rock_slate"),
        (-45.0, -24.0, 6.8, "rock_slate"), (-46.0, 24.0, 7.2, "rock_granite"),
        # Waterfall Gorge rocky walls flanking & hugging the lip & cascade cleanly without floating!
        (25.0, 9.6, 5.6, "rock_slate"), (36.0, 9.6, 5.8, "rock_slate"),
        (24.4, 5.5, 7.5, "rock_slate"), (36.8, 5.5, 7.8, "rock_slate"),
        (23.5, 0.5, 6.4, "rock_slate"), (22.5, -8.5, 5.5, "rock_granite"),
        (37.6, 0.5, 6.6, "rock_slate"), (37.8, -8.5, 5.8, "rock_granite"),
        (26.5, -5.5, 4.6, "rock_river"), (34.5, -6.0, 4.8, "rock_river"), (31.0, -13.0, 4.0, "rock_river"),
        # Faceted terrace cliff escarpment rocks giving chiseled alpine coastal silhouette
        (-28.0, -9.5, 6.5, "rock_slate"), (-14.0, -13.0, 6.0, "rock_slate"), (13.0, -13.0, 6.0, "rock_slate"),
        (-13.0, 26.5, 6.8, "rock_slate"), (13.0, 26.5, 6.8, "rock_slate"), (43.0, 12.0, 7.5, "rock_slate"),
        # East Cliff Peninsula outer shoreline rocks (kept clear of EastCliffPagoda!)
        (58.5, -19.0, 6.8, "rock_slate"), (57.5, -34.0, 6.4, "rock_granite"), (44.0, -39.0, 6.2, "rock_slate"),
        # Southern sea-stacks & sandy bay boulders
        (-38.0, -45.0, 6.5, "rock_slate"), (-24.0, -56.0, 5.8, "rock_granite"), (24.0, -54.0, 5.8, "rock_slate"),
        (35.0, -48.0, 6.2, "rock_slate"), (-18.0, -68.0, 5.5, "rock_slate"), (18.0, -68.0, 5.5, "rock_slate"),
        # Northern mountain cliff shoulders backing the Summit
        (-28.0, 48.0, 8.2, "rock_slate"), (28.0, 46.0, 8.5, "rock_slate"), (0.0, 63.0, 9.2, "rock_slate"),
        (-16.0, 58.0, 7.8, "rock_granite"), (16.0, 58.0, 7.8, "rock_granite"),
    ]
    for idx, (rx, ry, sc, cat) in enumerate(cliff_rings):
        r_samples = [
            terrain_height(rx, ry),
            terrain_height(rx + 2.0, ry),
            terrain_height(rx - 2.0, ry),
            terrain_height(rx, ry + 2.0),
            terrain_height(rx, ry - 2.0),
        ]
        rz = min(r_samples)
        spawn_nature_instance(
            world_col,
            None,
            nature_bank,
            cat,
            f"Cliff_{idx}",
            (rx, ry, max(-2.2, rz - 0.55)),
            (sc, sc * rng.uniform(0.9, 1.25), sc * rng.uniform(1.05, 1.45)),
            (rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), rng.uniform(0, 6.28)),
            variant_idx=idx,
        )

    # Shoreline coastal reeds & wildflowers
    for idx in range(26):
        ang = (idx / 26.0) * math.pi * 2.0
        for rr in (52.0, 60.0):
            gx = math.cos(ang) * rr + rng.uniform(-3.0, 3.0)
            gy = math.sin(ang) * (rr * 0.85) + rng.uniform(-3.0, 3.0)
            gz = terrain_height(gx, gy)
            if -0.9 <= gz <= 1.2:
                spawn_nature_instance(world_col, None, nature_bank, "reed" if gz < -0.2 else "grass", f"Shore_{idx}_{rr}", (gx, gy, gz - 0.05), 2.1, (0.0, 0.0, rng.uniform(0, 6.28)), variant_idx=idx)
                break

    # 5. Clean up placeholder collider meshes & merge static architecture + terrain
    for obj in list(world_col.objects):
        if obj.name.startswith("Col_") or obj.name.startswith("TreeCol_"):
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

    # Convert Blender (x, y, z) -> Three.js (x, z, -y)
    def to_three(x, y, z):
        return [round(x, 2), round(z, 2), round(-y, 2)]

    landmarks = {
        "spawn": {"position": to_three(0.0, -78.0, 0.68), "rotationY": math.pi},
        "waterLevel": WATER_Z,
        "landmarks": [
            {
                "id": "harbor_pier",
                "title": "Spirit-Gate Pier",
                "zone": "Arrival Harbor",
                "subtitle": "Moonstone Dais & Torii Wharf",
                "description": "Arrive beneath twilight sakura blossoms upon the Moonstone Dais, where spirit-lantern sailboats dock beside the crimson Harbor Torii.",
                "position": to_three(0.0, -68.5, 0.62),
                "bubbleHeight": 6.4,
                "radius": 9.0,
                "cameraOffset": [15, 11, 18],
            },
            {
                "id": "harbor_market",
                "title": "Seaside Market Square",
                "zone": "Lower Bay Village",
                "subtitle": "Harbor Stalls & Coastal Inns",
                "description": "Just beyond the grand crimson Torii gate, warm shoji tea inns and bustling open-air booths welcome travelers from the sea.",
                "position": to_three(0.0, -34.0, 1.45),
                "bubbleHeight": 7.5,
                "radius": 10.0,
                "cameraOffset": [16, 12, 18],
            },
            {
                "id": "mid_village",
                "title": "Lantern Terrace Crossing",
                "zone": "Middle Village",
                "subtitle": "Merchants & Craft Quarter",
                "description": "Connected by wide carved stone steps, multi-story timber residences glow with warm paper windows above the coastal bay.",
                "position": to_three(0.0, 4.0, 6.22),
                "bubbleHeight": 8.0,
                "radius": 10.5,
                "cameraOffset": [17, 12, 19],
            },
            {
                "id": "west_pagoda",
                "title": "West Bluff Watch Pagoda",
                "zone": "Western Headland",
                "subtitle": "Sea-Cliff Beacon Tower",
                "description": "Perched high atop rugged coastal slate crags, this vermilion two-tier pagoda commands sweeping views over moonlit waves.",
                "position": to_three(-43.5, 2.0, 9.35),
                "bubbleHeight": 11.5,
                "radius": 8.5,
                "cameraOffset": [16, 12, 17],
            },
            {
                "id": "upper_west_shrine",
                "title": "Blossom Ridge Pagoda",
                "zone": "Upper-West Terrace",
                "subtitle": "Ancient Sakura Sanctuary",
                "description": "Cradled between mountain pines and blooming cherry boughs, a scarlet sentinel tower guards the western approach to the summit.",
                "position": to_three(-24.0, 30.5, 10.35),
                "bubbleHeight": 11.0,
                "radius": 8.5,
                "cameraOffset": [15, 11, 16],
            },
            {
                "id": "waterfall_bridge",
                "title": "Moonfall Drum Bridge",
                "zone": "Waterfall Gorge",
                "subtitle": "Taiko-Bashi over Turquoise Rapids",
                "description": "Cross the arched crimson drum bridge directly in front of the roaring cliffside cascade tumbling into the glowing sea lagoon.",
                "position": to_three(30.5, -23.0, 5.4),
                "bubbleHeight": 6.5,
                "radius": 8.5,
                "cameraOffset": [14, 11, 18],
            },
            {
                "id": "east_cliff_pagoda",
                "title": "East Cape Sea Pagoda",
                "zone": "Eastern Peninsula",
                "subtitle": "Across the Waterfall Bridge",
                "description": "Standing on an emerald peninsula framed by crashing surf and cherry petals, the eastern seaside tower greets passing sails.",
                "position": to_three(48.5, -23.0, 3.75),
                "bubbleHeight": 11.5,
                "radius": 9.0,
                "cameraOffset": [16, 12, 18],
            },
            {
                "id": "summit_keep",
                "title": "Mooncrest Summit Sanctuary",
                "zone": "Island Crown",
                "subtitle": "Three-Tier Citadel & Shrine Wings",
                "description": "Ascend the lantern-lined grand stairs to the tallest peak of the island, where the three-tier golden keep sits beneath the moon and ancient sakura.",
                "position": to_three(0.0, 37.0, 14.5),
                "bubbleHeight": 17.5,
                "radius": 11.5,
                "cameraOffset": [22, 16, 26],
            },
        ],
    }

    with open(OUT_LANDMARKS_JSON, "w", encoding="utf-8") as f:
        json.dump(landmarks, f, indent=2)

    world_mb = os.path.getsize(OUT_WORLD_GLB) / (1024 * 1024)
    col_mb = os.path.getsize(OUT_COLLIDERS_GLB) / (1024 * 1024)
    print(f"[DONE] Exported {OUT_WORLD_GLB} ({world_mb:.2f} MB), objects={len(world_col.objects)}")
    print(f"[DONE] Exported {OUT_COLLIDERS_GLB} ({col_mb:.2f} MB)")


if __name__ == "__main__":
    main()
