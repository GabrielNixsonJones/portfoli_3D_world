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

# Stairway corridors carved cleanly below each flight's 3D slope so grass never pokes through stone steps
STAIR_CORRIDORS = [
    # (x0, y0, z0, x1, y1, z1, half_width)
    (0.0, -22.5, 1.57, 0.0, -9.0, 6.25, 4.7),      # South Lower -> Mid Plaza Grand Stairs
    (0.0, 15.5, 6.22, 0.0, 30.0, 13.42, 4.7),      # Mid Plaza -> Summit Citadel Grand Stairs
    (-14.0, 2.0, 6.22, -34.5, 2.0, 8.42, 3.6),     # Mid Plaza -> West Lookout Bluff Stairs
    (-18.2, 13.8, 6.25, -21.2, 23.8, 9.45, 3.4),   # Mid Plaza -> Upper-West Shrine Stairs
    (11.4, -23.0, 1.57, 18.4, -23.0, 2.85, 3.5),   # Lower Village -> Bridge Approach Straight Stairs
    (-16.5, 54.0, 13.42, -16.5, 68.5, 8.45, 3.7),  # Summit West Wing -> North Imperial Garden Stairs
    (16.5, 54.0, 13.42, 16.5, 68.5, 8.45, 3.7),    # Summit East Wing -> North Imperial Garden Stairs
    (0.0, 90.2, 8.45, 0.0, 93.8, 9.45, 4.8),       # Lower Imperial Lawn -> Upper Pavilion Courtyard Center Stairs
    (24.5, 90.2, 8.45, 24.5, 94.0, 9.45, 3.6),     # Lower Imperial Lawn -> East Zen Court Stairs
    (18.6, 31.2, 13.46, 22.2, 31.2, 12.45, 3.2),   # Summit Plaza -> Waterfall Crest Overlook Stairs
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
        "cliff_rock": ensure_material("coastal_cliff_rock", (0.24, 0.27, 0.32), roughness=0.90, use_vcol=True),
        "sea_cave": ensure_material("sea_cave_interior", (0.07, 0.09, 0.13), roughness=0.95),
        "garden_gravel": ensure_material("karesansui_gravel", (0.76, 0.75, 0.70), roughness=0.92),
        "bamboo_green": ensure_material("bamboo_fence_green", (0.31, 0.45, 0.23), roughness=0.78),
    }


def terrain_height(x, y):
    """Multi-tiered organic Japanese coastal mountain island with irregular terraced perimeter & sandy bays."""
    # Angular coastline modulation so outer shore curves into irregular coves and rocky headlands
    ang = math.atan2(y, x)
    cape_wave = (
        6.5 * math.sin(ang * 3.0 + 0.6)
        + 4.5 * math.cos(ang * 5.0 - 0.9)
        + 3.2 * math.sin(ang * 7.0 + 1.4)
    )
    rx = 74.0 + cape_wave * 0.75 + 4.5 * math.sin(y * 0.06)
    ry = 71.0 + cape_wave * 0.75 + 4.5 * math.cos(x * 0.06)
    r_main = math.hypot(x / rx, y / ry)

    # Extra rocky peninsula headlands (West Lookout, East Cliff Pagoda, and Sprawling Northern Imperial Garden Peninsula)
    r_west_head = math.hypot((x + 44.0) / 21.0, (y - 2.0) / 21.0)
    r_east_pen = math.hypot((x - 48.0) / 18.5, (y + 23.0) / 17.5)
    r_south_pier = math.hypot(x / 10.5, (y + 49.0) / 11.0)
    r_north_garden = math.hypot(x / 46.0, (y - 88.0) / 40.0)
    r_nw_cape = math.hypot((x + 36.0) / 22.0, (y - 54.0) / 20.0)
    r_ne_cape = math.hypot((x - 36.0) / 22.0, (y - 50.0) / 20.0)

    r_env = min(r_main, r_west_head * 0.95, r_east_pen * 0.95, r_south_pier, r_north_garden * 0.95, r_nw_cape * 0.96, r_ne_cape * 0.96)

    # Irregular rocky seabed & coastal base skirt (-4.6m sea floor -> +1.5m coastal shelf)
    base_land = -4.6 + 6.1 * (1.0 - smoothstep(0.68, 1.04, r_env))

    # Pocket sandy beaches nestled into natural coastal bays (SW, NW Cove, NE Cove, North-Tip Beach)
    beaches = [
        (-25.0, -42.0, 18.0, 12.0, 0.85),
        (-49.0, 38.0, 13.0, 11.0, 0.65),
        (47.0, 36.0, 13.0, 11.0, 0.65),
        (-8.0, 126.0, 16.0, 10.0, 0.55),
    ]
    for bx, by, brx, bry, bh in beaches:
        db = math.hypot((x - bx) / brx, (y - by) / bry)
        if db < 1.0 and base_land < 1.65:
            beach_h = -1.7 + (bh + 1.7) * (1.0 - smoothstep(0.42, 1.0, db))
            base_land = max(base_land, beach_h)

    # Core playable village terraces (UNCHANGED heights inside building/plaza regions!)
    z = base_land

    # East Cliff Peninsula plateau (+48, -23 -> z=2.8)
    e_pen_mask = 1.0 - smoothstep(0.60, 0.98, math.hypot((x - 48.0) / 14.5, (y + 23.0) / 14.0))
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
    wb_mask = 1.0 - smoothstep(0.0, 6.2, math.hypot(dx_wb, dy_wb))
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
    uw_mask = 1.0 - smoothstep(0.0, 5.8, math.hypot(dx_uw, dy_uw))
    if uw_mask > 0.0:
        z = max(z, base_land + (9.4 - base_land) * uw_mask)

    # Tier 3: Summit Citadel Plateau (x in [-19.5, 19.5], y in [30, 50] -> z = 13.4m)
    dx_t3 = max(0.0, -19.5 - x, x - 19.5)
    dy_t3 = max(0.0, 30.0 - y, y - 50.0)
    t3_mask = 1.0 - smoothstep(0.0, 4.2, math.hypot(dx_t3, dy_t3))
    if t3_mask > 0.0:
        z = max(z, base_land + (13.4 - base_land) * t3_mask)

    # East-North Ridge backing the Waterfall Cliff & Overlook Bastion (x in [22, 43], y in [10, 38] -> z = 12.2m)
    dx_ef = max(0.0, 22.0 - x, x - 43.0)
    dy_ef = max(0.0, 10.0 - y, y - 38.0)
    ef_mask = 1.0 - smoothstep(0.0, 5.2, math.hypot(dx_ef, dy_ef))
    if ef_mask > 0.0:
        z = max(z, base_land + (12.2 - base_land) * ef_mask)

    # --- OUTER PERIMETER NATURAL STEPPED GARDEN TERRACES (Organic hills stepping down from core walls!) ---
    # Check whether (x,y) is strictly OUTSIDE the existing playable village core so no village path/house shifts
    outside_core = (
        t2_mask < 0.72
        and t3_mask < 0.72
        and wb_mask < 0.72
        and uw_mask < 0.72
        and e_pen_mask < 0.72
        and ef_mask < 0.72
        and y > -48.0
    )

    # Helper for organic stepped outer terraces
    def add_outer_terrace(cx, cy, rad_x, rad_y, target_h, edge_soft=0.45):
        nonlocal z
        warp = 2.6 * math.sin(x * 0.14 + y * 0.09) + 1.8 * math.cos(y * 0.17 - x * 0.11)
        d = math.hypot((x - cx + warp * 0.5) / rad_x, (y - cy - warp * 0.4) / rad_y)
        m = 1.0 - smoothstep(edge_soft, 1.05, d)
        if m > 0.0:
            z = max(z, base_land + (target_h - base_land) * m)

    # --- LARGE EXPLORABLE NORTHERN IMPERIAL JAPANESE GARDEN PENINSULA (z = 8.4m -> 9.4m) ---
    # Rear Summit Bypass Shelf keeping summit sides walkable out to the grand garden stairs (z = 13.4m)
    dx_nb = max(0.0, abs(x) - 18.5)
    dy_nb = max(0.0, 48.0 - y, y - 55.0)
    nb_mask = 1.0 - smoothstep(0.0, 4.5, math.hypot(dx_nb, dy_nb))
    if nb_mask > 0.0:
        z = max(z, base_land + (13.4 - base_land) * nb_mask)

    # Main Lower Imperial Garden Lawn (x in [-35, 35], y in [65, 92] -> flat z = 8.4m)
    dx_ng1 = max(0.0, abs(x) - 34.5)
    dy_ng1 = max(0.0, 66.5 - y, y - 92.5)
    ng1_mask = 1.0 - smoothstep(0.0, 7.2, math.hypot(dx_ng1, dy_ng1))
    if ng1_mask > 0.0:
        z = max(z, base_land + (8.4 - base_land) * ng1_mask)

    # Upper Imperial Pavilion Terrace Lawn (x in [-27, 27], y in [94, 115] -> flat z = 9.4m)
    dx_ng2 = max(0.0, abs(x) - 27.5)
    dy_ng2 = max(0.0, 94.0 - y, y - 115.0)
    ng2_mask = 1.0 - smoothstep(0.0, 4.2, math.hypot(dx_ng2, dy_ng2))
    if ng2_mask > 0.0:
        z = max(z, base_land + (9.4 - base_land) * ng2_mask)

    # Outer Stepped Coastal Cliffs & Lower Sea Shelves framing the Northern Garden & West Flanks
    add_outer_terrace(-44.0, 40.0, 14.0, 13.0, 5.4, edge_soft=0.45)
    add_outer_terrace(44.0, 36.0, 14.0, 13.0, 5.2, edge_soft=0.45)
    add_outer_terrace(-40.0, 102.0, 14.0, 13.0, 4.2, edge_soft=0.45)
    add_outer_terrace(38.0, 100.0, 14.0, 13.0, 4.2, edge_soft=0.45)
    add_outer_terrace(0.0, 121.0, 22.0, 9.0, 3.6, edge_soft=0.45)
    add_outer_terrace(-48.0, -14.0, 14.5, 13.0, 4.4, edge_soft=0.45)
    add_outer_terrace(-36.0, -28.0, 15.0, 12.0, 2.8, edge_soft=0.45)

    in_garden_flat = ng1_mask > 0.72 or ng2_mask > 0.72 or nb_mask > 0.72
    in_harbor_plaza = abs(x) < 13.0 and -49.5 < y < -21.5

    # Subtle natural undulation on open coastal edges (never inside building plazas, stairs, or flat garden lawns)
    if z > -0.6 and outside_core and not in_garden_flat and not in_harbor_plaza:
        z += 0.34 * math.sin(x * 0.16) * math.cos(y * 0.15) + 0.18 * math.sin((x - y) * 0.28)
    elif z > -0.6 and t2_mask < 0.8 and t3_mask < 0.8 and wb_mask < 0.8 and not in_garden_flat and not in_harbor_plaza:
        z += 0.14 * math.sin(x * 0.22) * math.cos(y * 0.20)

    # Sunken Imperial Garden Koi Canals & Central Pond Basin (recessed cleanly below grass lawns)
    # 1) Cross-garden horizontal stream canal (y in [77.5, 83.5], x in [-42, 40])
    d_canal_h = max(0.0, abs(y - 80.5) - 2.2)
    if 76.5 < y < 84.5 and -42.0 < x < 40.0:
        cm_h = 1.0 - smoothstep(0.0, 1.3, d_canal_h)
        z = min(z, 7.25) * cm_h + z * (1.0 - cm_h)
    # 2) North-south Pavilion Reflecting Canal (x in [11.5, 17.5], y in [82, 108])
    if 82.0 < y < 109.5 and 10.5 < x < 18.5:
        cm_v = 1.0 - smoothstep(1.8, 3.4, abs(x - 14.5))
        z = min(z, 7.25) * cm_v + z * (1.0 - cm_v)

    # Carve recessed rocky spring riverbed feeding the East Waterfall lip (x ~ 30.5, y in [9.2, 19.5])
    if 24.0 < x < 37.0 and 8.8 < y < 20.0:
        stream_w = 3.7 + 0.65 * smoothstep(18.5, 10.0, y)
        d_st = abs(x - 30.5) / stream_w
        if d_st < 1.35:
            st_mask = (1.0 - smoothstep(0.45, 1.30, d_st)) * (1.0 - smoothstep(17.5, 20.0, y))
            z = min(z, 11.45) * st_mask + z * (1.0 - st_mask)

    # Carve dramatic East Waterfall Plunge Gorge & Lagoon Channel connecting cleanly out to the South Sea!
    if x > 18.0 and y < 10.0:
        gorge_cx = 30.8 + 1.1 * math.sin(y * 0.08)
        gorge_w = 8.8 if y > -26.0 else 9.6
        d_gorge = abs(x - gorge_cx) / gorge_w
        if y < 9.2 and d_gorge < 1.35:
            cut_mask = (1.0 - smoothstep(0.45, 1.28, d_gorge)) * smoothstep(9.2, 4.5, y)
            z = z * (1.0 - cut_mask) + (-3.4) * cut_mask

    # Carve outer coastal Waterfall #2 Lagoon (West Garden Cliff x < -35, y in [74, 87]) & Waterfall #3 Lagoon (East Garden Cliff x > 34, y in [74, 87])
    for side_sign, edge_x in ((-1.0, -35.5), (1.0, 34.5)):
        dw = abs(y - 80.5) / 5.8
        if (side_sign < 0 and x < edge_x + 2.0) or (side_sign > 0 and x > edge_x - 2.0):
            if dw < 1.35:
                dist_out = abs(x - edge_x)
                c_m = (1.0 - smoothstep(0.35, 1.30, dw)) * smoothstep(0.0, 6.5, dist_out)
                z = z * (1.0 - c_m) + (-3.2) * c_m

    # Smooth 3D stair-bed cut along STAIR_CORRIDORS so terrain never pokes through any stone steps
    for sx0, sy0, sz0, sx1, sy1, sz1, hw in STAIR_CORRIDORS:
        vx, vy = sx1 - sx0, sy1 - sy0
        seg_l2 = vx * vx + vy * vy
        if seg_l2 > 1e-4:
            t_proj = ((x - sx0) * vx + (y - sy0) * vy) / seg_l2
            if -0.04 <= t_proj <= 1.04:
                tc = max(0.0, min(1.0, t_proj))
                px = sx0 + tc * vx
                py = sy0 + tc * vy
                d_perp = math.hypot(x - px, y - py)
                if d_perp < hw:
                    blend_perp = 1.0 - smoothstep(hw * 0.78, hw, d_perp)
                    blend_end = smoothstep(-0.04, 0.03, t_proj) * (1.0 - smoothstep(0.97, 1.04, t_proj))
                    blend = blend_perp * blend_end
                    stair_bed_z = sz0 + tc * (sz1 - sz0) - 0.65
                    if z > stair_bed_z:
                        z = z * (1.0 - blend) + stair_bed_z * blend

    # Gently carve South Arrival Harbor Cove mouth right under the pier & flanking boat moorings
    if abs(x) < 18.0 and y < -49.5:
        cove_cut = (1.0 - smoothstep(9.5, 17.8, abs(x))) * smoothstep(-49.0, -56.5, y)
        z = min(z, -2.8 * cove_cut + z * (1.0 - cove_cut))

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
    nx, ny = 204, 238
    min_x, max_x = -98.0, 98.0
    min_y, max_y = -104.0, 138.0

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
        # Crisp faceted shading on steep rocky cliffs, smooth shading on grassy plateaus & beaches
        f.smooth = slope < 0.24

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
    # 4 corner posts
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            wp = rot_m @ Vector((sx * (w * 0.5 - 0.10), sy * (d * 0.5 - 0.10), h * 0.5))
            add_box(col, f"{name}_Post_{sx}_{sy}", wp, (0.30, 0.30, h + 0.06), (0.0, 0.0, rot_z), p_mat)

    # Nageshi lintel tie beam cleanly ABOVE windows & doors (0.78*h) + top eave beam (0.95*h)
    for bh_frac in (0.78, 0.95):
        wp = rot_m @ Vector((0.0, 0.0, h * bh_frac))
        add_box(col, f"{name}_Beam_{bh_frac:.2f}", wp, (w + 0.12, d + 0.12, 0.18), (0.0, 0.0, rot_z), p_mat)

    def add_shoji_window(tag, local_pos, win_w, win_h, along_x, wall_out_sign):
        # Plaster core wall outer face sits at half_dim - 0.09.
        # Glass pane sits at half_dim - 0.06 (outer face half_dim - 0.02); frame rails sit proud out to half_dim + 0.03.
        frame_proud = wall_out_sign * 0.03
        glass_wp = rot_m @ local_pos
        g_size = (win_w, 0.06, win_h) if along_x else (0.06, win_w, win_h)
        add_box(col, f"{name}_{tag}_Glass", glass_wp, g_size, (0.0, 0.0, rot_z), mats["shoji_glow"])

        # Outer 4-bar dark timber frame + shoji grid lattice bars standing cleanly proud of the glass
        bar_d = 0.09
        bar_t = 0.09
        off_v = Vector((0.0, frame_proud, 0.0)) if along_x else Vector((frame_proud, 0.0, 0.0))

        # Top header & bottom sill + vertical jambs
        for z_off in (-win_h * 0.5, win_h * 0.5):
            bp = rot_m @ (local_pos + off_v + Vector((0.0, 0.0, z_off)))
            bs = (win_w + bar_t * 1.4, bar_d, bar_t) if along_x else (bar_d, win_w + bar_t * 1.4, bar_t)
            add_box(col, f"{name}_{tag}_HFrame_{z_off:.2f}", bp, bs, (0.0, 0.0, rot_z), mats["timber"])
        for x_off in (-win_w * 0.5, win_w * 0.5):
            d_off = Vector((x_off, 0.0, 0.0)) if along_x else Vector((0.0, x_off, 0.0))
            bp = rot_m @ (local_pos + off_v + d_off)
            bs = (bar_t, bar_d, win_h + bar_t) if along_x else (bar_d, bar_t, win_h + bar_t)
            add_box(col, f"{name}_{tag}_VFrame_{x_off:.2f}", bp, bs, (0.0, 0.0, rot_z), mats["timber"])

        # Fine inner shoji lattice mullions (central vertical + mid horizontal muntin)
        m_size_v = (0.055, bar_d * 0.85, win_h) if along_x else (bar_d * 0.85, 0.055, win_h)
        add_box(col, f"{name}_{tag}_MunV", rot_m @ (local_pos + off_v), m_size_v, (0.0, 0.0, rot_z), mats["timber"])
        m_size_h = (win_w, bar_d * 0.85, 0.055) if along_x else (bar_d * 0.85, win_w, 0.055)
        add_box(col, f"{name}_{tag}_MunH", rot_m @ (local_pos + off_v), m_size_h, (0.0, 0.0, rot_z), mats["timber"])

    # Clean Shoji Windows centered well below the 0.78*h lintel beam
    win_h = min(1.05, h * 0.36)
    win_z = h * 0.45

    dw = min(1.75, w * 0.28)
    dh = min(2.15, h * 0.66)

    for face_idx, (ny_sign, span, along_x) in enumerate([
        (-1.0, w, True),
        (1.0, w, True),
        (-1.0, d, False),
        (1.0, d, False),
    ]):
        wall_dist = (d * 0.5 - 0.05) if along_x else (w * 0.5 - 0.05)
        if door_front and face_idx == 0:
            # Place one clean window centered in each side wall wing flanking the doorway (never overlapping door!)
            wing_span = (w * 0.5 - 0.24) - (dw * 0.5 + 0.22)
            if wing_span >= 1.05:
                fw_w = min(1.20, wing_span * 0.68)
                center_off = dw * 0.5 + 0.22 + wing_span * 0.5
                for sx in (-1.0, 1.0):
                    lp = Vector((sx * center_off, -wall_dist, win_z))
                    add_shoji_window(f"FWin_{sx:.0f}", lp, fw_w, win_h, True, -1.0)
            continue

        count = windows_per_side if along_x else max(1, windows_per_side - 1)
        side_win_w = min(1.25, (span - 1.2) / max(1, count) * 0.58)
        for i in range(count):
            t = (i + 1) / (count + 1) - 0.5
            offset = t * (span - 0.9)
            lp = Vector((offset, ny_sign * wall_dist, win_z)) if along_x else Vector((ny_sign * wall_dist, offset, win_z))
            add_shoji_window(f"Win_{face_idx}_{i}", lp, side_win_w, win_h, along_x, ny_sign)

    # Detailed Japanese Double Sliding Shoji Entrance Door on Front (-Y local)
    if door_front:
        dy = -(d * 0.5 - 0.05)
        # Outer timber door jambs + header + wooden kick sill standing cleanly proud
        for sx in (-1.0, 1.0):
            add_box(col, f"{name}_DoorJamb_{sx}", rot_m @ Vector((sx * (dw * 0.5 + 0.06), dy - 0.03, dh * 0.5 + 0.04)), (0.14, 0.14, dh + 0.08), (0.0, 0.0, rot_z), p_mat)
        add_box(col, f"{name}_DoorLintel", rot_m @ Vector((0.0, dy - 0.04, dh + 0.10)), (dw + 0.36, 0.18, 0.16), (0.0, 0.0, rot_z), p_mat)
        add_box(col, f"{name}_DoorSill", rot_m @ Vector((0.0, dy - 0.03, 0.06)), (dw + 0.24, 0.16, 0.10), (0.0, 0.0, rot_z), mats["timber"])

        # Lower cedar wood door kick panels (0.08..0.82m) + upper glowing shoji door panels (0.82..dh)
        kick_h = dh * 0.36
        pane_h = dh - kick_h - 0.08
        add_box(col, f"{name}_DoorKick", rot_m @ Vector((0.0, dy, 0.08 + kick_h * 0.5)), (dw, 0.08, kick_h), (0.0, 0.0, rot_z), mats["wood_warm"])
        add_box(col, f"{name}_DoorGlow", rot_m @ Vector((0.0, dy, 0.08 + kick_h + pane_h * 0.5)), (dw, 0.07, pane_h), (0.0, 0.0, rot_z), mats["shoji_glow"])
        # Center sliding door seam stile + upper shoji transom muntins
        add_box(col, f"{name}_DoorMidSeam", rot_m @ Vector((0.0, dy - 0.03, dh * 0.5 + 0.04)), (0.09, 0.11, dh), (0.0, 0.0, rot_z), mats["timber"])
        add_box(col, f"{name}_DoorMidRail", rot_m @ Vector((0.0, dy - 0.03, 0.08 + kick_h)), (dw, 0.11, 0.08), (0.0, 0.0, rot_z), mats["timber"])
        add_box(col, f"{name}_DoorShojiH", rot_m @ Vector((0.0, dy - 0.025, 0.08 + kick_h + pane_h * 0.5)), (dw, 0.09, 0.055), (0.0, 0.0, rot_z), mats["timber"])
        for sx in (-0.25, 0.25):
            add_box(col, f"{name}_DoorShojiV_{sx}", rot_m @ Vector((dw * sx, dy - 0.025, 0.08 + kick_h + pane_h * 0.5)), (0.05, 0.09, pane_h), (0.0, 0.0, rot_z), mats["timber"])

    if add_porch:
        pw, pd = w + 1.15, d + 1.15
        add_box(col, f"{name}_Deck", (cx, cy, cz - 0.05), (pw, pd, 0.26), (0.0, 0.0, rot_z), mats["wood_warm"])


