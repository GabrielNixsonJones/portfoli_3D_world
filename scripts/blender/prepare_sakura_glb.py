import math
import os
import random
import bpy
import bmesh
from mathutils import Vector

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GLB_PATH = os.path.join(ROOT_DIR, "jabami_anime_sakura_blossom.glb")
PREVIEW_PNG = r"C:\Users\Gabriel\.gemini\antigravity\brain\1f41e242-2ae3-41b0-8b2f-b53304d1ea0f\scratch\jabami_volumetric_preview.png"


def ensure_volumetric_blossom_material():
    mat = bpy.data.materials.get("AnimeSakuraBlossomMat")
    if not mat:
        mat = bpy.data.materials.new("AnimeSakuraBlossomMat")
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    for n in list(nt.nodes):
        if n != bsdf and n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.86
    bsdf.inputs["Specular IOR Level"].default_value = 0.12
    mat.blend_method = "OPAQUE"
    return mat


def strip_to_clean_trunk(mesh):
    """Strip any non-trunk/icosphere-320 faces and return a pure clean bmesh of just the original bark trunk."""
    tronc_idx = 0
    for i, m in enumerate(mesh.materials):
        if m and "tronc" in m.name.lower():
            tronc_idx = i
            break

    bm = bmesh.new()
    bm.from_mesh(mesh)

    # First remove any non-trunk material faces
    non_trunk = [f for f in bm.faces if f.material_index != tronc_idx]
    if non_trunk:
        bmesh.ops.delete(bm, geom=non_trunk, context="FACES")

    # Find connected face components; any closed 320-face (subdiv=2) or 80-face (subdiv=1) sphere is an earlier puff
    bm.faces.ensure_lookup_table()
    visited = set()
    to_remove = []
    for f in bm.faces:
        if f.index in visited:
            continue
        stack = [f]
        visited.add(f.index)
        comp = []
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in visited:
                        visited.add(nf.index)
                        stack.append(nf)
        if len(comp) in (80, 320):
            to_remove.extend(comp)

    if to_remove:
        bmesh.ops.delete(bm, geom=to_remove, context="FACES")

    # Clear vertex color layers from pure trunk mesh so glTF doesn't complain about mixed attributes
    while bm.loops.layers.color:
        bm.loops.layers.color.remove(bm.loops.layers.color[0])

    return bm


def find_branch_tip_clusters(bm, merge_dist=1.22):
    """Cluster upper/outer branch vertices directly from the pure trunk geometry."""
    pts = []
    for v in bm.verts:
        r_xy = math.hypot(v.co.x, v.co.y)
        if v.co.z > 4.6 or (v.co.z > 2.8 and r_xy > 1.7):
            pts.append(v.co.copy())

    clusters = []
    for p in pts:
        placed = False
        for c in clusters:
            mean = c[0] / c[1]
            if (p - mean).length <= merge_dist:
                c[0] += p
                c[1] += 1
                placed = True
                break
        if not placed:
            clusters.append([p.copy(), 1])

    result = []
    for sum_v, cnt in clusters:
        if cnt < 3:
            continue
        center = sum_v / cnt
        r = min(1.32, max(0.70, 0.58 + math.sqrt(cnt) * 0.12))
        result.append((center, r, cnt))
    return result


