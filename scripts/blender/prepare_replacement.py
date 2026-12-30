"""Prepare a separate, reduced character for Mixamo. The source GLB is untouched."""
import bpy
import math
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="public/models/model.glb")
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if len(meshes) != 1:
    raise RuntimeError("Expected one character mesh")
obj = meshes[0]
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
# Bake the imported object transform, retaining the original surface and UVs.
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
world = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
bottom = min(v.z for v in world)
obj.location.z -= bottom
bpy.context.view_layer.update()
before = len(obj.data.polygons)
# Weld coincident vertices before reducing. UVs remain stored per face corner.
weld = obj.modifiers.new("Weld coincident vertices", 'WELD')
weld.merge_threshold = 0.000001
bpy.ops.object.modifier_apply(modifier=weld.name)
dec = obj.modifiers.new("Surface reduction", 'DECIMATE')
dec.ratio = 0.08
bpy.ops.object.modifier_apply(modifier=dec.name)
print("POLYGONS", before, len(obj.data.polygons))
obj.name = "Character"

# FBX does not carry glTF texture transforms. Bake the common mapping into UVs.
mat = obj.data.materials[0]
mappings = [n for n in mat.node_tree.nodes if n.type == 'MAPPING']
if mappings:
    values = [(tuple(n.inputs['Location'].default_value),
               tuple(n.inputs['Rotation'].default_value),
               tuple(n.inputs['Scale'].default_value)) for n in mappings]
    if any(v != values[0] for v in values):
        raise RuntimeError("Texture mappings differ; cannot bake a single UV transform")
    loc, rot, scale = values[0]
    if any(abs(x) > 1e-8 for x in rot):
        raise RuntimeError("Unexpected texture rotation")
    for uv in obj.data.uv_layers.active.data:
        uv.uv = (uv.uv.x * scale[0] + loc[0], uv.uv.y * scale[1] + loc[1])
    for node in [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE']:
        socket = node.inputs['Vector']
        for link in list(socket.links):
            mat.node_tree.links.remove(link)
        uvnode = mat.node_tree.nodes.new('ShaderNodeTexCoord')
        mat.node_tree.links.new(uvnode.outputs['UV'], socket)

bpy.ops.wm.save_as_mainfile(filepath="scripts/blender/replacement_prepared.blend")
bpy.ops.export_scene.fbx(filepath="scripts/blender/replacement_upload.fbx",
    use_selection=True, object_types={'MESH'}, add_leaf_bones=False,
    path_mode='COPY', embed_textures=True, bake_anim=False)
