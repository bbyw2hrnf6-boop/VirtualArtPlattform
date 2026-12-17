"""Run in Blender's text editor with sculpture-pavilion.blend open.

Render linear HDR environments to the project's ignored artifacts. Preserve
the original camera, render settings, object visibility and selected scene.
"""

import bpy
from mathutils import Vector

# Blender metres, X east / Y north / Z up. Centre the atrium on its bronze,
# the glass gallery on the suspended glass hub and the hall on the spindle.
POSITIONS = {"A": (-3, 4, 1.375), "B": (17, 0, 3), "C": (8, 15, 1.41)}
original = bpy.context.scene
assert bpy.path.basename(bpy.data.filepath) == "sculpture-pavilion.blend"
assert original["lieuva_showcase"] == "sculpture-pavilion"
art = [obj for obj in original.objects if obj.get("artwork_id")]
assert {obj["artwork_id"] for obj in art} == {"S01", "S02", "S03", "S04", "S05"}
assert all(obj in art for obj in original.objects
           if obj.get("pavilion_group") == "sculpture" and obj.type in {"MESH", "CURVE"})

scene = original.copy()
camera_data = bpy.data.cameras.new("Reflection probe")
camera = bpy.data.objects.new("Reflection probe", camera_data)
try:
    # The copied scene has a separate master collection. Remove the artwork
    # only from that copy and keep the original scene and visibility intact.
    for obj in art:
        scene.collection.objects.unlink(obj)
    scene.collection.objects.link(camera)
    camera_data.type = "PANO"
    camera_data.panorama_type = "EQUIRECTANGULAR"
    # World +X looks east at u=.5, +Z is up and +Y (north) is at u=.25.
    camera.rotation_euler = Vector((1, 0, 0)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 192
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.image_settings.color_mode = "RGB"
    for room, position in POSITIONS.items():
        camera.location = position
        scene.render.filepath = f"//../../../artifacts/forest-v9/pavilion-{room}.exr"
        bpy.ops.render.render(scene=scene.name, write_still=True)
finally:
    bpy.data.scenes.remove(scene)
    bpy.data.objects.remove(camera, do_unlink=True)
    bpy.data.cameras.remove(camera_data)