def add_hanging_lantern(col, name, anchor_pos, rot_z, mats, scale=1.0, cord_len=0.34):
    """Build a traditional Japanese chochin paper lantern suspended by a visible rod/cord with top & bottom rims."""
    body_h = 0.50 * scale
    body_w = 0.38 * scale
    cap_h = 0.08 * scale
    # Suspension cord/rod from anchor down to top cap
    cord_z = anchor_pos.z - cord_len * 0.5
    add_box(col, f"{name}_Cord", (anchor_pos.x, anchor_pos.y, cord_z), (0.045 * scale, 0.045 * scale, cord_len + 0.06 * scale), (0.0, 0.0, rot_z), mats["obsidian"])
    top_cap_z = anchor_pos.z - cord_len - cap_h * 0.5
    body_z = top_cap_z - cap_h * 0.5 - body_h * 0.5
    bot_cap_z = body_z - body_h * 0.5 - cap_h * 0.5
    # Top & bottom dark lacquer chochin caps + glowing paper lantern + gold finial tassel
    add_cylinder(col, f"{name}_TopCap", (anchor_pos.x, anchor_pos.y, top_cap_z), body_w * 0.62, body_w * 0.42, cap_h * 1.4, segments=8, rot_euler=(0.0, 0.0, rot_z), mat=mats["obsidian"])
    add_box(col, f"{name}_Glow", (anchor_pos.x, anchor_pos.y, body_z), (body_w, body_w, body_h), (0.0, 0.0, rot_z), mats["lantern_glow"])
    add_cylinder(col, f"{name}_BotCap", (anchor_pos.x, anchor_pos.y, bot_cap_z), body_w * 0.44, body_w * 0.58, cap_h * 1.2, segments=8, rot_euler=(0.0, 0.0, rot_z), mat=mats["obsidian"])
    add_box(col, f"{name}_Tassel", (anchor_pos.x, anchor_pos.y, bot_cap_z - cap_h * 1.1), (0.06 * scale, 0.06 * scale, 0.14 * scale), (0.0, 0.0, rot_z), mats["gold"])


def build_village_house(col, col_objs, name, x, y, rot_z, mats, w=6.8, d=5.6, stories=1, red_pillars=False, teal_roof=False, walk_objs=None, z_override=None):
    z0 = z_override if z_override is not None else terrain_height(x, y)
    plinth_h = 3.2
    plinth_top = z0 + 0.55
    add_box(col, f"{name}_Plinth", (x, y, plinth_top - plinth_h * 0.5), (w + 1.2, d + 1.2, plinth_h), (0.0, 0.0, rot_z), mats["stone_plinth"], collider_list=col_objs)

    rot_m = Matrix.Translation((x, y, plinth_top)) @ Matrix.Rotation(rot_z, 4, "Z")
    # Small stone step in front (-Y local)
    step_p = rot_m @ Vector((0.0, -(d * 0.5 + 0.9), -0.15))
    add_box(col, f"{name}_Step", step_p, (min(3.0, w * 0.42), 1.1, 0.42), (0.0, 0.0, rot_z), mats["stone_step"], walkable_list=walk_objs)

    roof_mat = mats["roof_teal"] if teal_roof else mats["roof_slate"]
    pk = "lacquer_red" if red_pillars else "timber"

    h1 = 3.2
    build_building_body(col, col_objs, f"{name}_S1", (x, y, plinth_top), w, d, h1, rot_z, mats, pillar_mat_key=pk, add_porch=True, door_front=True, windows_per_side=2)

    # Hanging front paper lantern suspended from a timber wall bracket beside the door
    br_p = rot_m @ Vector((1.2, -(d * 0.5 + 0.24), h1 - 0.16))
    add_box(col, f"{name}_LanBracket", br_p, (0.08, 0.62, 0.08), (0.0, 0.0, rot_z), mats["timber"])
    lan_anchor = rot_m @ Vector((1.2, -(d * 0.5 + 0.50), h1 - 0.18))
    add_hanging_lantern(col, f"{name}_Lantern", lan_anchor, rot_z, mats, scale=0.88, cord_len=0.20)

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


