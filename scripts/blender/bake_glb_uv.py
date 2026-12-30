import bpy
import sys
import numpy as np

source, destination = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
for obj in bpy.context.scene.objects:
    if obj.type != 'MESH':
        continue
    mappings = [n for m in obj.data.materials if m and m.use_nodes
                for n in m.node_tree.nodes if n.type == 'MAPPING']
    if not mappings:
        continue
    transforms = [(tuple(n.inputs['Location'].default_value),
                   tuple(n.inputs['Rotation'].default_value),
                   tuple(n.inputs['Scale'].default_value)) for n in mappings]
    if any(t != transforms[0] for t in transforms):
        raise RuntimeError("Different texture transforms require separate UV sets")
    loc, rot, scale = transforms[0]
    if any(abs(v) > 1e-7 for v in rot):
        raise RuntimeError("Unexpected UV rotation")
    uv = obj.data.uv_layers.active
    coords = np.empty(len(uv.data) * 2, dtype=np.float32)
    uv.data.foreach_get('uv', coords)
    coords = coords.reshape(-1, 2)
    coords *= np.array(scale[:2], dtype=np.float32)
    coords += np.array(loc[:2], dtype=np.float32)
    uv.data.foreach_set('uv', coords.ravel())
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        tree = mat.node_tree
        uvnode = tree.nodes.new('ShaderNodeTexCoord')
        for node in [n for n in tree.nodes if n.type == 'TEX_IMAGE']:
            tree.links.new(uvnode.outputs['UV'], node.inputs['Vector'])

bpy.ops.export_scene.gltf(filepath=destination, export_format='GLB',
    export_image_format='WEBP', export_image_quality=95,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=20, export_draco_texcoord_quantization=16,
    export_draco_normal_quantization=16)
