import bpy
import json

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="public/models/model.glb")
for obj in bpy.context.scene.objects:
    if obj.type == 'MESH':
        print("MESH", obj.name, len(obj.data.vertices), len(obj.data.polygons), "bounds", [list(obj.matrix_world @ __import__('mathutils').Vector(c)) for c in obj.bound_box][::6])
for mat in bpy.data.materials:
    if mat.use_nodes:
        print("MAT", mat.name, [(n.type, n.name) for n in mat.node_tree.nodes])
        print("LINKS", [(l.from_node.name, l.from_socket.name, l.to_node.name, l.to_socket.name) for l in mat.node_tree.links])
print("IMAGES", [(i.name, list(i.size), bool(i.packed_file)) for i in bpy.data.images])