def build_pagoda_tower(col, col_objs, name, x, y, rot_z, mats, tiers=2, base_w=6.2, z_override=None, red_style=True, walk_objs=None):
    z0 = z_override if z_override is not None else terrain_height(x, y)
    plinth_h = 2.2
    plinth_top = z0 + 0.95
    add_box(col, f"{name}_BasePlinth", (x, y, plinth_top - plinth_h * 0.5), (base_w + 2.0, base_w + 2.0, plinth_h), (0.0, 0.0, rot_z), mats["stone_plinth"], collider_list=col_objs)

    rot_m = Matrix.Translation((x, y, plinth_top)) @ Matrix.Rotation(rot_z, 4, "Z")
    add_box(col, f"{name}_FrontStair1", rot_m @ Vector((0.0, -(base_w * 0.5 + 1.25), -0.35)), (3.0, 1.4, 0.7), (0.0, 0.0, rot_z), mats["stone_step"], walkable_list=walk_objs)
    add_box(col, f"{name}_FrontStair2", rot_m @ Vector((0.0, -(base_w * 0.5 + 1.85), -0.65)), (3.2, 1.1, 0.4), (0.0, 0.0, rot_z), mats["stone_step"], walkable_list=walk_objs)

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
    # Grand layered stone citadel plinth (keep South stair entry open so player walks cleanly onto UpperDeck)
    plinth_top = z0 + 1.35
    deck_top = plinth_top + 0.10
    add_box(col, "SummitKeep_Base", (x, y, plinth_top - 1.5), (16.5, 14.0, 3.0), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "SummitKeep_UpperDeck", (x, y, plinth_top - 0.1), (15.0, 12.6, 0.4), (0.0, 0.0, 0.0), mats["stone_step"], walkable_list=walk_objs)

    # Perimeter plinth colliders guarding North, West, East, and South walls flanking the 6.2m stair opening
    add_box(col, "Col_SummitKeepBase_N", (x, y + 6.7, z0 + 0.70), (16.5, 0.6, 1.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    add_box(col, "Col_SummitKeepBase_W", (x - 7.95, y, z0 + 0.70), (0.6, 14.0, 1.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    add_box(col, "Col_SummitKeepBase_E", (x + 7.95, y, z0 + 0.70), (0.6, 14.0, 1.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    add_box(col, "Col_SummitKeepBase_SW", (x - 5.7, y - 6.7, z0 + 0.70), (5.1, 0.6, 1.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    add_box(col, "Col_SummitKeepBase_SE", (x + 5.7, y - 6.7, z0 + 0.70), (5.1, 0.6, 1.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)

    # Wide stone stairs leading onto Summit Keep portico (facing South toward staircase)
    plaza_top = z0 + 0.06
    for si in range(4):
        sy = y - 6.8 - (3 - si) * 0.82
        step_top = plaza_top + ((si + 1) / 5.0) * (deck_top - plaza_top)
        step_h = max(0.35, step_top - (z0 - 0.3))
        add_box(col, f"SummitKeep_Step_{si}", (x, sy, step_top - step_h * 0.5), (6.2, 0.9, step_h), (0.0, 0.0, 0.0), mats["stone_step"])

    # Smooth inclined walkable ramp aligned flush with the 4 stone steps up onto SummitKeep_UpperDeck
    sv0 = Vector((x, y - 9.75, plaza_top))
    sv1 = Vector((x, y - 6.20, deck_top))
    s_delta = sv1 - sv0
    s_pitch = math.atan2(s_delta.z, s_delta.y)
    s_mid = (sv0 + sv1) * 0.5
    s_ramp_t = 0.35
    s_step_rise = (deck_top - plaza_top) / 5.0
    bm_sr = bmesh.new()
    bmesh.ops.create_cube(bm_sr, size=1.0)
    m_sr = bpy.data.meshes.new("Walk_SummitKeep_FrontStair")
    bm_sr.to_mesh(m_sr)
    bm_sr.free()
    srw = bpy.data.objects.new("Walk_SummitKeep_FrontStair", m_sr)
    srw.location = (s_mid.x, s_mid.y, s_mid.z + s_step_rise * 0.25 - (s_ramp_t * 0.5) / math.cos(s_pitch))
    srw.scale = (6.2, s_delta.length + 0.6, s_ramp_t)
    srw.rotation_euler = Matrix.Rotation(s_pitch, 4, "X").to_euler("XYZ")
    walk_objs.append(srw)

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

        # Hanging warm chochin lantern suspended by a rod beneath the nuki beam
        lan_anchor = rot_m @ Vector((px * 0.65, 0.0, 3.82 * scale))
        add_hanging_lantern(col, f"{name}_Lantern_{sign}", lan_anchor, rot_z, mats, scale=scale, cord_len=0.34 * scale)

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


def build_stairway(col, walk_objs, col_objs, name, p0, p1, width, steps, mats, lantern_mode="all"):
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

    # Invisible smooth inclined ramp plane in WalkableSurface so character glides up/down without sinking into step risers
    abs_rise = abs(delta.z) / max(1, steps)
    ramp_t = 0.35
    ramp_mat_rot = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "X")
    bm_r = bmesh.new()
    bmesh.ops.create_cube(bm_r, size=1.0)
    mr = bpy.data.meshes.new(f"Walk_{name}")
    bm_r.to_mesh(mr)
    bm_r.free()
    rw = bpy.data.objects.new(f"Walk_{name}", mr)
    rw.location = (mid.x, mid.y, mid.z + abs_rise * 0.22 - (ramp_t * 0.5) / math.cos(pitch))
    rw.scale = (width - 0.4, total_len + 1.4, ramp_t)
    rw.rotation_euler = ramp_mat_rot.to_euler("XYZ")
    walk_objs.append(rw)

    # Solid sloped stone bedding underneath steps
    bed = bpy.data.objects.new(f"{name}_Bed", mr.copy())
    bed.location = (mid.x, mid.y, mid.z - 0.68)
    bed.scale = (width, total_len + 1.0, 1.1)
    bed.rotation_euler = ramp_mat_rot.to_euler("XYZ")
    bed.data.materials.append(mats["stone_plinth"])
    col.objects.link(bed)

    # Individual visible carved stone risers (handles both ascending and descending stairs cleanly)
    step_depth = horiz_len / steps + 0.18
    step_h = max(0.32, abs_rise * 1.4)
    for i in range(steps):
        t = (i + 0.5) / steps
        sp = v0.lerp(v1, t)
        add_box(col, f"{name}_Step_{i}", (sp.x, sp.y, sp.z - step_h * 0.5), (width - 0.7, step_depth, step_h), (0.0, 0.0, yaw), mats["stone_step"])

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

        if lantern_mode == "all":
            lan_stops = ((0.06, "Bot"), (0.50, "Mid"), (0.94, "Top"))
        elif lantern_mode == "ends":
            lan_stops = ((0.06, "Bot"), (0.94, "Top"))
        elif lantern_mode == "bot":
            lan_stops = ((0.08, "Bot"),)
        else:
            lan_stops = ()
        for end_t, end_tag in lan_stops:
            ep = v0.lerp(v1, end_t)
            # Center lanterns squarely on top of level stone pedestals built into the cheek parapet
            off = Matrix.Rotation(yaw, 3, "Z") @ Vector((sign * (width * 0.5 - 0.25), 0.0, 0.0))
            lp = ep + off
            ped_top_z = ep.z + 0.22 + 0.475 / math.cos(pitch) + 0.04
            add_box(col, f"{name}_LanPed_{sign}_{end_tag}", (lp.x, lp.y, ped_top_z - 0.36), (0.80, 0.80, 0.72), (0.0, 0.0, yaw), mats["stone_plinth"])
            build_toro_lantern(col, col_objs, f"{name}_Lan_{sign}_{end_tag}", lp.x, lp.y, ped_top_z, mats, scale=0.74, with_col=False)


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

    # Contoured rocky mountain spring & tapered stream feeding the waterfall lip (recessed cleanly inside carved riverbed!)
    snx, sny = 10, 10
    s_grid = []
    for iy in range(sny + 1):
        ty = iy / sny  # 0 at spring source (y=19.2) -> 1 at waterfall lip (y=9.8)
        sy = 19.2 - ty * 9.4
        half_w = (2.8 + 1.35 * smoothstep(0.0, 1.0, ty)) * (1.0 + 0.05 * math.sin(ty * math.pi * 2.0))
        sz = 12.16 + 0.16 * smoothstep(0.65, 1.0, ty)
        s_row = []
        for ix in range(snx + 1):
            u = (ix / snx) * 2.0 - 1.0
            sx = x_center + u * half_w
            s_row.append(bm.verts.new((sx, sy, sz)))
        s_grid.append((ty, s_row))
    for iy in range(sny):
        ty0, r0 = s_grid[iy]
        ty1, r1 = s_grid[iy + 1]
        for ix in range(snx):
            f = bm.faces.new((r0[ix], r0[ix + 1], r1[ix + 1], r1[ix]))
            f.smooth = True
            u_norm = abs((ix / snx) * 2.0 - 1.0)
            for lp in f.loops:
                col_s = c_top.lerp(c_mid, smoothstep(0.0, 0.7, ty0)).lerp(c_foam, smoothstep(0.68, 1.0, ty0) * 0.55)
                bank_foam = smoothstep(0.70, 1.0, u_norm) * 0.35
                col_s = col_s.lerp(c_foam, bank_foam)
                lp[vcol_layer] = (col_s.x, col_s.y, col_s.z, 1.0)

    mw = bpy.data.meshes.new("WaterfallCascade")
    bm.to_mesh(mw)
    bm.free()
    wo = bpy.data.objects.new("WaterfallCascade", mw)
    wo.data.materials.append(mats["waterfall"])
    col.objects.link(wo)


def build_outer_waterfalls(col, mats):
    """Add 2 outer garden cliff waterfalls flowing East & West from the sunken garden canal into the sea."""
    c_top = Vector((0.32, 0.76, 0.94))
    c_mid = Vector((0.46, 0.86, 0.98))
    c_foam = Vector((0.92, 0.98, 1.00))

    specs = [
        # (name, y_c, x_lip, x_pool, z_lip, width, dir_sign)
        ("Waterfall_NW", 80.5, -35.8, -46.5, 8.15, 5.8, -1.0),
        ("Waterfall_NE", 80.5, 34.8, 45.5, 8.15, 5.8, 1.0),
    ]
    for wname, yc, x0, x1, z0, width, dsign in specs:
        bm = bmesh.new()
        vcol_layer = bm.loops.layers.color.new("Col")
        ny, nz = 10, 16
        grid = []
        for iz in range(nz + 1):
            t = iz / nz
            x = x0 + (t ** 0.80) * (x1 - x0)
            z = z0 - (t ** 1.72) * (z0 - (WATER_Z - 0.5))
            row = []
            for iy in range(ny + 1):
                u = (iy / ny) * 2.0 - 1.0
                y = yc + u * (width * 0.5) * (0.88 + 0.22 * t)
                x_rib = x + dsign * 0.28 * math.sin(u * math.pi * 4.0) * (1.0 - t * 0.35)
                row.append(bm.verts.new((x_rib, y, z)))
            grid.append(row)

        for iz in range(nz):
            for iy in range(ny):
                f = bm.faces.new((grid[iz][iy], grid[iz + 1][iy], grid[iz + 1][iy + 1], grid[iz][iy + 1]))
                f.smooth = True
                for lp in f.loops:
                    tz = iz / nz
                    u_norm = abs((iy / ny) * 2.0 - 1.0)
                    col_v = c_top.lerp(c_mid, smoothstep(0.0, 0.55, tz)).lerp(c_foam, smoothstep(0.58, 0.96, tz))
                    rib = 0.5 + 0.5 * math.sin(u_norm * 12.0 + tz * 6.0)
                    col_v = col_v.lerp(c_foam, 0.35 * rib + 0.25 * smoothstep(0.75, 1.0, u_norm))
                    lp[vcol_layer] = (col_v.x, col_v.y, col_v.z, 1.0)

        segs = 18
        cv = bm.verts.new((x1 + dsign * 0.8, yc, WATER_Z + 0.14))
        outer = [bm.verts.new((x1 + dsign * 0.8 + math.cos(2 * math.pi * i / segs) * (width * 1.05), yc + math.sin(2 * math.pi * i / segs) * (width * 1.15), WATER_Z + 0.04)) for i in range(segs)]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((cv, outer[i], outer[j]))
            f.smooth = True
            for lp in f.loops:
                d_c = (lp.vert.co - Vector((x1 + dsign * 0.8, yc, WATER_Z))).length
                cf = c_foam.lerp(c_mid, smoothstep(1.6, width * 1.1, d_c))
                lp[vcol_layer] = (cf.x, cf.y, cf.z, 1.0)

        mw = bpy.data.meshes.new(wname)
        bm.to_mesh(mw)
        bm.free()
        wo = bpy.data.objects.new(wname, mw)
        wo.data.materials.append(mats["waterfall"])
        col.objects.link(wo)


def build_outer_coastal_geology(col, mats):
    """Build jagged low-poly stratified cliff buttresses, natural overhangs, 4 arched sea caves, and sealed seabed hull."""
    rng = random.Random(719)
    c_slate_dark = Vector((0.18, 0.21, 0.26))
    c_slate = Vector((0.25, 0.28, 0.34))
    c_granite = Vector((0.33, 0.36, 0.41))
    c_moss = Vector((0.24, 0.43, 0.20))

    bm = bmesh.new()
    vcol_layer = bm.loops.layers.color.new("Col")

    def add_craggy_buttress(cx, cy, z_bot, z_top, rad_w, rad_d, rot_z, tilt_out=0.22, seed_val=0):
        """Sculpt an irregular multi-tiered low-poly rocky crag/overhang buttress with pitched facets (no flat lids!)."""
        srng = random.Random(seed_val)
        segs = 7
        mid_z = z_bot + (z_top - z_bot) * srng.uniform(0.50, 0.62)
        out_x = math.cos(rot_z)
        out_y = math.sin(rot_z)

        r0, r1, r2 = [], [], []
        for s in range(segs):
            ang = rot_z + (s / segs) * math.pi * 2.0 + srng.uniform(-0.16, 0.16)
            ca, sa = math.cos(ang), math.sin(ang)
            j0 = srng.uniform(0.88, 1.18)
            j1 = srng.uniform(0.76, 1.16)
            j2 = srng.uniform(0.55, 0.88)

            # Base widens underwater; mid protrudes slightly outward as a rocky ledge/overhang
            p0 = Vector((cx + ca * rad_w * j0, cy + sa * rad_d * j0, z_bot))
            p1 = Vector((
                cx + ca * rad_w * 0.92 * j1 + out_x * rad_w * tilt_out,
                cy + sa * rad_d * 0.92 * j1 + out_y * rad_d * tilt_out,
                mid_z + srng.uniform(-0.45, 0.55),
            ))
            # Tapered irregular shoulder ring just below crag apex
            p2 = Vector((
                cx + ca * rad_w * 0.45 * j2 + out_x * rad_w * (tilt_out * 0.55),
                cy + sa * rad_d * 0.45 * j2 + out_y * rad_d * (tilt_out * 0.55),
                z_top - srng.uniform(0.25, 0.95),
            ))
            r0.append(bm.verts.new(p0))
            r1.append(bm.verts.new(p1))
            r2.append(bm.verts.new(p2))

        apex = bm.verts.new((
            cx + out_x * rad_w * 0.15 + srng.uniform(-0.4, 0.4),
            cy + out_y * rad_d * 0.15 + srng.uniform(-0.4, 0.4),
            z_top + srng.uniform(0.15, 0.65),
        ))

        for s in range(segs):
            sn = (s + 1) % segs
            # Lower face (bot -> mid)
            f_lo = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f_lo.smooth = False
            shade_lo = c_slate_dark.lerp(c_slate, srng.uniform(0.1, 0.8))
            for lp in f_lo.loops:
                lp[vcol_layer] = (shade_lo.x, shade_lo.y, shade_lo.z, 1.0)

            # Mid overhang face (mid -> upper shoulder)
            f_mid = bm.faces.new((r1[s], r1[sn], r2[sn], r2[s]))
            f_mid.smooth = False
            shade_mid = c_slate.lerp(c_granite, srng.uniform(0.15, 0.85))
            for lp in f_mid.loops:
                lp[vcol_layer] = (shade_mid.x, shade_mid.y, shade_mid.z, 1.0)

            # Sloped crown facet (shoulder -> apex) with subtle moss touch on gentler caps
            f_top = bm.faces.new((r2[s], r2[sn], apex))
            f_top.smooth = False
            cap_col = c_granite.lerp(c_moss, 0.35 if z_top > WATER_Z + 1.5 else 0.05)
            for lp in f_top.loops:
                lp[vcol_layer] = (cap_col.x, cap_col.y, cap_col.z, 1.0)

    # 1. Irregular Craggy Cliff Buttresses & Natural Rock Overhangs around Perimeter & Escarpments
    # Positioned carefully along cliff skirts while keeping Zen gardens, MoonDeck & all 3 waterfalls open!
    buttresses = [
        # Summit South/Side shoulders transitioning into Northern Garden Cliffs
        (-28.0, 56.0, 10.6, 4.2, 3.8), (28.0, 56.0, 10.6, 4.2, 3.8),
        # Western Rim of Northern Imperial Garden (framing Waterfall_NW at y=80.5!)
        (-38.0, 68.0, 8.6, 4.4, 4.0), (-39.5, 74.0, 8.4, 4.0, 3.6), (-41.5, 87.0, 8.4, 4.2, 3.8),
        (-38.5, 96.0, 8.6, 4.6, 4.2), (-34.5, 106.0, 9.2, 4.6, 4.2), (-29.0, 114.5, 9.2, 4.8, 4.2),
        # Northern Back Escarpment of Imperial Garden (craggy dramatic sea-cliffs facing North ocean!)
        (-20.0, 119.5, 9.4, 5.0, 4.4), (-10.0, 122.0, 9.2, 5.0, 4.2), (0.0, 122.5, 9.2, 5.2, 4.2),
        (10.0, 122.0, 9.2, 5.0, 4.2), (20.0, 119.5, 9.4, 4.8, 4.2), (28.0, 114.0, 9.2, 4.8, 4.2),
        # Eastern Rim of Northern Imperial Garden (framing Waterfall_NE at y=80.5!)
        (33.5, 105.0, 9.2, 4.6, 4.2), (37.5, 95.5, 8.6, 4.6, 4.2), (40.5, 87.0, 8.4, 4.2, 3.8),
        (38.5, 74.0, 8.4, 4.0, 3.6), (37.0, 67.0, 8.6, 4.4, 4.0),
        # North-West & North-East Lower Cape Crags
        (-49.0, 42.0, 5.2, 4.2, 3.8), (-55.0, 32.0, 3.8, 4.0, 3.8),
        (48.0, 36.0, 5.0, 4.2, 3.8), (48.5, 18.0, 8.2, 4.2, 4.0),
        # West Headland Cliffs under WestCliffPagoda & SW terraced shore
        (-52.5, 14.5, 7.4, 4.4, 4.0), (-55.5, 2.0, 7.8, 4.6, 4.2), (-52.0, -16.5, 5.2, 4.4, 4.0),
        (-44.5, -26.5, 3.4, 4.2, 3.8), (-37.0, -35.5, 2.6, 3.8, 3.6),
        # East Peninsula & Waterfall #1 Gorge Walls
        (59.0, -23.0, 2.6, 4.0, 4.0), (54.5, -35.5, 2.4, 3.8, 3.8),
        (37.5, 6.5, 9.6, 3.6, 3.6), (24.0, 5.5, 8.0, 3.4, 3.4),
        # South coastal headland spurs framing harbor bays
        (27.5, -46.0, 1.8, 3.6, 3.6), (-18.5, -51.5, 1.6, 3.6, 3.4),
    ]

    for idx, (cx, cy, z_top_hint, rw, rd) in enumerate(buttresses):
        th = terrain_height(cx, cy)
        z_top = max(z_top_hint, th + 0.35)
        out_ang = math.atan2(cy - 18.0, cx)
        add_craggy_buttress(cx, cy, -5.0, z_top, rw, rd, out_ang, tilt_out=0.26, seed_val=idx * 41 + 3)
        sx = cx + math.cos(out_ang) * (rw * 0.72)
        sy = cy + math.sin(out_ang) * (rd * 0.72)
        add_craggy_buttress(sx, sy, -5.2, min(z_top - 2.2, WATER_Z + rng.uniform(2.2, 4.8)), rw * 0.80, rd * 0.76, out_ang + 0.4, tilt_out=0.30, seed_val=idx * 41 + 19)

    # 2. Sealed Tapered Underwater Island Foundation Skirt shifted to span entire expanded island + North Garden
    hull_segs = 36
    ring_top, ring_mid, ring_bot = [], [], []
    cy_hull = 18.0
    for i in range(hull_segs):
        ang = (i / hull_segs) * math.pi * 2.0
        w_j = 1.0 + 0.08 * math.sin(ang * 3.0 + 0.6) + 0.05 * math.cos(ang * 5.0)
        rx_t, ry_t = 68.0 * w_j, 98.0 * w_j
        rx_m, ry_m = 56.0 * w_j, 84.0 * w_j
        rx_b, ry_b = 30.0 * w_j, 52.0 * w_j
        ring_top.append(bm.verts.new((math.cos(ang) * rx_t, cy_hull + math.sin(ang) * ry_t, WATER_Z - 1.0)))
        ring_mid.append(bm.verts.new((math.cos(ang) * rx_m, cy_hull + math.sin(ang) * ry_m, WATER_Z - 5.2)))
        ring_bot.append(bm.verts.new((math.cos(ang) * rx_b, cy_hull + math.sin(ang) * ry_b, WATER_Z - 10.8)))

    for i in range(hull_segs):
        j = (i + 1) % hull_segs
        for v_quad in ((ring_mid[i], ring_mid[j], ring_top[j], ring_top[i]), (ring_bot[i], ring_bot[j], ring_mid[j], ring_mid[i])):
            f = bm.faces.new(v_quad)
            f.smooth = False
            for lp in f.loops:
                lp[vcol_layer] = (c_slate_dark.x, c_slate_dark.y, c_slate_dark.z, 1.0)
    f_bottom = bm.faces.new(list(reversed(ring_bot)))
    for lp in f_bottom.loops:
        lp[vcol_layer] = (c_slate_dark.x * 0.85, c_slate_dark.y * 0.85, c_slate_dark.z * 0.88, 1.0)

    # 3. Four Hollow Arched Sea Caves & Natural Rock Overhang Grottos sculpted at shoreline cliff faces
    sea_caves = [
        ("SeaCave_West", -56.5, -8.5, math.pi),
        ("SeaCave_NW", -43.5, 102.0, 2.55),
        ("SeaCave_North", 12.0, 127.0, 1.38),
        ("SeaCave_East", 60.5, -16.5, -0.18),
    ]
    for cidx, (cname, cx, cy, out_ang) in enumerate(sea_caves):
        in_x, in_y = -math.cos(out_ang), -math.sin(out_ang)
        perp_x, perp_y = -math.sin(out_ang), math.cos(out_ang)
        add_craggy_buttress(cx + perp_x * 3.2, cy + perp_y * 3.2, -4.6, WATER_Z + 4.4, 2.6, 2.4, out_ang + 0.3, tilt_out=0.22, seed_val=900 + cidx * 17)
        add_craggy_buttress(cx - perp_x * 3.2, cy - perp_y * 3.2, -4.6, WATER_Z + 4.6, 2.6, 2.4, out_ang - 0.3, tilt_out=0.22, seed_val=905 + cidx * 17)
        add_craggy_buttress(cx - in_x * 1.0, cy - in_y * 1.0, WATER_Z + 3.2, WATER_Z + 6.2, 4.4, 3.8, out_ang, tilt_out=0.38, seed_val=910 + cidx * 17)
        # Shadowed hollow cave recess opening straight toward the water
        rm = Matrix.Translation((cx + in_x * 1.6, cy + in_y * 1.6, WATER_Z)) @ Matrix.Rotation(out_ang, 4, "Z")
        add_box(col, f"{cname}_DarkHollow", rm @ Vector((0.0, 0.0, 1.6)), (4.2, 3.8, 3.6), (0.0, 0.0, out_ang), mats["sea_cave"])

    mc = bpy.data.meshes.new("CoastalCliffStrata")
    bm.to_mesh(mc)
    bm.free()
    co = bpy.data.objects.new("CoastalCliffStrata", mc)
    co.data.materials.append(mats["cliff_rock"])
    col.objects.link(co)


def build_stone_moon_bridge(col, walk_objs, col_objs, name, p0, p1, width, mats):
    """Build an arched carved light-stone Japanese moon bridge (taiko-ishi-bashi) across garden canals."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    steps = 12
    seg_len = delta.length / steps + 0.25
    yaw = math.atan2(delta.y, delta.x)

    for i in range(steps):
        t = (i + 0.5) / steps
        t_next = min(1.0, (i + 1.0) / steps)
        t_prev = max(0.0, i / steps)
        pos = v0.lerp(v1, t)
        pos.z += 1.45 * math.sin(t * math.pi)
        z_next = v0.lerp(v1, t_next).z + 1.45 * math.sin(t_next * math.pi)
        z_prev = v0.lerp(v1, t_prev).z + 1.45 * math.sin(t_prev * math.pi)
        pitch = -math.atan2(z_next - z_prev, delta.length / steps)

        rot_e = (Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "Y")).to_euler("XYZ")
        add_box(col, f"{name}_Deck_{i}", (pos.x, pos.y, pos.z - 0.16), (seg_len, width, 0.34), rot_e, mats["stone_step"], walkable_list=walk_objs)

        for sign in (-1.0, 1.0):
            rail_off = Matrix.Rotation(yaw, 3, "Z") @ Vector((0.0, sign * (width * 0.5 - 0.16), 0.42))
            add_box(col, f"{name}_Rail_{i}_{sign}", pos + rail_off, (seg_len, 0.28, 0.72), rot_e, mats["stone_plinth"], collider_list=col_objs)
            if i in (0, 11):
                post_off = Matrix.Rotation(yaw, 3, "Z") @ Vector((0.0, sign * (width * 0.5 - 0.16), 0.55))
                pp = pos + post_off
                add_box(col, f"{name}_Post_{i}_{sign}", pp, (0.42, 0.42, 1.15), (0.0, 0.0, yaw), mats["stone_plinth"])
                add_box(col, f"{name}_Lan_{i}_{sign}", pp + Vector((0.0, 0.0, 0.72)), (0.30, 0.30, 0.34), (0.0, 0.0, yaw), mats["lantern_glow"])


def build_imperial_garden_pavilion(col, walk_objs, col_objs, x, y, z0, mats):
    """Build the open-air Crimson-Pillar Sanctuary Pavilion centerpiece (explorable stairs & walkable interior deck!)."""
    w, d = 11.4, 10.6
    podium_h = 1.25
    deck_z = z0 + podium_h

    # Stone foundation plinth & walkable polished cedar sanctuary floor (keep South & East stair entries open!)
    add_box(col, "ImpPav_StoneBase", (x, y, deck_z - podium_h * 0.5 - 0.05), (w + 0.8, d + 0.8, podium_h + 0.1), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "ImpPav_WalkFloor", (x, y, deck_z - 0.12), (w, d, 0.26), (0.0, 0.0, 0.0), mats["wood_warm"], walkable_list=walk_objs)

    # Perimeter plinth colliders leaving South (4.6m) and East (3.6m) staircase openings unobstructed
    add_box(col, "Col_ImpPavBase_N", (x, y + d * 0.5 + 0.1, deck_z - podium_h * 0.5), (w + 0.8, 0.6, podium_h + 0.1), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    add_box(col, "Col_ImpPavBase_W", (x - w * 0.5 - 0.1, y, deck_z - podium_h * 0.5), (0.6, d + 0.8, podium_h + 0.1), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    for sx in (-1.0, 1.0):
        add_box(col, f"Col_ImpPavBase_S_{sx}", (x + sx * 4.2, y - d * 0.5 - 0.1, deck_z - podium_h * 0.5), (3.8, 0.6, podium_h + 0.1), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    for sy in (-1.0, 1.0):
        add_box(col, f"Col_ImpPavBase_E_{sy}", (x + w * 0.5 + 0.1, y + sy * 3.75, deck_z - podium_h * 0.5), (0.6, 3.9, podium_h + 0.1), (0.0, 0.0, 0.0), None, collider_list=col_objs)

    # Walkable Crimson-Railed Front Staircase (South -Y side facing Summit Keep)
    build_stairway(col, walk_objs, col_objs, "ImpPav_FrontStair", (x, y - d * 0.5 - 3.6, z0), (x, y - d * 0.5, deck_z), 4.6, 5, mats, lantern_mode="none")
    # East Side Staircase stepping down toward Bridge #3
    build_stairway(col, walk_objs, col_objs, "ImpPav_EastStair", (x + w * 0.5 + 3.2, y, z0), (x + w * 0.5, y, deck_z), 3.6, 5, mats, lantern_mode="none")

    # 8 Tall Crimson Lacquer Columns around perimeter (leaves interior spacious & fully walkable!)
    col_h = 4.6
    px_list = [-w * 0.44, 0.0, w * 0.44]
    py_list = [-d * 0.43, d * 0.43]
    for xi, ox in enumerate(px_list):
        for yi, oy in enumerate(py_list):
            if ox == 0.0 and yi == 0:
                continue  # keep front stair opening wide clear
            add_cylinder(col, f"ImpPav_Col_{xi}_{yi}", (x + ox, y + oy, deck_z + col_h * 0.5), 0.28, 0.24, col_h, segments=12, mat=mats["lacquer_red"])
            add_box(col, f"Col_ImpPav_{xi}_{yi}", (x + ox, y + oy, deck_z + 1.4), (0.75, 0.75, 2.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)
    # Two outer side-mid columns on West/East edges
    for s_idx, ox in enumerate((-w * 0.44, w * 0.44)):
        if s_idx == 1:
            continue  # leave East stair open
        add_cylinder(col, f"ImpPav_SideCol_{s_idx}", (x + ox, y, deck_z + col_h * 0.5), 0.28, 0.24, col_h, segments=12, mat=mats["lacquer_red"])
        add_box(col, f"Col_ImpPavSide_{s_idx}", (x + ox, y, deck_z + 1.4), (0.75, 0.75, 2.8), (0.0, 0.0, 0.0), None, collider_list=col_objs)

    # Open Crimson Balcony Waist-Rails on non-stair faces + Corner Guardrails
    add_box(col, "ImpPav_Rail_N", (x, y + d * 0.43, deck_z + 0.55), (w * 0.88, 0.24, 0.92), (0.0, 0.0, 0.0), mats["lacquer_red"], collider_list=col_objs)
    add_box(col, "ImpPav_Rail_W", (x - w * 0.44, y, deck_z + 0.55), (0.24, d * 0.86, 0.92), (0.0, 0.0, 0.0), mats["lacquer_red"], collider_list=col_objs)
    for sx in (-1.0, 1.0):
        add_box(col, f"ImpPav_Rail_S_{sx}", (x + sx * (w * 0.32), y - d * 0.43, deck_z + 0.55), (w * 0.26, 0.24, 0.92), (0.0, 0.0, 0.0), mats["lacquer_red"], collider_list=col_objs)
        # Hanging Glowing Paper Lanterns suspended from front eave corners
        lan_anchor = Vector((x + sx * (w * 0.46), y - d * 0.46, deck_z + col_h - 0.12))
        add_hanging_lantern(col, f"ImpPav_Lantern_{sx}", lan_anchor, 0.0, mats, scale=1.08, cord_len=0.34)
    for sy in (-1.0, 1.0):
        add_box(col, f"ImpPav_Rail_E_{sy}", (x + w * 0.44, y + sy * (d * 0.30), deck_z + 0.55), (0.24, d * 0.26, 0.92), (0.0, 0.0, 0.0), mats["lacquer_red"], collider_list=col_objs)

    # Perimeter upper scarlet beam frame + Golden decorative eave cornice
    add_box(col, "ImpPav_TopBeam", (x, y, deck_z + col_h), (w + 0.3, d + 0.3, 0.36), (0.0, 0.0, 0.0), mats["lacquer_red"])
    add_box(col, "ImpPav_GoldTrim", (x, y, deck_z + col_h + 0.22), (w + 0.45, d + 0.45, 0.14), (0.0, 0.0, 0.0), mats["gold"])

    # Sweeping Double-Tiered Japanese Dark-Slate Roof + Golden Sorin Finial
    build_curved_roof(
        col,
        "ImpPav_LowerRoof",
        (x, y, deck_z + col_h + 0.28),
        w,
        d,
        1.85,
        overhang=1.65,
        flare=0.72,
        mat_roof=mats["roof_slate"],
        mat_trim=mats["roof_trim"],
        mat_wood=mats["wood_warm"],
        mat_gold=mats["gold"],
        is_square_pagoda=True,
    )
    # Upper recessed gallery core with warm glowing shoji crown & second roof tier
    uw, ud, uh = w * 0.62, d * 0.62, 2.15
    uz = deck_z + col_h + 1.45
    build_building_body(col, None, "ImpPav_Crown", (x, y, uz), uw, ud, uh, 0.0, mats, pillar_mat_key="lacquer_red", add_porch=True, door_front=False, windows_per_side=2)
    build_curved_roof(
        col,
        "ImpPav_UpperRoof",
        (x, y, uz + uh),
        uw,
        ud,
        2.35,
        overhang=1.35,
        flare=0.70,
        mat_roof=mats["roof_slate"],
        mat_trim=mats["roof_trim"],
        mat_wood=mats["wood_warm"],
        mat_gold=mats["gold"],
        is_square_pagoda=True,
        spire_h=3.2,
    )


def build_northern_imperial_garden(col, walk_objs, col_objs, sakura_prefabs, nature_bank, mats):
    """Build the sprawling explorable Northern Imperial Sakura Garden with sunken canals, stone bridges, stairs & red pavilion."""
    rng = random.Random(8842)

    # 1. Summit Bypass Walkways around WestWing & EastWing leading North onto Twin Garden Entrance Stairs
    add_box(col, "SummitWestBypass", (-16.5, 45.0, 13.30), (5.6, 21.0, 0.32), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "SummitEastBypass", (16.5, 45.0, 13.30), (5.6, 21.0, 0.32), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "SummitRearPromenade", (0.0, 53.6, 13.30), (38.0, 3.6, 0.32), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)

    # Twin Wide Stone Stairways descending cleanly from Summit Rear Wings (z=13.4) -> Northern Garden Entry Promenade (z=8.4)
    build_stairway(col, walk_objs, col_objs, "GardenEntryStair_W", (-16.5, 54.0, 13.42), (-16.5, 68.5, 8.45), 5.8, 15, mats)
    build_stairway(col, walk_objs, col_objs, "GardenEntryStair_E", (16.5, 54.0, 13.42), (16.5, 68.5, 8.45), 5.8, 15, mats)

    # 2. Walkable Garden Entry Plaza, Continuous Mid Crosswalk (spanning full width of East Zen Stair!), Western Torii Path & Pavilion Courtyard
    add_box(col, "GardenSouthApron", (0.0, 71.0, 8.32), (44.0, 7.6, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "GardenMidCrosswalk", (1.25, 88.0, 8.32), (53.5, 5.4, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "GardenWestToriiWalk", (-22.0, 93.0, 8.32), (7.6, 12.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Grounded Stone Bastion + East Zen Garden Court (flush with GardenTerraceEastStair at y=94.0, zero cantilever!)
    add_box(col, "GardenEastZenBastion", (24.4, 101.8, 6.25), (11.6, 16.4, 6.10), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "GardenEastZenWalk", (24.4, 101.8, 9.30), (10.8, 15.6, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)

    # Step up from Lower Imperial Lawn (z=8.45) -> Upper Pavilion Courtyard (z=9.45) flush with walkways
    build_stairway(col, walk_objs, col_objs, "GardenTerraceCenterStair", (0.0, 90.2, 8.45), (0.0, 93.8, 9.45), 8.0, 4, mats, lantern_mode="none")
    build_stairway(col, walk_objs, col_objs, "GardenTerraceEastStair", (24.5, 90.2, 8.45), (24.5, 94.0, 9.45), 5.6, 4, mats, lantern_mode="none")
    # Solid grounded stone terrace courtyard + retaining masonry skirt (no floating slab edge!)
    add_box(col, "GardenPavilionCourtBase", (0.0, 99.0, 8.85), (20.8, 10.8, 1.05), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "GardenPavilionCourt", (0.0, 99.0, 9.32), (20.2, 10.4, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    for sx in (-1.0, 1.0):
        add_box(col, f"GardenCourtCurb_S_{sx}", (sx * 7.2, 93.8, 9.65), (6.0, 0.55, 0.48), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)
    add_box(col, "GardenPavilionEastLanding", (9.2, 106.5, 9.32), (3.4, 5.2, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)

    # 3. Three Arched Carved Stone Moon Bridges spanning the Sunken Koi Canals
    build_stone_moon_bridge(col, walk_objs, col_objs, "GardenMoonBridge_W", (-12.0, 74.2, 8.45), (-12.0, 86.8, 8.45), 4.6, mats)
    build_stone_moon_bridge(col, walk_objs, col_objs, "GardenMoonBridge_E", (12.0, 74.2, 8.45), (12.0, 86.8, 8.45), 4.6, mats)
    build_stone_moon_bridge(col, walk_objs, col_objs, "GardenPavilionBridge_E", (10.2, 106.5, 9.45), (20.8, 106.5, 9.45), 4.4, mats)

    # Sunken Canal Water Ribbons (filling carved canal bed seamlessly!)
    add_box(col, "GardenCanalWater_H", (-0.5, 80.5, 7.86), (74.0, 6.2, 0.22), (0.0, 0.0, 0.0), mats["waterfall_stream"])
    add_box(col, "GardenCanalWater_V", (14.5, 96.0, 7.86), (5.8, 28.0, 0.22), (0.0, 0.0, 0.0), mats["waterfall_stream"])

    # Stone Canal Curbs guarding sunken water drops (leaving Moon Bridge openings unobstructed!)
    for cx0, cx1, cy_b, bname in [
        (-33.0, -15.2, 77.3, "CanalCurb_S1"),
        (-8.8, 8.8, 77.3, "CanalCurb_S2"),
        (15.2, 33.0, 77.3, "CanalCurb_S3"),
        (-33.0, -15.2, 83.7, "CanalCurb_N1"),
        (-8.8, 8.8, 83.7, "CanalCurb_N2"),
        (15.2, 33.0, 83.7, "CanalCurb_N3"),
    ]:
        add_box(col, bname, ((cx0 + cx1) * 0.5, cy_b, 8.48), (abs(cx1 - cx0), 0.55, 0.62), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)

    # 4. Hero Open-Air Crimson-Pillar Sanctuary Pavilion + Western Cliff Torii Gate
    build_imperial_garden_pavilion(col, walk_objs, col_objs, 0.0, 106.5, 9.42, mats)
    build_torii_gate(col, col_objs, "GardenWestTorii", -23.5, 97.5, 8.44, -0.35, 1.15, mats)

    # 5. Zen Dry Gravel Sanctuary (East Courtyard beside Pavilion Bridge) & Scenic Stepping-Stone Loops
    zx, zy = 24.4, 100.8
    zz = 9.42
    add_cylinder(col, "GardenEastZenPad", (zx, zy, zz + 0.05), 4.2, 4.0, 0.24, segments=16, mat=mats["garden_gravel"])
    for bi in range(14):
        ba = (bi / 14.0) * math.pi * 2.0
        add_box(col, f"GardenEastZenRim_{bi}", (zx + math.cos(ba) * 4.4, zy + math.sin(ba) * 4.4, zz + 0.14), (1.2, 0.64, 0.40), (0.0, 0.0, ba + math.pi * 0.5), mats["moss_stone"])
    for ri, (dx, dy, sc) in enumerate([(-1.1, 0.4, 2.8), (1.4, -0.4, 2.3), (0.1, 1.2, 2.0)]):
        spawn_nature_instance(col, None, nature_bank, "rock_granite" if ri == 0 else "rock_river", f"GardenZenRock_{ri}", (zx + dx, zy + dy, zz + 0.15), (sc, sc * 0.9, sc * 1.25), (0.0, 0.0, rng.uniform(0, 6.28)), variant_idx=ri)

    # Warm Stone Toro Lanterns illuminating bridges, pavilion & outer garden paths at night
    for idx, (lx, ly, lz) in enumerate([
        (-19.5, 69.5, 8.42), (19.5, 69.5, 8.42),
        (-28.0, 88.5, 8.42), (28.0, 88.5, 8.42),
        (-9.4, 94.4, 9.47), (9.4, 94.4, 9.47),
        (-18.5, 108.5, 9.42), (18.5, 108.5, 9.42),
        (-27.5, 95.5, 8.42), (-19.5, 100.5, 8.42),
    ]):
        build_toro_lantern(col, col_objs, f"GardenToro_{idx}", lx, ly, lz, mats, scale=0.90)

    # 6. Lush Volumetric Anime Sakura Trees & Cliff Bonsai Flora lining the Northern Imperial Garden!
    # Includes both low weeping sakura & tall proud trunked sakura trees matching the reference garden photo!
    garden_sakura = [
        # Framing cliff edges along West & East garden corners (all grounded cleanly inside guardrails!)
        (-31.5, 72.5, 0.56, 1.0), (31.5, 72.0, 0.54, 1.0),
        (-31.0, 89.2, 0.58, 1.0), (31.6, 89.2, 0.54, 1.0),
        (-24.8, 106.8, 0.62, 1.15), (-21.8, 112.5, 0.66, 1.25),
        # Towering behind & flanking the Red-Pillar Pavilion!
        (-12.5, 114.2, 0.70, 1.22), (12.5, 114.2, 0.68, 1.20),
        (0.0, 114.8, 0.74, 1.15), (24.0, 112.2, 0.64, 1.25),
        # Cozy accent blossoms framing walkways & Torii (kept cleanly off stone plazas & stair corners!)
        (-19.5, 92.4, 0.48, 1.0), (29.2, 74.0, 0.48, 1.0),
        (-25.0, 100.8, 0.52, 1.0), (27.8, 71.5, 0.46, 1.0),
    ]
    for idx, (sx, sy, sc, z_stretch) in enumerate(garden_sakura):
        sz = terrain_height(sx, sy)
        if sz > 1.5:
            trunk, canopy = sakura_prefabs[idx % len(sakura_prefabs)]
            for part_name, src_part in (("Trunk", trunk), ("Canopy", canopy)):
                obj = bpy.data.objects.new(f"SakuraInst_{part_name}_Garden_{idx}", src_part.data)
                obj.location = (sx, sy, sz - 0.12)
                obj.scale = (sc, sc, sc * z_stretch)
                obj.rotation_euler = (0.0, 0.0, rng.uniform(0.0, 6.28))
                col.objects.link(obj)
            add_box(col, f"TreeCol_GardenSak_{idx}", (sx, sy, sz + 1.5), (1.0, 1.0, 3.0), (0.0, 0.0, 0.0), None, collider_list=col_objs)

    # Nature_Library_1087 shrubs, alpine pines, wildflowers & outer cliff rocks around the Northern Garden
    garden_nature = [
        (-24.5, 72.0, 2.3, "shrub_azalea"), (24.5, 72.0, 2.3, "shrub_boxwood"),
        (-6.0, 74.5, 2.1, "shrub_juniper"), (6.0, 74.5, 2.1, "shrub_azalea"),
        (-29.0, 93.0, 2.4, "shrub_boxwood"), (31.2, 91.8, 2.3, "shrub_juniper"),
        (-16.0, 112.0, 2.5, "shrub_azalea"), (16.0, 112.0, 2.5, "shrub_boxwood"),
        (-41.5, 104.5, 2.2, "spruce"), (38.5, 104.5, 2.2, "spruce"),
        (-42.0, 38.0, 2.8, "spruce"), (44.0, 34.0, 2.8, "spruce"),
        (-26.5, 91.0, 2.2, "flower"), (27.0, 91.0, 2.2, "flower"),
        (-18.0, 104.0, 2.1, "flower"), (19.0, 109.0, 2.1, "flower"),
        (-10.0, 126.0, 2.2, "reed"), (-2.0, 126.5, 2.2, "reed"),
        (-49.0, 39.0, 2.2, "reed"), (47.0, 37.0, 2.2, "reed"),
        (-28.0, -45.0, 2.3, "reed"), (-21.0, -45.0, 2.1, "reed"),
    ]
    for idx, (fx, fy, sc, cat) in enumerate(garden_nature):
        fz = terrain_height(fx, fy)
        if fz > -0.8:
            spawn_nature_instance(col, None, nature_bank, cat, f"GardenFlora_{idx}", (fx, fy, fz - 0.08), sc, (0.0, 0.0, rng.uniform(0, 6.28)), variant_idx=idx)

    # Offshore sea stacks & river boulders framing the northern coastline & waterfall splash pools
    north_boulders = [
        (-47.0, 80.5, 4.6, "rock_river"), (46.0, 80.5, 4.6, "rock_river"),
        (-39.0, 114.0, 6.4, "rock_slate"), (-20.0, 127.0, 6.2, "rock_granite"),
        (2.0, 129.0, 6.4, "rock_slate"), (23.0, 126.0, 6.2, "rock_granite"),
        (39.0, 112.0, 6.4, "rock_slate"), (-52.0, 68.0, 6.0, "rock_slate"),
        (50.0, 66.0, 6.0, "rock_granite"), (-58.0, 22.0, 6.5, "rock_slate"),
        (-59.0, -22.0, 6.2, "rock_slate"), (56.5, 20.0, 6.0, "rock_slate"),
    ]
    for idx, (bx, by, sc, cat) in enumerate(north_boulders):
        bz = min(terrain_height(bx, by), terrain_height(bx + 1.5, by), terrain_height(bx - 1.5, by))
        spawn_nature_instance(
            col,
            None,
            nature_bank,
            cat,
            f"NorthStack_{idx}",
            (bx, by, max(-2.6, bz - 0.4)),
            (sc, sc * rng.uniform(0.85, 1.25), sc * rng.uniform(1.0, 1.45)),
            (rng.uniform(-0.1, 0.1), rng.uniform(-0.1, 0.1), rng.uniform(0, 6.28)),
            variant_idx=idx,
        )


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

    # Traditional Sculpted Japanese Coastal Sailboats (Wasen / Bezaisen) floating cleanly in deep cove & outer waters
    def add_sailboat(b_idx, bx, by, rot_z, sc=1.0):
        rm = Matrix.Translation((bx, by, WATER_Z + 0.08)) @ Matrix.Rotation(rot_z, 4, "Z")

        # 1. Sculpted Lofted Curved Hull (9 stations from transom stern x=-3.1 to swept pointed bow x=+3.8)
        # Each station: (x_pos, half_beam_bot, half_beam_top, z_keel, z_gunwale)
        stations = [
            (-3.10, 0.58, 0.84, -0.18, 0.72),
            (-2.30, 0.78, 1.06, -0.32, 0.62),
            (-1.20, 0.90, 1.20, -0.38, 0.56),
            (0.00,  0.92, 1.24, -0.40, 0.54),
            (1.15,  0.84, 1.16, -0.36, 0.60),
            (2.15,  0.62, 0.94, -0.26, 0.76),
            (2.95,  0.34, 0.62, -0.10, 0.98),
            (3.55,  0.10, 0.26,  0.16, 1.24),
            (3.92,  0.02, 0.05,  0.48, 1.46),
        ]

        def make_hull_mesh(mesh_name, z_scale_idx, mat):
            bm = bmesh.new()
            rings = []
            for sx, hb, ht, zk, zg in stations:
                # 6-vertex U-shaped cross-section: port gunwale -> port bilge -> keel -> stbd bilge -> stbd gunwale -> inner deck
                pts = [
                    Vector((sx, -ht, zg)) * sc,
                    Vector((sx, -hb, (zk + zg) * 0.42)) * sc,
                    Vector((sx,  0.0, zk)) * sc,
                    Vector((sx,  hb, (zk + zg) * 0.42)) * sc,
                    Vector((sx,  ht, zg)) * sc,
                ]
                rings.append([bm.verts.new(rm @ p) for p in pts])

            for i in range(len(rings) - 1):
                r0, r1 = rings[i], rings[i + 1]
                for k in range(4):
                    f = bm.faces.new((r0[k], r1[k], r1[k + 1], r0[k + 1]))
                    f.smooth = True

            # Stern transom cap & recessed inner floor deck
            bm.faces.new((rings[0][0], rings[0][1], rings[0][2], rings[0][3], rings[0][4]))
            # Deck surface stepping down slightly inside gunwales
            deck_rings = []
            for sx, hb, ht, zk, zg in stations[:-1]:
                dz = (zg - 0.22) if sx < 2.6 else (zg - 0.14)
                dw = max(0.04, ht - 0.12)
                deck_rings.append((
                    bm.verts.new(rm @ (Vector((sx, -dw, dz)) * sc)),
                    bm.verts.new(rm @ (Vector((sx,  dw, dz)) * sc)),
                ))
            for i in range(len(deck_rings) - 1):
                p0, s0 = deck_rings[i]
                p1, s1 = deck_rings[i + 1]
                bm.faces.new((p0, s0, s1, p1))
                # Inner hull bulwark walls from deck up to gunwale rim
                bm.faces.new((rings[i][0], rings[i + 1][0], p1, p0))
                bm.faces.new((s0, s1, rings[i + 1][4], rings[i][4]))

            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            m = bpy.data.meshes.new(mesh_name)
            bm.to_mesh(m)
            bm.free()
            o = bpy.data.objects.new(mesh_name, m)
            o.data.materials.append(mat)
            col.objects.link(o)

        make_hull_mesh(f"BoatHull_{b_idx}", 0, mats["wood_warm"])

        # Dark timber gunwale rub-rails along both port & starboard curved rims
        for side in (-1.0, 1.0):
            for i in range(len(stations) - 1):
                x0, _, ht0, _, zg0 = stations[i]
                x1, _, ht1, _, zg1 = stations[i + 1]
                p0 = Vector((x0, side * ht0, zg0)) * sc
                p1 = Vector((x1, side * ht1, zg1)) * sc
                d_seg = p1 - p0
                mid_p = (p0 + p1) * 0.5
                seg_yaw = math.atan2(d_seg.y, d_seg.x)
                seg_pitch = -math.atan2(d_seg.z, math.hypot(d_seg.x, d_seg.y))
                r_e = (Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Rotation(seg_yaw, 4, "Z") @ Matrix.Rotation(seg_pitch, 4, "Y")).to_euler("XYZ")
                add_box(col, f"BoatGunwale_{b_idx}_{side:.0f}_{i}", rm @ mid_p, (d_seg.length + 0.08 * sc, 0.14 * sc, 0.14 * sc), r_e, mats["timber"])

        # Raised curved Japanese stempost (miyoshi) + gold bow ornament
        add_box(col, f"BoatStem_{b_idx}", rm @ (Vector((3.72, 0.0, 1.24)) * sc), (0.24 * sc, 0.20 * sc, 1.05 * sc), (0.0, 0.52, rot_z), mats["timber"])
        add_box(col, f"BoatStemGold_{b_idx}", rm @ (Vector((3.98, 0.0, 1.66)) * sc), (0.18 * sc, 0.22 * sc, 0.24 * sc), (0.0, 0.52, rot_z), mats["gold"])

        # Transverse wooden deck benches (thwarts)
        for ti, tx in enumerate((1.55, 0.45, -2.55)):
            add_box(col, f"BoatThwart_{b_idx}_{ti}", rm @ (Vector((tx, 0.0, 0.44)) * sc), (0.38 * sc, 1.78 * sc, 0.10 * sc), (0.0, 0.0, rot_z), mats["timber"])

        # Stern Rudder (kaji) dipping into water + tiller handle
        add_box(col, f"BoatRudder_{b_idx}", rm @ (Vector((-3.32, 0.0, 0.06)) * sc), (0.58 * sc, 0.10 * sc, 1.15 * sc), (0.0, 0.18, rot_z), mats["timber"])
        add_box(col, f"BoatTiller_{b_idx}", rm @ (Vector((-2.78, 0.0, 0.78)) * sc), (1.05 * sc, 0.10 * sc, 0.10 * sc), (0.0, -0.10, rot_z), mats["wood_warm"])

        # 2. Traditional Japanese Deckhouse Cabin (Yagura) with Glowing Shoji Windows & Curved Roof
        cab_x = -1.25
        cab_w, cab_d, cab_h = 1.95 * sc, 1.56 * sc, 1.02 * sc
        cab_z = 0.86 * sc
        add_box(col, f"BoatCabinCore_{b_idx}", rm @ Vector((cab_x * sc, 0.0, cab_z)), (cab_w, cab_d, cab_h), (0.0, 0.0, rot_z), mats["timber"])
        for side in (-1.0, 1.0):
            # Warm glowing shoji cabin windows on port & starboard
            add_box(col, f"BoatCabWin_{b_idx}_{side:.0f}", rm @ Vector((cab_x * sc, side * (cab_d * 0.5 + 0.01), cab_z + 0.06 * sc)), (1.18 * sc, 0.06 * sc, 0.48 * sc), (0.0, 0.0, rot_z), mats["shoji_glow"])
            # Shoji window muntin bars
            add_box(col, f"BoatCabBarV_{b_idx}_{side:.0f}", rm @ Vector((cab_x * sc, side * (cab_d * 0.5 + 0.03), cab_z + 0.06 * sc)), (0.06 * sc, 0.06 * sc, 0.50 * sc), (0.0, 0.0, rot_z), mats["timber"])
            add_box(col, f"BoatCabBarH_{b_idx}_{side:.0f}", rm @ Vector((cab_x * sc, side * (cab_d * 0.5 + 0.03), cab_z + 0.06 * sc)), (1.20 * sc, 0.06 * sc, 0.06 * sc), (0.0, 0.0, rot_z), mats["timber"])
        # Arched Japanese cabin roof (curved 2-slope shell with overhanging eaves)
        for side in (-1.0, 1.0):
            add_box(
                col,
                f"BoatCabRoof_{b_idx}_{side:.0f}",
                rm @ Vector((cab_x * sc, side * 0.48 * sc, cab_z + 0.58 * sc)),
                (cab_w + 0.44 * sc, 1.06 * sc, 0.12 * sc),
                (side * 0.24, 0.0, rot_z),
                mats["roof_slate"],
            )
        add_box(col, f"BoatCabRidge_{b_idx}", rm @ Vector((cab_x * sc, 0.0, cab_z + 0.72 * sc)), (cab_w + 0.52 * sc, 0.18 * sc, 0.14 * sc), (0.0, 0.0, rot_z), mats["lacquer_red"])

        # 3. Tall Tapered Mast, Yardarm, Boom, Stays & Sculpted Billowing Ribbed Canvas Sail (Ho)
        mast_x = 0.58
        mast_h = 5.15 * sc
        add_cylinder(col, f"BoatMast_{b_idx}", rm @ Vector((mast_x * sc, 0.0, 0.38 * sc + mast_h * 0.5)), 0.12 * sc, 0.065 * sc, mast_h, segments=10, mat=mats["timber"])
        # Top yardarm (keta) & lower boom
        add_cylinder(col, f"BoatYard_{b_idx}", rm @ Vector(((mast_x + 0.12) * sc, 0.0, 4.92 * sc)), 0.07 * sc, 0.055 * sc, 3.35 * sc, segments=8, rot_euler=(math.pi * 0.5, 0.0, rot_z), mat=mats["timber"])
        add_cylinder(col, f"BoatBoom_{b_idx}", rm @ Vector(((mast_x + 0.16) * sc, 0.0, 1.72 * sc)), 0.065 * sc, 0.055 * sc, 3.15 * sc, segments=8, rot_euler=(math.pi * 0.5, 0.0, rot_z), mat=mats["timber"])
        # Crimson masthead pennant banner
        add_box(col, f"BoatPennant_{b_idx}", rm @ Vector(((mast_x - 0.48) * sc, 0.0, 5.42 * sc)), (0.95 * sc, 0.06 * sc, 0.26 * sc), (0.0, 0.08, rot_z), mats["lacquer_red"])

        # Sculpted 3D Billowing Curved Sail (6x8 grid curving forward in the sea breeze)
        bm_s = bmesh.new()
        ny_s, nz_s = 6, 8
        s_grid = []
        for iz in range(nz_s + 1):
            tz = iz / nz_s  # 0 at boom (1.72) -> 1 at yardarm (4.92)
            sz = (1.72 + tz * 3.20) * sc
            half_w = (1.42 + 0.12 * tz) * sc
            billow = math.sin(tz * math.pi) * 0.62 * sc
            row = []
            for iy in range(ny_s + 1):
                uy = (iy / ny_s) * 2.0 - 1.0  # -1..1
                sy = uy * half_w
                curve_x = (mast_x + 0.15) * sc + billow * (1.0 - 0.35 * uy * uy)
                front_v = bm_s.verts.new(rm @ Vector((curve_x + 0.04 * sc, sy, sz)))
                back_v = bm_s.verts.new(rm @ Vector((curve_x - 0.04 * sc, sy, sz)))
                row.append((front_v, back_v))
            s_grid.append(row)
        for iz in range(nz_s):
            for iy in range(ny_s):
                f00, b00 = s_grid[iz][iy]
                f10, b10 = s_grid[iz][iy + 1]
                f11, b11 = s_grid[iz + 1][iy + 1]
                f01, b01 = s_grid[iz + 1][iy]
                f1 = bm_s.faces.new((f00, f10, f11, f01))
                f2 = bm_s.faces.new((b00, b01, b11, b10))
                f1.smooth = True
                f2.smooth = True
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        m_sail = bpy.data.meshes.new(f"BoatSail_{b_idx}")
        bm_s.to_mesh(m_sail)
        bm_s.free()
        o_sail = bpy.data.objects.new(f"BoatSail_{b_idx}", m_sail)
        o_sail.data.materials.append(mats["sail_cloth"])
        col.objects.link(o_sail)

        # Horizontal bamboo sail battens + crimson heraldic stripe on sail face
        for bi, bt in enumerate((0.25, 0.50, 0.75)):
            bz = (1.72 + bt * 3.20) * sc
            bx_s = (mast_x + 0.15) * sc + math.sin(bt * math.pi) * 0.62 * sc
            add_box(col, f"BoatBatten_{b_idx}_{bi}", rm @ Vector((bx_s, 0.0, bz)), (0.09 * sc, 2.95 * sc, 0.06 * sc), (0.0, 0.0, rot_z), mats["lacquer_red" if bi == 1 else "timber"])

        # Rigging Stays (forestay to bow + twin backstays to stern corners)
        def add_stay(stag, pa, pb):
            dv = pb - pa
            mid_s = (pa + pb) * 0.5
            syaw = math.atan2(dv.y, dv.x)
            spitch = -math.atan2(dv.z, math.hypot(dv.x, dv.y))
            re = (Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Rotation(syaw, 4, "Z") @ Matrix.Rotation(spitch, 4, "Y")).to_euler("XYZ")
            add_box(col, f"BoatStay_{b_idx}_{stag}", rm @ mid_s, (dv.length, 0.035 * sc, 0.035 * sc), re, mats["timber"])

        mast_top = Vector((mast_x, 0.0, 5.15)) * sc
        add_stay("Fore", mast_top, Vector((3.55, 0.0, 1.35)) * sc)
        add_stay("BackL", mast_top, Vector((-2.90, -0.82, 0.74)) * sc)
        add_stay("BackR", mast_top, Vector((-2.90, 0.82, 0.74)) * sc)

        # 4. Raised Bow Lantern Pole + Hanging Glowing Paper Lantern + Deck Cargo Crates
        add_box(col, f"BoatLanPole_{b_idx}", rm @ (Vector((3.22, 0.0, 1.48)) * sc), (0.08 * sc, 0.08 * sc, 1.10 * sc), (0.0, 0.22, rot_z), mats["timber"])
        add_box(col, f"BoatLantern_{b_idx}", rm @ (Vector((3.42, 0.0, 1.72)) * sc), (0.28 * sc, 0.28 * sc, 0.38 * sc), (0.0, 0.0, rot_z), mats["lantern_glow"])
        add_cylinder(col, f"BoatLanCap_{b_idx}", rm @ (Vector((3.42, 0.0, 1.96)) * sc), 0.24 * sc, 0.04 * sc, 0.14 * sc, segments=6, mat=mats["roof_slate"])
        add_box(col, f"BoatCargo_{b_idx}", rm @ (Vector((1.88, -0.32, 0.62)) * sc), (0.58 * sc, 0.50 * sc, 0.42 * sc), (0.0, 0.0, rot_z + 0.18), mats["wood_warm"])
        add_cylinder(col, f"BoatBarrel_{b_idx}", rm @ (Vector((1.95, 0.34, 0.64)) * sc), 0.22 * sc, 0.20 * sc, 0.48 * sc, segments=10, mat=mats["timber"])

    boats = [
        (0, -9.4, -63.5, -1.25, 1.05),
        (1, 9.6, -63.0, -1.90, 1.05),
        (2, -68.0, -24.0, 0.85, 1.15),
        (3, 70.0, -12.0, -0.95, 1.15),
        (4, -59.0, 38.0, 0.35, 1.10),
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
    # Main Harbor Landing Plaza (z = 1.57 top, cleanly above coastal grass) + NE approach apron to Bridge Stair
    add_box(col, "HarborPlaza", (0.0, -34.0, 1.42), (24.0, 23.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "BridgeEastApron", (11.2, -23.0, 1.42), (4.2, 6.2, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Grounded Stone Bridgehead Abutment, Landing & Side Parapet Curbs sealing stair cheeks cleanly into bridge rails
    add_box(col, "BridgeWestAbutment", (19.4, -23.0, 0.55), (3.4, 6.4, 4.30), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "BridgeWestLanding", (19.4, -23.0, 2.70), (3.0, 5.8, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    for sign in (-1.0, 1.0):
        add_box(col, f"BridgeWestCurb_{sign:.0f}", (19.4, -23.0 + sign * 2.48, 3.22), (2.4, 0.65, 0.95), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)
    # Pier -> Harbor Torii short path
    add_box(col, "PierJoinPlaza", (0.0, -46.5, 1.42), (12.0, 6.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Mid Village Central Plaza (z = 6.2) + NW stone approach court leading cleanly to Upper-West Shrine Stairs
    add_box(col, "MidVillagePlaza", (0.0, 4.0, 6.10), (28.0, 26.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    add_box(col, "MidNWApproach", (-17.2, 10.6, 6.10), (8.8, 8.8, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # West Lookout Cliff Courtyard (z = 8.4) + grounded masonry retaining bastion
    add_box(col, "WestBluffPlazaBase", (-42.0, 2.0, 5.95), (15.6, 15.6, 4.50), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "WestBluffPlaza", (-42.0, 2.0, 8.30), (15.0, 15.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Upper-West Guardian Terrace Courtyard (z = 9.4) + grounded masonry retaining plinth
    add_box(col, "UpperWestPlazaBase", (-23.0, 30.0, 7.65), (14.6, 13.6, 3.30), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "UpperWestPlaza", (-23.0, 30.0, 9.30), (14.0, 13.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # East Cliff Peninsula Courtyard (z = 2.8) + deep sea-wall masonry bastion into lagoon bed
    add_box(col, "EastPenPlazaBase", (48.0, -23.0, 0.35), (16.6, 15.6, 4.50), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "EastPenPlaza", (48.0, -23.0, 2.70), (16.0, 15.0, 0.30), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Summit Grand Sanctuary Courtyard (z = 13.4)
    add_box(col, "SummitPlaza", (2.0, 37.0, 13.30), (34.0, 16.0, 0.32), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Fortified Grounded Stone Bastion + Waterfall Crest Viewing Terrace (anchored deep into cliff, zero overhang!)
    add_box(col, "WaterfallOverlookBastion", (28.5, 26.5, 8.95), (15.2, 14.2, 6.60), (0.0, 0.0, 0.0), mats["stone_plinth"])
    add_box(col, "WaterfallOverlookDeck", (28.5, 26.5, 12.28), (14.4, 13.4, 0.34), (0.0, 0.0, 0.0), mats["stone_path"], walkable_list=walk_objs)
    # Twin stone lanterns framing the Waterfall Viewing Balcony front corners
    build_toro_lantern(col, col_objs, "WaterfallBalconyLan_W", 22.8, 20.8, 12.45, mats, scale=0.88)
    build_toro_lantern(col, col_objs, "WaterfallBalconyLan_E", 34.2, 20.8, 12.45, mats, scale=0.88)

    # Decorative cliff-edge stone parapet railings flanking main plazas (leaving stair openings wide clear)
    for rx_s, rx_e, ry, rz, bname in [
        (-15.0, -5.2, -9.2, 6.22, "MidSouthCurb_L"),
        (5.2, 15.0, -9.2, 6.22, "MidSouthCurb_R"),
        (-16.0, -5.2, 29.8, 13.42, "SummitSouthCurb_L"),
        (5.2, 18.8, 29.0, 13.42, "SummitSouthCurb_R"),
    ]:
        cx = (rx_s + rx_e) * 0.5
        clen = abs(rx_e - rx_s)
        add_box(col, bname, (cx, ry, rz + 0.35), (clen, 0.55, 0.72), (0.0, 0.0, 0.0), mats["stone_plinth"], collider_list=col_objs)

    # Grand Stairways stitching every elevation tier cleanly
    build_stairway(col, walk_objs, col_objs, "GrandLowerToMidStair", (0.0, -22.5, 1.57), (0.0, -9.0, 6.25), 7.8, 16, mats)
    build_stairway(col, walk_objs, col_objs, "GrandMidToSummitStair", (0.0, 15.5, 6.22), (0.0, 30.0, 13.42), 7.8, 22, mats)
    build_stairway(col, walk_objs, col_objs, "WestRidgeStair", (-14.0, 2.0, 6.22), (-34.5, 2.0, 8.42), 5.6, 12, mats)
    build_stairway(col, walk_objs, col_objs, "UpperWestStair", (-18.2, 13.8, 6.25), (-21.2, 23.8, 9.45), 5.0, 12, mats, lantern_mode="ends")
    build_stairway(col, walk_objs, col_objs, "LowerToBridgeStair", (11.4, -23.0, 1.57), (18.4, -23.0, 2.85), 5.4, 7, mats, lantern_mode="ends")
    build_stairway(col, walk_objs, col_objs, "SummitToCliffShrineStair", (18.6, 31.2, 13.46), (22.2, 31.2, 12.45), 4.6, 4, mats, lantern_mode="none")

    # Arched Red Drum Bridge crossing Waterfall Lagoon (20.5, -23) -> (40.5, -23)
    build_arched_bridge(col, walk_objs, col_objs, "WaterfallDrumBridge", (20.2, -23.0, 2.82), (40.8, -23.0, 2.82), 5.2, mats)

    # Harbor Market Stalls (traditional Japanese yatai booths facing inward onto the central plaza)
    for idx, (sx, sy, rot, aw_key) in enumerate([
        (-8.6, -39.5, math.pi * 0.5, "awning_red"),
        (-8.6, -33.2, math.pi * 0.5, "awning_teal"),
        (8.6, -39.5, -math.pi * 0.5, "awning_teal"),
        (8.6, -33.2, -math.pi * 0.5, "awning_red"),
    ]):
        sz = max(terrain_height(sx, sy), 1.56)
        rm = Matrix.Translation((sx, sy, sz)) @ Matrix.Rotation(rot, 4, "Z")
        w_s, d_s = 3.4, 1.9
        post_front_h = 2.48
        post_back_h = 2.74

        # Base counter body + overhanging cedar tabletop + dark timber plinth kick
        add_box(col, f"StallKick_{idx}", rm @ Vector((0.0, 0.0, 0.08)), (w_s + 0.08, d_s + 0.08, 0.16), (0.0, 0.0, rot), mats["timber"])
        add_box(col, f"StallCounter_{idx}", rm @ Vector((0.0, 0.0, 0.52)), (w_s, d_s, 0.88), (0.0, 0.0, rot), mats["wood_warm"], collider_list=col_objs)
        add_box(col, f"StallTop_{idx}", rm @ Vector((0.0, -0.08, 1.00)), (w_s + 0.24, d_s + 0.34, 0.12), (0.0, 0.0, rot), mats["timber"])

        # 4 grounded dark timber corner posts supporting the canopy
        for px_s in (-1.0, 1.0):
            for py_s, ph in ((-1.0, post_front_h), (1.0, post_back_h)):
                add_box(
                    col,
                    f"StallPost_{idx}_{px_s:.0f}_{py_s:.0f}",
                    rm @ Vector((px_s * (w_s * 0.5 - 0.12), py_s * (d_s * 0.5 - 0.12), ph * 0.5)),
                    (0.16, 0.16, ph),
                    (0.0, 0.0, rot),
                    mats["timber"],
                )

        # Horizontal top tie beams & side rafters tying the 4 posts together
        add_box(col, f"StallFrontBeam_{idx}", rm @ Vector((0.0, -(d_s * 0.5 - 0.12), post_front_h - 0.06)), (w_s + 0.28, 0.14, 0.14), (0.0, 0.0, rot), mats["timber"])
        add_box(col, f"StallBackBeam_{idx}", rm @ Vector((0.0, d_s * 0.5 - 0.12, post_back_h - 0.06)), (w_s + 0.28, 0.14, 0.14), (0.0, 0.0, rot), mats["timber"])
        roof_pitch = math.atan2(post_back_h - post_front_h, d_s - 0.24)
        roof_rot = (Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(roof_pitch, 4, "X")).to_euler("XYZ")
        roof_mid_z = (post_front_h + post_back_h) * 0.5 + 0.06
        for px_s in (-1.0, 1.0):
            add_box(col, f"StallRafter_{idx}_{px_s:.0f}", rm @ Vector((px_s * (w_s * 0.5 - 0.12), 0.0, roof_mid_z - 0.06)), (0.14, d_s + 0.72, 0.12), roof_rot, mats["timber"])

        # Sloped pitched cloth canopy resting cleanly on the timber frame
        add_box(col, f"StallAwning_{idx}", rm @ Vector((0.0, -0.05, roof_mid_z + 0.04)), (w_s + 0.56, d_s + 0.92, 0.16), roof_rot, mats[aw_key])

        # Hanging noren cloth valance panels along the front beam
        for ni in range(3):
            nx = (ni - 1) * 1.05
            add_box(col, f"StallNoren_{idx}_{ni}", rm @ Vector((nx, -(d_s * 0.5 - 0.04), post_front_h - 0.34)), (0.94, 0.05, 0.44), (0.0, 0.0, rot), mats[aw_key])

        # Twin paper lanterns hung on short timber brackets from the front corner posts
        for px_s in (-1.0, 1.0):
            lx = px_s * (w_s * 0.5 + 0.10)
            ly = -(d_s * 0.5 + 0.16)
            add_box(col, f"StallLanArm_{idx}_{px_s:.0f}", rm @ Vector((lx, ly + 0.12, post_front_h - 0.20)), (0.08, 0.36, 0.08), (0.0, 0.0, rot), mats["timber"])
            add_box(col, f"StallLanCord_{idx}_{px_s:.0f}", rm @ Vector((lx, ly, post_front_h - 0.34)), (0.04, 0.04, 0.24), (0.0, 0.0, rot), mats["timber"])
            add_box(col, f"StallLantern_{idx}_{px_s:.0f}", rm @ Vector((lx, ly, post_front_h - 0.58)), (0.28, 0.28, 0.36), (0.0, 0.0, rot), mats["lantern_glow"])

        # Small displayed market wares on the tabletop (wooden crate + ceramic tea jars)
        add_box(col, f"StallCrate_{idx}", rm @ Vector((-0.95, 0.15, 1.24)), (0.72, 0.56, 0.36), (0.0, 0.0, rot + 0.12), mats["wood_warm"])
        add_cylinder(col, f"StallJarA_{idx}", rm @ Vector((0.65, 0.05, 1.24)), 0.16, 0.12, 0.36, segments=10, mat=mats["plaster"])
        add_cylinder(col, f"StallJarB_{idx}", rm @ Vector((1.02, -0.10, 1.20)), 0.13, 0.10, 0.28, segments=10, mat=mats["lacquer_red"])


def build_guardrail_polyline(col, col_objs, name, points, mats, style="wood", z_override=None, post_spacing=2.8):
    """Build grounded Japanese timber or crimson shrine guardrails with solid anti-fall colliders along cliff rims."""
    if len(points) < 2:
        return

    post_mat = mats["lacquer_red"] if style == "crimson" else mats["timber"]
    rail_mat = mats["lacquer_red"] if style == "crimson" else mats["wood_warm"]
    sub_rail_mat = mats["timber"]

    # Subdivide long spans so posts & rails hug terrain elevation cleanly with zero floating
    dense = []
    for i in range(len(points) - 1):
        a = points[i]
        b = points[i + 1]
        ax, ay = a[0], a[1]
        bx, by = b[0], b[1]
        az = a[2] if len(a) >= 3 else (z_override if z_override is not None else terrain_height(ax, ay))
        bz = b[2] if len(b) >= 3 else (z_override if z_override is not None else terrain_height(bx, by))
        seg_d = math.hypot(bx - ax, by - ay)
        n_sub = max(1, int(round(seg_d / post_spacing)))
        for s in range(n_sub):
            t = s / n_sub
            px = ax + (bx - ax) * t
            py = ay + (by - ay) * t
            if len(a) >= 3 and len(b) >= 3:
                pz = az + (bz - az) * t
            elif z_override is not None:
                pz = z_override
            else:
                pz = terrain_height(px, py)
            dense.append(Vector((px, py, pz)))
    last = points[-1]
    lz = last[2] if len(last) >= 3 else (z_override if z_override is not None else terrain_height(last[0], last[1]))
    dense.append(Vector((last[0], last[1], lz)))

    post_h = 1.08
    post_bury = 0.72  # extend well below terrain so cliff-edge posts never float

    # Place grounded vertical posts + gold giboshi finials on endpoints/corners
    for idx, p in enumerate(dense):
        is_end = idx == 0 or idx == len(dense) - 1
        post_w = 0.22 if is_end else 0.16
        total_ph = post_h + post_bury
        add_box(
            col,
            f"{name}_Post_{idx}",
            (p.x, p.y, p.z + post_h - total_ph * 0.5),
            (post_w, post_w, total_ph),
            (0.0, 0.0, 0.0),
            post_mat,
        )
        if is_end:
            add_box(col, f"{name}_Cap_{idx}", (p.x, p.y, p.z + post_h + 0.09), (0.20, 0.20, 0.18), (0.0, 0.0, 0.0), mats["gold"])

    # Place sloped top handrail, mid cross-rail, and tall invisible obstacle collider between posts
    for idx in range(len(dense) - 1):
        p0 = dense[idx]
        p1 = dense[idx + 1]
        delta = p1 - p0
        horiz = math.hypot(delta.x, delta.y)
        if horiz < 0.08:
            continue
        seg_len = delta.length
        yaw = math.atan2(delta.y, delta.x)
        pitch = -math.atan2(delta.z, horiz)
        rot_e = (Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "Y")).to_euler("XYZ")
        mid = (p0 + p1) * 0.5

        # Top handrail + lower stability rail
        add_box(col, f"{name}_TopRail_{idx}", (mid.x, mid.y, mid.z + 0.96), (seg_len + 0.16, 0.14, 0.11), rot_e, rail_mat)
        add_box(col, f"{name}_MidRail_{idx}", (mid.x, mid.y, mid.z + 0.50), (seg_len + 0.10, 0.10, 0.09), rot_e, sub_rail_mat)

        # Tall anti-fall collider (blocks both walking and jumping over the cliff rail)
        add_box(
            col,
            f"Col_{name}_{idx}",
            (mid.x, mid.y, mid.z + 0.95),
            (seg_len + 0.20, 0.42, 2.3),
            (0.0, 0.0, yaw),
            None,
            collider_list=col_objs,
        )


def build_cliff_guardrails(col, col_objs, mats):
    """Install Japanese cliff & terrace guardrails around all steep drop-offs, bridge approaches, and garden rims."""
    # 1. Waterfall Gorge West Rim (north & south of LowerToBridgeStair / WaterfallDrumBridge, staying strictly on lower grass!)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_WaterfallGorgeWest_N",
        [(20.4, -20.0), (20.2, -16.2), (19.2, -12.6)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_WaterfallGorgeWest_S",
        [(20.4, -25.8), (19.6, -29.8)],
        mats,
        style="wood",
    )

    # 2. East Cliff Peninsula perimeter (flush on EastPenPlaza stone bastion coping, sealing directly to bridge rails)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_EastPeninsula",
        [
            (40.6, -20.55, 2.85),
            (40.3, -15.8, 2.85),
            (48.0, -15.8, 2.85),
            (55.7, -15.8, 2.85),
            (55.7, -23.0, 2.85),
            (55.7, -30.2, 2.85),
            (48.0, -30.2, 2.85),
            (40.3, -30.2, 2.85),
            (40.6, -25.45, 2.85),
        ],
        mats,
        style="crimson",
    )

    # 3. Summit Rear Promenade cliff edge (between GardenEntryStair_W & GardenEntryStair_E)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_SummitRearPromenade",
        [(-13.4, 55.2, 13.46), (13.4, 55.2, 13.46)],
        mats,
        style="crimson",
    )

    # 4. Summit East Bypass Rim (flush along SummitEastBypass x=19.4) + Crimson Balustrade around Waterfall Overlook Terrace
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_SummitEastCliff",
        [
            (19.4, 54.0, 13.46),
            (19.4, 44.0, 13.46),
            (19.4, 33.6, 13.46),
        ],
        mats,
        style="crimson",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_WaterfallOverlookBalcony",
        [
            (22.4, 33.0, 12.45),
            (35.4, 33.0, 12.45),
            (35.4, 20.0, 12.45),
            (21.6, 20.0, 12.45),
            (21.6, 28.8, 12.45),
        ],
        mats,
        style="crimson",
    )

    # 5. Summit West Bypass Rim (flush level crimson balustrade along SummitWestBypass x=-19.1 into SummitSouthCurb_L)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_SummitWestCliff",
        [
            (-19.1, 54.2, 13.46),
            (-19.1, 44.0, 13.46),
            (-19.1, 34.7, 13.46),
            (-15.6, 34.7, 13.46),
            (-15.6, 29.8, 13.46),
        ],
        mats,
        style="crimson",
    )

    # 6. Northern Imperial Garden South Retaining Rim (between twin stair landings) + Outer West/North/East Cliffs
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenSouthCenter",
        [(-13.4, 67.3, 8.47), (13.4, 67.3, 8.47)],
        mats,
        style="crimson",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenRim_SW",
        [(-19.6, 68.5), (-28.0, 68.0), (-33.6, 70.5), (-34.0, 77.0)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenRim_NW_N_NE",
        [
            (-33.6, 84.0, 8.45),
            (-33.6, 91.8, 8.45),
            (-27.2, 94.2, 9.42),
            (-27.2, 104.0, 9.42),
            (-26.8, 113.8, 9.42),
            (-18.0, 114.8, 9.42),
            (0.0, 115.0, 9.42),
            (18.0, 114.8, 9.42),
            (26.5, 113.2, 9.42),
            (29.6, 109.6, 9.45),
        ],
        mats,
        style="wood",
    )
    # Crimson Balustrade framing the grounded East Zen Court Bastion (leaving East stair & Pavilion Bridge open!)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_EastZenCourt",
        [
            (20.0, 109.4, 9.45),
            (29.6, 109.4, 9.45),
            (29.6, 94.2, 9.45),
            (27.4, 94.2, 9.45),
        ],
        mats,
        style="crimson",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_EastZenCourt_SW",
        [(21.6, 94.2, 9.45), (19.2, 94.2, 9.45), (19.2, 104.2, 9.45)],
        mats,
        style="crimson",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenRim_NE_Lower",
        [(30.2, 93.2, 8.45), (33.4, 90.8, 8.45), (33.4, 84.0, 8.45)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenRim_SE",
        [(33.8, 77.0), (33.4, 70.5), (28.0, 68.0), (19.6, 68.5)],
        mats,
        style="wood",
    )
    # Reflecting Canal safety rails north of GardenMidCrosswalk (south of GardenPavilionBridge_E)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenReflectCanal_W",
        [(11.3, 91.0, 9.42), (11.3, 103.8, 9.42)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_GardenReflectCanal_E",
        [(17.7, 90.6, 8.45), (17.7, 94.0, 8.45)],
        mats,
        style="wood",
    )

    # 7. West Lookout Bluff ocean-cliff perimeter (leaving WestRidgeStair entry y in [-1, 5] open)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_WestBluffCliff",
        [
            (-34.5, 5.0, 8.45),
            (-35.6, 9.8, 8.45),
            (-43.5, 10.6, 8.45),
            (-49.8, 8.8, 8.45),
            (-50.4, 2.0, 8.45),
            (-49.6, -5.4, 8.45),
            (-43.0, -6.6, 8.45),
            (-35.6, -5.4, 8.45),
            (-34.5, -1.0, 8.45),
        ],
        mats,
        style="crimson",
    )

    # 8. Upper-West Shrine Terrace perimeter (flush with UpperWestPlaza edges, leaving UpperWestStair arrival x in [-24.0, -18.4] open)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_UpperWestTerrace",
        [
            (-24.0, 23.6, 9.45),
            (-29.8, 23.8, 9.45),
            (-29.9, 30.0, 9.45),
            (-29.8, 36.3, 9.45),
            (-23.0, 36.4, 9.45),
            (-16.1, 36.3, 9.45),
            (-16.1, 23.8, 9.45),
            (-18.4, 23.8, 9.45),
        ],
        mats,
        style="crimson",
    )

    # 9. Mid Village Terrace outer East & West drop-off edges (linking with MidSouthCurb_L/R, staying strictly on flat z=6.2)
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_MidVillageEast",
        [(15.2, -9.2, 6.22), (21.2, -9.0, 6.22), (21.4, 2.0, 6.22), (20.6, 13.2, 6.22)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_MidVillageWest_S",
        [(-15.2, -9.2, 6.22), (-21.6, -9.0, 6.22), (-21.6, -1.2, 6.22)],
        mats,
        style="wood",
    )
    build_guardrail_polyline(
        col,
        col_objs,
        "Rail_MidVillageWest_N",
        [(-21.5, 5.2, 6.25), (-21.5, 13.8, 6.25), (-20.8, 13.8, 6.25)],
        mats,
        style="wood",
    )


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

    # 1. Sculpt Organic Multi-Tiered Coastal Island Terrain + Waterfall Gorge + Outer Geology & Explorable Imperial Garden
    build_island_terrain(world_col, walk_objs, mats)
    build_waterfall_and_gorge(world_col, mats)
    build_outer_waterfalls(world_col, mats)
    build_outer_coastal_geology(world_col, mats)
    build_northern_imperial_garden(world_col, walk_objs, col_objs, sakura_prefabs, nature_bank, mats)

    # 2. Harbor Pier Sanctuary, Torii Gates, Sailboats, Paths, Stairways, Crimson Bridge & Cliff Guardrails
    build_harbor_pier_and_boats(world_col, walk_objs, col_objs, sakura_prefabs, mats)
    build_village_paths_and_stalls(world_col, walk_objs, col_objs, mats)
    build_cliff_guardrails(world_col, col_objs, mats)

    # 3. Coastal Village Buildings Across All Elevation Tiers (matching reference photo silhouette!)
    # Tier 1 Lower Village Houses & Inns (around South/East bays, solidly grounded on coastal shore)
    build_village_house(world_col, col_objs, "HarborInn_W", -16.5, -33.0, 0.35, mats, w=9.2, d=6.8, stories=2, teal_roof=False, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "HarborInn_E", 15.2, -35.2, -0.32, mats, w=8.2, d=6.2, stories=2, red_pillars=True, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "BayTeaHouse_SW", -28.0, -24.0, 0.60, mats, w=6.8, d=5.6, stories=1, teal_roof=True, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "BayCottage_SE", 14.6, -45.2, -0.52, mats, w=6.2, d=5.0, stories=1, teal_roof=False, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "DockStore_W", -13.0, -45.5, 0.55, mats, w=6.6, d=5.0, stories=1, teal_roof=True, walk_objs=walk_objs)

    # Tier 2 Middle Village Terrace Houses, Market Inns & Craft Quarter (clear wide avenues to all stairs!)
    build_village_house(world_col, col_objs, "MidManor_W1", -15.5, -5.0, 0.12, mats, w=9.0, d=6.8, stories=2, red_pillars=True, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "MidForge_W2", -10.4, 18.4, 0.15, mats, w=6.8, d=5.2, stories=1, teal_roof=True, walk_objs=walk_objs, z_override=6.22)
    build_village_house(world_col, col_objs, "MidManor_E1", 14.5, -4.0, -0.22, mats, w=9.4, d=7.0, stories=2, red_pillars=True, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "MidTeaShop_E2", 14.0, 10.5, -0.15, mats, w=7.4, d=5.8, stories=1, teal_roof=False, walk_objs=walk_objs)
    build_village_house(world_col, col_objs, "MidShrineHouse_E3", 11.8, 19.0, -0.22, mats, w=6.8, d=5.4, stories=1, red_pillars=True, walk_objs=walk_objs)

    # Iconic Cliff Pagoda Towers (West Headland Lookout, Upper-West Shrine, East Cliff Seaside Pagoda)
    build_pagoda_tower(world_col, col_objs, "WestCliffPagoda", -43.5, 2.0, 0.45, mats, tiers=2, base_w=6.4, z_override=8.4, red_style=True, walk_objs=walk_objs)
    build_pagoda_tower(world_col, col_objs, "UpperWestPagoda", -24.0, 30.5, -0.35, mats, tiers=2, base_w=6.0, z_override=9.4, red_style=True, walk_objs=walk_objs)
    build_pagoda_tower(world_col, col_objs, "EastCliffPagoda", 48.5, -23.0, -0.55, mats, tiers=2, base_w=6.6, z_override=2.8, red_style=True, walk_objs=walk_objs)

    # Cliffside Overlook Shrine Pavilion perched on the grounded Waterfall Crest Bastion facing South over the spring & cascade
    build_village_house(world_col, col_objs, "WaterfallCrestShrine", 29.2, 28.4, 0.0, mats, w=6.2, d=5.2, stories=1, red_pillars=True, walk_objs=walk_objs, z_override=12.45)

    # Crown Jewel: Grand 3-Tier Summit Sanctuary / Tenshu (0, 42.5, z=13.4)
    build_summit_grand_keep(world_col, col_objs, walk_objs, 0.0, 42.5, 13.4, mats)

    # 4. Rich Japanese Flora & Coastal Cliffscape (Existing Volumetric Sakura + Nature_Library_1087)
    rng = random.Random(2026)

    # Framing Volumetric Anime Sakura Trees across all tiers
    sakura_placements = [
        # Harbor & Sandy Bays
        (-21.5, -45.5, 0.56), (22.5, -46.5, 0.54), (-33.5, -34.0, 0.60), (-26.0, -14.0, 0.56),
        # Lower/Mid Plazas & Stairways
        (-8.2, -16.5, 0.52), (8.2, -16.0, 0.54), (-22.0, -14.0, 0.56), (16.8, -17.8, 0.52),
        # Bridge & East Cliff Pagoda Cove
        (41.5, -14.5, 0.58), (54.5, -29.5, 0.56), (43.5, -32.5, 0.52), (16.2, -29.2, 0.48),
        # West Headland & Upper-West Shrine Bluff
        (-36.5, 11.5, 0.56), (-49.0, -6.5, 0.54), (-31.5, 26.0, 0.58), (-17.2, 32.2, 0.52),
        # Waterfall Gorge & Summit Overlook
        (21.0, 12.0, 0.54), (38.8, 22.5, 0.58), (24.2, 36.8, 0.58), (-17.4, 41.5, 0.60),
        # Framing behind & beside Summit Grand Keep (extra majestic ancient sakura!)
        (-13.5, 50.5, 0.68), (13.5, 50.5, 0.68), (0.0, 57.5, 0.74), (24.5, 42.0, 0.60),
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
        (23.8, 35.2, 2.2, "shrub_juniper"), (-14.8, 22.8, 2.2, "shrub_boxwood"),
        (25.2, 16.5, 2.3, "shrub_azalea"), (35.8, 16.5, 2.3, "shrub_boxwood"),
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
        # Waterfall Gorge rocky walls & natural mountain spring headwaters boulders framing the recessed stream cleanly!
        (25.6, 17.8, 3.8, "rock_slate"), (30.5, 18.8, 4.4, "rock_granite"), (35.4, 17.8, 3.9, "rock_slate"),
        (25.4, 13.8, 3.6, "rock_river"), (35.6, 13.8, 3.8, "rock_river"),
        (25.0, 9.6, 5.6, "rock_slate"), (36.0, 9.6, 5.8, "rock_slate"),
        (23.4, 5.5, 7.0, "rock_slate"), (36.8, 5.5, 7.8, "rock_slate"),
        (22.2, 0.5, 5.8, "rock_slate"), (22.5, -8.5, 5.5, "rock_granite"),
        (37.6, 0.5, 6.6, "rock_slate"), (37.8, -8.5, 5.8, "rock_granite"),
        (26.5, -5.5, 4.6, "rock_river"), (34.5, -6.0, 4.8, "rock_river"), (31.0, -13.0, 4.0, "rock_river"),
        # Faceted terrace cliff escarpment rocks giving chiseled alpine coastal silhouette
        (-28.0, -9.5, 6.5, "rock_slate"), (-14.0, -13.0, 6.0, "rock_slate"), (13.0, -13.0, 6.0, "rock_slate"),
        (-11.2, 27.2, 5.2, "rock_slate"), (13.0, 26.5, 6.8, "rock_slate"), (43.0, 12.0, 7.5, "rock_slate"),
        # East Cliff Peninsula outer shoreline rocks (kept clear of EastCliffPagoda!)
        (58.5, -19.0, 6.8, "rock_slate"), (57.5, -34.0, 6.4, "rock_granite"), (44.0, -39.0, 6.2, "rock_slate"),
        # Southern sea-stacks & sandy bay boulders
        (-38.0, -45.0, 6.5, "rock_slate"), (-24.0, -56.0, 5.8, "rock_granite"), (24.0, -54.0, 5.8, "rock_slate"),
        (35.0, -48.0, 6.2, "rock_slate"), (-18.0, -68.0, 5.5, "rock_slate"), (18.0, -68.0, 5.5, "rock_slate"),
        # Northern mountain cliff shoulders outside the Garden Entrance Stairs
        (-28.0, 48.0, 8.2, "rock_slate"), (28.0, 46.0, 8.5, "rock_slate"), (0.0, 127.0, 7.6, "rock_slate"),
        (-32.0, 62.0, 7.8, "rock_granite"), (31.0, 61.0, 7.8, "rock_granite"),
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
                "position": to_three(0.0, -34.0, 1.58),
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
            {
                "id": "imperial_garden",
                "title": "Northern Imperial Sakura Garden",
                "zone": "Northern Gardens",
                "subtitle": "Moon Bridges, Canals & Red Pavilion",
                "description": "Descend the stone stairways behind the Summit Keep into a serene imperial sakura garden with arched stone moon bridges, sunken koi streams, a crimson cliff Torii, and an open-air Sanctuary Pavilion.",
                "position": to_three(0.0, 106.5, 10.68),
                "bubbleHeight": 13.5,
                "radius": 11.0,
                "cameraOffset": [22, 15, 24],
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
