import bpy
import random
import os
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.open_mainfile(filepath="scripts/blender/replacement_prepared.blend")
reduced = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
bpy.ops.import_scene.gltf(filepath="public/models/model.glb")
source = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
bpy.context.view_layer.update()
source.location.z += -min((source.matrix_world @ Vector(c)).z for c in source.bound_box)
bpy.context.view_layer.update()
verts = [source.matrix_world @ v.co for v in source.data.vertices]
tree = BVHTree.FromPolygons(verts, [p.vertices[:] for p in source.data.polygons])
random.seed(7)
distances = []
for v in random.sample(list(reduced.data.vertices), min(10000, len(reduced.data.vertices))):
    hit = tree.find_nearest(reduced.matrix_world @ v.co)
    if hit[3] is not None:
        distances.append(hit[3])
distances.sort()
print("SURFACE_DISTANCE_METERS", "median", distances[len(distances)//2],
      "p99", distances[int(len(distances)*.99)], "max", distances[-1])
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.studiolight_rotate_z = 0.5
scene.display.shading.color_type = 'MATERIAL'
scene.display.shading.show_cavity = True
scene.render.resolution_x = 600
scene.render.resolution_y = 700
scene.render.resolution_percentage = 100
bpy.ops.object.camera_add(location=(2.8, -5.5, 2.0))
cam = bpy.context.object
cam.rotation_euler = (Vector((0, 0, .95)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.35
scene.camera = cam
for label, a, b in [('source', source, reduced), ('reduced', reduced, source)]:
    a.hide_render = False
    b.hide_render = True
    scene.render.filepath = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'check_' + label + '.png')
    bpy.ops.render.render(write_still=True)
