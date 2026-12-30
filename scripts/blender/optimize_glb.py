"""Compress a static GLB without changing its topology."""
import bpy
import sys

source, destination = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
bpy.ops.export_scene.gltf(
    filepath=destination,
    export_format='GLB',
    export_animations=True,
    export_image_format='WEBP',
    export_image_quality=95,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=20,
    export_draco_normal_quantization=16,
    export_draco_texcoord_quantization=16,
)
