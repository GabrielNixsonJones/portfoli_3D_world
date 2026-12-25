"""
Procedural Japanese Sakura (Cherry Blossom) Tree Generator
using Runions et al. (2007) Space Colonization + Da Vinci Pipe Model + Layered 5-Petal Blossoms.

Exports 3 distinct sakura archetypes (`SakuraTrunk_0..2` + `SakuraCanopy_0..2`)
into `jabami_anime_sakura_blossom.glb` for instancing across Coastal Samurai Island.
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT_DIR, "jabami_anime_sakura_blossom.glb")
PREVIEW_PNG = r"C:\Users\Gabriel\.gemini\antigravity\brain\7fc0cc78-e336-4453-b2de-98d29c7001b4\scratch\sakura_sc_preview.png"


def ensure_bark_material():
    mat = bpy.data.materials.get("jabami_tronc_mat")
    if not mat:
        mat = bpy.data.materials.new("jabami_tronc_mat")
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.90
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    mat.blend_method = "OPAQUE"
    mat.use_backface_culling = False
    return mat


def ensure_blossom_material():
    mat = bpy.data.materials.get("AnimeSakuraBlossomMat")
    if not mat:
        mat = bpy.data.materials.new("AnimeSakuraBlossomMat")
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.84
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.10
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    mat.blend_method = "OPAQUE"
    mat.use_backface_culling = False
    return mat


class BranchNode:
    __slots__ = ("idx", "pos", "parent", "children", "dir", "radius", "depth", "is_trunk")

    def __init__(self, idx, pos, parent, direction, depth=0, is_trunk=False):
        self.idx = idx
        self.pos = pos.copy()
        self.parent = parent
        self.children = []
        self.dir = direction.normalized()
        self.radius = 0.05
        self.depth = depth
        self.is_trunk = is_trunk


def sample_crown_attractors(lobes, count, rng):
    """Sample attraction points inside multiple overlapping Japanese umbrella-cloud sub-crowns."""
    attractors = []
    weights = [lobe[3] for lobe in lobes]
    total_w = sum(weights)
    for _ in range(count):
        pick = rng.uniform(0.0, total_w)
        acc = 0.0
        chosen = lobes[0]
        for lobe in lobes:
            acc += lobe[3]
            if pick <= acc:
                chosen = lobe
                break
        center, radii, flat_bottom, _ = chosen
        # Uniform-ish distribution biased slightly toward outer/upper shell for airy umbrella boughs
        while True:
            rx = rng.uniform(-1.0, 1.0)
            ry = rng.uniform(-1.0, 1.0)
            rz = rng.uniform(-1.0, 1.0)
            d2 = rx * rx + ry * ry + rz * rz
            if 0.14 <= d2 <= 1.0:
                break
        if flat_bottom and rz < 0.0:
            rz *= 0.42  # Classic horizontal Japanese cherry underside
        pt = Vector((
            center.x + rx * radii.x,
            center.y + ry * radii.y,
            center.z + rz * radii.z,
        ))
        attractors.append(pt)
    return attractors


def run_space_colonization(cfg, seed):
    """Grow an organic Japanese sakura skeleton via Runions Space Colonization + Pipe Model."""
    rng = random.Random(seed)
    nodes = []

    # 1. Build gnarled curving trunk spine from Z=-0.35 (sub-ground anchor) to split height
    trunk_steps = cfg["trunk_steps"]
    step_len = cfg["step_len"]
    lean = cfg["lean_vec"]
    cur_pos = Vector((0.0, 0.0, -0.35))
    root_node = BranchNode(0, cur_pos, None, Vector((0.0, 0.0, 1.0)), depth=0, is_trunk=True)
    nodes.append(root_node)

    parent = root_node
    for s in range(1, trunk_steps + 1):
        t = s / float(trunk_steps)
        # Organic S-curve gnarl + coastal wind lean
        wiggle = Vector((
            math.sin(t * math.pi * 1.4 + seed) * 0.16,
            math.cos(t * math.pi * 1.2 + seed * 0.7) * 0.14,
            0.0,
        ))
        grow_dir = (Vector((0.0, 0.0, 1.0)) + lean * (0.45 + 0.65 * t) + wiggle).normalized()
        cur_pos = cur_pos + grow_dir * (step_len * 0.92)
        n = BranchNode(len(nodes), cur_pos, parent, grow_dir, depth=s, is_trunk=True)
        parent.children.append(n)
        nodes.append(n)
        parent = n

    # Seed 3-5 initial spreading primary boughs right from the trunk fork so the crown opens wide & gracefully
    fork_origin = parent
    for b_dir in cfg["starter_boughs"]:
        d = b_dir.normalized()
        p1 = fork_origin.pos + d * step_len
        n1 = BranchNode(len(nodes), p1, fork_origin, d, depth=fork_origin.depth + 1)
        fork_origin.children.append(n1)
        nodes.append(n1)
        d2 = (d + Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), 0.10))).normalized()
        p2 = p1 + d2 * step_len
        n2 = BranchNode(len(nodes), p2, n1, d2, depth=n1.depth + 1)
        n1.children.append(n2)
        nodes.append(n2)

    # 2. Sample attraction cloud in multi-lobe umbrella canopy
    attractors = sample_crown_attractors(cfg["lobes"], cfg["attractor_count"], rng)
    d_influence = cfg["d_influence"]
    d_kill = cfg["d_kill"]
    d_inf2 = d_influence * d_influence
    d_kill2 = d_kill * d_kill
    max_nodes = cfg["max_nodes"]

    # 3. Space Colonization iteration loop
    for _iter in range(cfg["max_iters"]):
        if not attractors or len(nodes) >= max_nodes:
            break

        # Accumulate normalized attraction vectors per nearest eligible branch node
        influences = {}
        remaining = []
        for att in attractors:
            best_node = None
            best_d2 = d_inf2
            killed = False
            for nd in nodes:
                if nd.is_trunk and nd.depth < trunk_steps - 1:
                    continue  # Keep lower trunk clean and noble
                diff = att - nd.pos
                d2 = diff.length_squared
                if d2 < d_kill2:
                    killed = True
                    break
                if d2 < best_d2:
                    best_d2 = d2
                    best_node = nd
            if killed:
                continue
            remaining.append(att)
            if best_node is not None:
                vec = (att - best_node.pos).normalized()
                if best_node.idx in influences:
                    influences[best_node.idx][0] += vec
                    influences[best_node.idx][1] += 1
                else:
                    influences[best_node.idx] = [vec, 1]

        attractors = remaining
        if not influences:
            break

        added_any = False
        for n_idx, (sum_dir, _cnt) in influences.items():
            if len(nodes) >= max_nodes:
                break
            nd = nodes[n_idx]
            avg = sum_dir.normalized()
            # Blend with parent momentum + subtle gentle spread & organic jitter
            jitter = Vector((rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), rng.uniform(-0.08, 0.12)))
            grow = (avg * 0.72 + nd.dir * 0.28 + jitter).normalized()
            seg = step_len * (0.86 if nd.depth > trunk_steps + 5 else 1.0)
            new_pos = nd.pos + grow * seg

            # Prevent exact duplicate overlapping child
            too_close = False
            for ch in nd.children:
                if (ch.pos - new_pos).length_squared < (seg * 0.35) ** 2:
                    too_close = True
                    break
            if too_close:
                continue

            child = BranchNode(len(nodes), new_pos, nd, grow, depth=nd.depth + 1)
            nd.children.append(child)
            nodes.append(child)
            added_any = True

        if not added_any:
            break

    # 4. Da Vinci Pipe Model bottom-up tapering (r^exp = sum r_child^exp)
    pipe_exp = 2.38
    tip_r = cfg["tip_radius"]
    for nd in reversed(nodes):
        if not nd.children:
            nd.radius = tip_r
        else:
            acc = sum((ch.radius ** pipe_exp) for ch in nd.children)
            nd.radius = (acc ** (1.0 / pipe_exp)) * 1.035

    # Normalize root radius to match desired sculptural trunk thickness
    if nodes[0].radius > 1e-4:
        r_scale = cfg["root_radius"] / nodes[0].radius
        for nd in nodes:
            nd.radius = max(0.032, min(cfg["root_radius"] * 1.15, nd.radius * r_scale))

    return nodes


def build_trunk_mesh(idx, nodes, bark_mat, seed):
    """Skin the Space Colonization tree skeleton into a smooth, flared dark cherry-bark mesh."""
    rng = random.Random(seed + 77)
    bm = bmesh.new()
    color_layer = bm.loops.layers.color.new("Col")

    max_z = max((n.pos.z for n in nodes), default=10.0)
    c_root = Vector((0.15, 0.10, 0.09))
    c_bark = Vector((0.24, 0.17, 0.15))
    c_twig = Vector((0.32, 0.23, 0.21))

    # Build orthonormal frame per node via parallel transport from parent
    node_frames = {}
    node_rings = {}

    def ring_sides(radius):
        if radius > 0.26:
            return 8
        if radius > 0.11:
            return 6
        return 5

    for nd in nodes:
        if nd.parent is None:
            tangent = nd.dir
            up = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.8 else Vector((0.0, 1.0, 0.0))
            u_vec = tangent.cross(up).normalized()
            v_vec = tangent.cross(u_vec).normalized()
        else:
            p_u, _p_v, p_t = node_frames[nd.parent.idx]
            tangent = (nd.pos - nd.parent.pos).normalized()
            if nd.children:
                # Average incoming and main outgoing tangent for smooth elbow joints
                main_ch = max(nd.children, key=lambda c: c.radius)
                out_t = (main_ch.pos - nd.pos).normalized()
                if tangent.dot(out_t) > -0.5:
                    tangent = (tangent + out_t).normalized()
            q = p_t.rotation_difference(tangent)
            u_vec = (q @ p_u).normalized()
            v_vec = tangent.cross(u_vec).normalized()
        node_frames[nd.idx] = (u_vec, v_vec, tangent)

    def make_ring(pos, u_vec, v_vec, radius, sides, is_root_flare=False):
        verts = []
        for k in range(sides):
            ang = (k / float(sides)) * math.pi * 2.0
            r = radius
            if is_root_flare:
                # 5 sculptural buttress root flutes gripping the earth
                flute = 1.0 + 0.34 * max(0.0, math.cos(ang * 5.0 + seed))
                r *= flute
            else:
                r *= 1.0 + 0.07 * math.sin(ang * 3.0 + pos.z * 2.4)
            pt = pos + (u_vec * math.cos(ang) + v_vec * math.sin(ang)) * r
            verts.append(bm.verts.new(pt))
        return verts

    # Create rings for root + every branch segment (supporting seamless splits at forks!)
    for nd in nodes:
        if nd.parent is None:
            u_vec, v_vec, _ = node_frames[nd.idx]
            node_rings[nd.idx] = make_ring(nd.pos, u_vec, v_vec, nd.radius * 1.38, 8, is_root_flare=True)
            continue

        p = nd.parent
        p_u, p_v, _ = node_frames[p.idx]
        c_u, c_v, _ = node_frames[nd.idx]
        sides = ring_sides(nd.radius)

        # If this is the thickest continuation child and side count matches, weld directly to parent ring!
        main_child = max(p.children, key=lambda c: c.radius)
        if nd == main_child and p.idx in node_rings and len(node_rings[p.idx]) == sides:
            start_ring = node_rings[p.idx]
        else:
            # Start slightly recessed inside parent joint for zero-gap organic fork
            seg_dir = (nd.pos - p.pos).normalized()
            start_pos = p.pos - seg_dir * min(p.radius * 0.45, 0.14)
            start_r = min(p.radius * 0.92, nd.radius * 1.18)
            start_ring = make_ring(start_pos, p_u, p_v, start_r, sides, is_root_flare=False)

        flare_here = nd.is_trunk and nd.depth == 1
        end_r = nd.radius * (1.12 if flare_here else 1.0)
        end_ring = make_ring(nd.pos, c_u, c_v, end_r, sides, is_root_flare=flare_here)
        node_rings[nd.idx] = end_ring

        for k in range(sides):
            kn = (k + 1) % sides
            try:
                bm.faces.new((start_ring[k], start_ring[kn], end_ring[kn], end_ring[k]))
            except ValueError:
                pass

        # Tapered pointed twig cap on terminal tips
        if not nd.children:
            tip_pos = nd.pos + nd.dir * (nd.radius * 2.8)
            tip_v = bm.verts.new(tip_pos)
            for k in range(sides):
                kn = (k + 1) % sides
                try:
                    bm.faces.new((end_ring[k], end_ring[kn], tip_v))
                except ValueError:
                    pass

    bm.normal_update()
    for f in bm.faces:
        f.smooth = True
        for loop in f.loops:
            co = loop.vert.co
            h_t = max(0.0, min(1.0, co.z / max(1.0, max_z)))
            # Subtle horizontal cherry-bark lenticel variation
            band = 0.03 * math.sin(co.z * 11.0 + rng.uniform(-0.15, 0.15))
            if h_t < 0.35:
                col = c_root.lerp(c_bark, h_t / 0.35)
            else:
                col = c_bark.lerp(c_twig, (h_t - 0.35) / 0.65)
            loop[color_layer] = (
                max(0.0, min(1.0, col.x + band)),
                max(0.0, min(1.0, col.y + band * 0.8)),
                max(0.0, min(1.0, col.z + band * 0.8)),
                1.0,
            )

    mesh = bpy.data.meshes.new(f"SakuraTrunkMesh_{idx}")
    bm.to_mesh(mesh)
    bm.free()
    if mesh.color_attributes:
        mesh.color_attributes.active_color_index = 0
        mesh.color_attributes.render_color_index = 0
    mesh.materials.append(bark_mat)
    obj = bpy.data.objects.new(f"SakuraTrunk_{idx}", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_cupped_sakura_flower(bm, color_layer, center, normal_dir, radius, col_center, col_petal, rng):
    """Add a crisp, gracefully cupped 5-petal 3D sakura blossom (5 diamond petals = 10 tris, zero marshmallow blobs!)."""
    n = normal_dir.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.88 else Vector((1.0, 0.0, 0.0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()
    base_ang = rng.uniform(0.0, math.pi * 2.0)

    vc = bm.verts.new(center - n * (radius * 0.14))
    c_rgba = (col_center.x, col_center.y, col_center.z, 1.0)
    p_rgba = (col_petal.x, col_petal.y, col_petal.z, 1.0)
    mid = col_center.lerp(col_petal, 0.65)
    m_rgba = (mid.x, mid.y, mid.z, 1.0)

    for k in range(5):
        a = base_ang + (k / 5.0) * math.pi * 2.0
        a_l = a - 0.50
        a_r = a + 0.50
        r_tip = radius * rng.uniform(0.92, 1.12)
        r_mid = radius * 0.66
        cup = radius * rng.uniform(0.14, 0.28)

        vl = bm.verts.new(center + (u * math.cos(a_l) + v * math.sin(a_l)) * r_mid + n * (cup * 0.55))
        vt = bm.verts.new(center + (u * math.cos(a) + v * math.sin(a)) * r_tip + n * cup)
        vr = bm.verts.new(center + (u * math.cos(a_r) + v * math.sin(a_r)) * r_mid + n * (cup * 0.55))

        for tri in ((vc, vl, vt), (vc, vt, vr)):
            try:
                f = bm.faces.new(tri)
                f.smooth = True
                for loop in f.loops:
                    if loop.vert == vc:
                        loop[color_layer] = c_rgba
                    elif loop.vert == vt:
                        loop[color_layer] = p_rgba
                    else:
                        loop[color_layer] = m_rgba
            except ValueError:
                pass


def build_blossom_canopy_mesh(idx, nodes, blossom_mat, seed):
    """
    Build a 100% pure 3D blossom canopy (ZERO icospheres / ZERO marshmallow blobs!)
    from dense overlapping bouquets of cupped 5-petal sakura flowers blooming along
    every Space Colonization outer branch & terminal twig.
    """
    rng = random.Random(seed + 404)
    bm = bmesh.new()
    color_layer = bm.loops.layers.color.new("Col")

    # Select outer twigs & branch tips (leaving gnarled dark trunk and primary forks proudly exposed!)
    blossom_nodes = []
    for nd in nodes:
        if nd.is_trunk:
            continue
        if len(nd.children) == 0 or (nd.radius < 0.115 and nd.pos.z > 3.0):
            blossom_nodes.append(nd)

    min_z = min((c.pos.z for c in blossom_nodes), default=3.2)
    max_z = max((c.pos.z for c in blossom_nodes), default=11.0)
    z_span = max(1.0, max_z - min_z)

    # Rich linear-RGB Japanese Yoshino sakura palette (renders vivid rose -> blush pink -> pearl highlight in sRGB/Three.js!)
    c_deep_rose = Vector((0.68, 0.11, 0.28))   # Deep warm shadowed cherry rose (inner AO)
    c_mid_pink  = Vector((0.94, 0.30, 0.50))   # Classic vibrant sakura pink
    c_soft_pink = Vector((0.99, 0.54, 0.70))   # Sunlit soft cherry blossom
    c_pearl     = Vector((1.00, 0.80, 0.89))   # Luminous pearl-blush outer petal tips

    # Compute canopy centroid for radial ambient occlusion (inner blossoms deeper rose, outer sunlit blush)
    cx = sum(n.pos.x for n in blossom_nodes) / max(1, len(blossom_nodes))
    cy = sum(n.pos.y for n in blossom_nodes) / max(1, len(blossom_nodes))
    cz = (min_z + max_z) * 0.5
    canopy_center = Vector((cx, cy, cz))
    max_rad = max(((n.pos - canopy_center).length for n in blossom_nodes), default=4.5)

    for nd in blossom_nodes:
        is_tip = len(nd.children) == 0
        # Terminal twigs get richer multi-layered bouquets; mid-twigs get lighter bridging sprays
        n_flowers = rng.randint(8, 12) if is_tip else rng.randint(4, 6)
        spread_xy = rng.uniform(0.95, 1.38) if is_tip else rng.uniform(0.68, 1.05)
        spread_z = spread_xy * 0.62  # Flattened airy Japanese sakura cloud layer

        anchor = nd.pos + nd.dir * (0.28 if is_tip else 0.10) + Vector((0.0, 0.0, 0.12))

        for k in range(n_flowers):
            # Distribute blossoms in a soft ellipsoidal bouquet around the twig
            ang = (k / float(n_flowers)) * math.pi * 2.0 + rng.uniform(-0.45, 0.45)
            r_frac = math.sqrt(rng.uniform(0.08, 1.0))
            elev = rng.uniform(-0.55, 0.85)
            ox = math.cos(ang) * math.cos(elev) * spread_xy * r_frac
            oy = math.sin(ang) * math.cos(elev) * spread_xy * r_frac
            oz = math.sin(elev) * spread_z * r_frac

            f_pos = anchor + Vector((ox, oy, oz))

            # Orient blossoms outward from the twig bouquet with organic variation so canopy reads lush from ALL angles
            out_vec = (f_pos - anchor)
            if out_vec.length < 0.05:
                out_vec = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0.7))
            f_dir = (out_vec.normalized() * 0.72 + Vector((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), rng.uniform(0.1, 0.65)))).normalized()

            # Larger fuller blossoms in bouquet core for solid lushness, smaller delicate petals at outer airy fringes
            f_r = rng.uniform(0.46, 0.74) * (1.12 - 0.34 * r_frac)

            # Height + radial lighting gradient (built-in soft painted AO)
            nz = max(0.0, min(1.0, (f_pos.z - min_z) / z_span))
            nr = max(0.0, min(1.0, (f_pos - canopy_center).length / max(1.0, max_rad)))
            up_bias = max(0.0, min(1.0, (oz / max(0.15, spread_z)) * 0.5 + 0.5))
            lit = max(0.0, min(1.0, 0.42 * nz + 0.32 * nr + 0.26 * up_bias + rng.uniform(-0.08, 0.08)))

            if lit < 0.45:
                col_p = c_deep_rose.lerp(c_mid_pink, lit / 0.45)
                col_c = c_deep_rose.lerp(c_mid_pink, lit * 0.45)
            elif lit < 0.78:
                u = (lit - 0.45) / 0.33
                col_p = c_mid_pink.lerp(c_soft_pink, u)
                col_c = c_deep_rose.lerp(c_mid_pink, 0.4 + 0.4 * u)
            else:
                u = (lit - 0.78) / 0.22
                col_p = c_soft_pink.lerp(c_pearl, u)
                col_c = c_mid_pink.lerp(c_soft_pink, 0.5 + 0.4 * u)

            add_cupped_sakura_flower(bm, color_layer, f_pos, f_dir, f_r, col_c, col_p, rng)

    bm.normal_update()
    mesh = bpy.data.meshes.new(f"SakuraCanopyMesh_{idx}")
    bm.to_mesh(mesh)
    bm.free()
    if mesh.color_attributes:
        mesh.color_attributes.active_color_index = 0
        mesh.color_attributes.render_color_index = 0
    mesh.materials.append(blossom_mat)
    obj = bpy.data.objects.new(f"SakuraCanopy_{idx}", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


TREE_CONFIGS = [
    # Variant 0: Wind-Swept Coastal Sakura (graceful leaning gnarled trunk + sweeping asymmetric crown)
    {
        "trunk_steps": 6,
        "step_len": 0.62,
        "lean_vec": Vector((-0.34, 0.14, 0.0)),
        "starter_boughs": [
            Vector((-0.82, 0.20, 0.54)),
            Vector((-0.32, -0.78, 0.54)),
            Vector((0.68, 0.46, 0.56)),
            Vector((0.28, 0.72, 0.64)),
        ],
        "lobes": [
            (Vector((-3.8, 0.8, 6.2)), Vector((4.2, 3.6, 2.3)), True, 1.3),
            (Vector((0.4, 2.2, 7.6)),  Vector((3.6, 3.4, 2.4)), True, 1.0),
            (Vector((-1.2, -2.5, 6.4)), Vector((3.4, 3.0, 2.1)), True, 0.9),
            (Vector((2.2, 0.2, 5.8)),  Vector((2.6, 2.5, 1.9)), True, 0.65),
        ],
        "attractor_count": 320,
        "d_influence": 4.8,
        "d_kill": 0.92,
        "max_nodes": 225,
        "max_iters": 42,
        "root_radius": 0.56,
        "tip_radius": 0.042,
    },
    # Variant 1: Classic Courtyard Umbrella Sakura (balanced broad parasol crown with visible forked limbs)
    {
        "trunk_steps": 5,
        "step_len": 0.58,
        "lean_vec": Vector((-0.08, -0.06, 0.0)),
        "starter_boughs": [
            Vector((0.76, 0.35, 0.54)),
            Vector((-0.74, 0.42, 0.52)),
            Vector((0.12, -0.82, 0.56)),
            Vector((-0.38, -0.64, 0.66)),
        ],
        "lobes": [
            (Vector((0.0, 0.2, 7.0)),   Vector((4.6, 4.4, 2.2)), True, 1.35),
            (Vector((-2.6, 1.8, 6.0)),  Vector((2.8, 2.7, 1.8)), True, 0.85),
            (Vector((2.5, -1.6, 5.8)),  Vector((2.7, 2.7, 1.8)), True, 0.85),
            (Vector((0.2, 0.0, 8.2)),   Vector((2.8, 2.8, 1.4)), False, 0.55),
        ],
        "attractor_count": 290,
        "d_influence": 4.4,
        "d_kill": 0.88,
        "max_nodes": 205,
        "max_iters": 40,
        "root_radius": 0.50,
        "tip_radius": 0.040,
    },
    # Variant 2: Grand Imperial Multi-Tier Sakura (tall stately sanctuary tree with layered high & mid boughs)
    {
        "trunk_steps": 7,
        "step_len": 0.64,
        "lean_vec": Vector((0.10, 0.05, 0.0)),
        "starter_boughs": [
            Vector((0.78, -0.24, 0.58)),
            Vector((-0.76, -0.28, 0.58)),
            Vector((0.18, 0.78, 0.60)),
            Vector((-0.26, 0.64, 0.72)),
            Vector((0.06, -0.08, 0.99)),
        ],
        "lobes": [
            (Vector((0.0, 0.0, 9.4)),   Vector((4.8, 4.6, 2.4)), True, 1.25),
            (Vector((3.2, -1.2, 6.8)),  Vector((3.1, 2.8, 1.9)), True, 0.85),
            (Vector((-3.2, 1.4, 7.0)),  Vector((3.1, 2.9, 1.9)), True, 0.85),
            (Vector((0.2, -2.6, 7.4)),  Vector((3.0, 2.7, 1.9)), True, 0.75),
        ],
        "attractor_count": 350,
        "d_influence": 5.0,
        "d_kill": 0.94,
        "max_nodes": 245,
        "max_iters": 45,
        "root_radius": 0.60,
        "tip_radius": 0.044,
    },
]


def render_preview(export_objs):
    """Render all 3 Space Colonization + Blossoms sakura trees side by side in full color for visual QA."""
    os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)
    offsets = [-13.0, 0.0, 13.0]
    for i in range(3):
        t_obj = export_objs[i * 2]
        c_obj = export_objs[i * 2 + 1]
        t_obj.location.x = offsets[i]
        c_obj.location.x = offsets[i]

    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 620
    sc.world = bpy.data.worlds.new("PrevWorld")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.09, 0.16, 0.29, 1.0)
        bg.inputs[1].default_value = 0.75

    sun_data = bpy.data.lights.new("PrevSun", type="SUN")
    sun_data.energy = 3.2
    sun = bpy.data.objects.new("PrevSun", sun_data)
    sun.rotation_euler = (math.radians(52), math.radians(18), math.radians(-35))
    sc.collection.objects.link(sun)

    cam_data = bpy.data.cameras.new("PrevCam")
    cam = bpy.data.objects.new("PrevCam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = Vector((0.0, -40.0, 8.2))
    cam.rotation_euler = (Vector((0.0, 0.0, 5.6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = PREVIEW_PNG
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)
    for o in export_objs:
        o.location = (0.0, 0.0, 0.0)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bark_mat = ensure_bark_material()
    blossom_mat = ensure_blossom_material()

    export_objs = []
    for idx, cfg in enumerate(TREE_CONFIGS):
        seed = 307 + idx * 53
        nodes = run_space_colonization(cfg, seed)
        t_obj = build_trunk_mesh(idx, nodes, bark_mat, seed)
        c_obj = build_blossom_canopy_mesh(idx, nodes, blossom_mat, seed)
        export_objs.extend([t_obj, c_obj])
        print(
            f"[OK] Sakura_{idx}: nodes={len(nodes)}, "
            f"trunk_polys={len(t_obj.data.polygons)}, canopy_polys={len(c_obj.data.polygons)}"
        )

    render_preview(export_objs)

    bpy.ops.object.select_all(action="DESELECT")
    for o in export_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = export_objs[0]

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"[DONE] Exported Space Colonization Sakura prefabs to {OUT_GLB} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