def build_canopy_mesh(idx, clusters, blossom_mat, seed):
    rng = random.Random(seed)
    bm = bmesh.new()
    color_layer = bm.loops.layers.color.new("Col")

    c_inner = Vector((0.88, 0.44, 0.62))
    c_mid = Vector((0.99, 0.70, 0.82))
    c_outer = Vector((1.00, 0.90, 0.95))

    min_z = min((c[0].z for c in clusters), default=2.8)
    max_z = max((c[0].z for c in clusters), default=10.5)
    z_span = max(1.0, max_z - min_z)

    for c_center, c_radius, cnt in clusters:
        n_puffs = 4 if cnt > 10 else 3
        for k in range(n_puffs):
            if k == 0:
                offset = Vector((0.0, 0.0, 0.24))
                puff_r = c_radius * 0.86
            else:
                ang = (k / (n_puffs - 1)) * math.pi * 2.0 + rng.uniform(-0.4, 0.4)
                dist = rng.uniform(0.45, 0.95) * c_radius
                offset = Vector((math.cos(ang) * dist, math.sin(ang) * dist, rng.uniform(-0.10, 0.42) * c_radius))
                puff_r = c_radius * rng.uniform(0.52, 0.76)

            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=puff_r)
            puff_center = c_center + offset
            sx = rng.uniform(0.95, 1.22)
            sy = rng.uniform(0.95, 1.22)
            sz = rng.uniform(0.58, 0.76)
            for v in res["verts"]:
                local = v.co.copy()
                bump = 1.0 + 0.22 * math.sin(local.x * 4.2 + seed + k) * math.cos(local.y * 3.8 - k) + 0.10 * math.sin(local.z * 5.1)
                v.co = puff_center + Vector((local.x * sx * bump, local.y * sy * bump, local.z * sz * bump))

    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        f.smooth = True
        for loop in f.loops:
            co = loop.vert.co
            nz = max(0.0, min(1.0, (co.z - min_z) / z_span))
            n_up = max(0.0, min(1.0, loop.vert.normal.z * 0.5 + 0.5))
            t = max(0.0, min(1.0, 0.60 * n_up + 0.40 * nz))
            if t < 0.5:
                col = c_inner.lerp(c_mid, t * 2.0)
            else:
                col = c_mid.lerp(c_outer, (t - 0.5) * 2.0)
            loop[color_layer] = (col.x, col.y, col.z, 1.0)

    c_mesh = bpy.data.meshes.new(f"SakuraCanopyMesh_{idx}")
    bm.to_mesh(c_mesh)
    bm.free()
    c_mesh.materials.append(blossom_mat)
    c_obj = bpy.data.objects.new(f"SakuraCanopy_{idx}", c_mesh)
    bpy.context.scene.collection.objects.link(c_obj)
    return c_obj


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)

    tronc_mat = None
    for mat in bpy.data.materials:
        if "tronc" in mat.name.lower():
            mat.blend_method = "OPAQUE"
            mat.use_backface_culling = False
            tronc_mat = mat

    blossom_mat = ensure_volumetric_blossom_material()
    raw_trees = sorted(
        [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith("SakuraTree_") or o.name.startswith("SakuraTrunk_"))],
        key=lambda o: o.name,
    )

    export_objs = []
    for idx, src in enumerate(raw_trees):
        bm_trunk = strip_to_clean_trunk(src.data)
        clusters = find_branch_tip_clusters(bm_trunk, merge_dist=1.22)

        t_mesh = bpy.data.meshes.new(f"SakuraTrunkMesh_{idx}")
        bm_trunk.to_mesh(t_mesh)
        bm_trunk.free()
        if tronc_mat:
            t_mesh.materials.append(tronc_mat)
        t_obj = bpy.data.objects.new(f"SakuraTrunk_{idx}", t_mesh)
        bpy.context.scene.collection.objects.link(t_obj)

        c_obj = build_canopy_mesh(idx, clusters, blossom_mat, seed=101 + idx * 17)
        export_objs.extend([t_obj, c_obj])
        print(
            f"Built variant {idx}: trunk_polys={len(t_mesh.polygons)}, canopy_clusters={len(clusters)}, canopy_polys={len(c_obj.data.polygons)}"
        )

    for o in list(bpy.data.objects):
        if o not in export_objs:
            bpy.data.objects.remove(o, do_unlink=True)

    for idx in range(len(raw_trees)):
        t_o = export_objs[idx * 2]
        c_o = export_objs[idx * 2 + 1]
        t_o.name = f"SakuraTrunk_{idx}"
        t_o.data.name = f"SakuraTrunkMesh_{idx}"
        c_o.name = f"SakuraCanopy_{idx}"
        c_o.data.name = f"SakuraCanopyMesh_{idx}"

    bpy.ops.object.select_all(action="DESELECT")
    for o in export_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = export_objs[0]

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[DONE] Exported clean volumetric sakura GLB -> {GLB_PATH} ({os.path.getsize(GLB_PATH) / 1024:.1f} KB)")

    for i in range(len(raw_trees)):
        export_objs[i * 2].location = (0.0, (i - 1) * 12.0, 0.0)
        export_objs[i * 2 + 1].location = (0.0, (i - 1) * 12.0, 0.0)

    sun = bpy.data.lights.new("Sun", type="SUN")
    sun.energy = 2.8
    so = bpy.data.objects.new("Sun", sun)
    so.location = (25.0, -14.0, 22.0)
    so.rotation_euler = (Vector((0.0, 0.0, 0.0)) - so.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(so)

    cam = bpy.data.cameras.new("Cam")
    co = bpy.data.objects.new("Cam", cam)
    co.location = (30.0, 0.0, 7.0)
    co.rotation_euler = (Vector((0.0, 0.0, 5.2)) - co.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(co)
    bpy.context.scene.camera = co

    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.45, 0.72, 0.88, 1.0)
        bg.inputs[1].default_value = 1.0
    bpy.context.scene.world = world

    sc = bpy.context.scene
    engines = [e.identifier for e in sc.render.bl_rna.properties["engine"].enum_items]
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 720
    sc.render.filepath = PREVIEW_PNG
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
