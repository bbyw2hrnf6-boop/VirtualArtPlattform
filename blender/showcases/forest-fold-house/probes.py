"""Render courtyard radiance from forest-fold-house.blend with Blender 5.2.

The source scene stays intact. Only the two linear EXRs go into artifacts.
"""
from pathlib import Path
import bpy
from mathutils import Vector

source = bpy.context.scene
assert bpy.path.basename(bpy.data.filepath) == "forest-fold-house.blend"
out = Path(bpy.data.filepath).parents[3] / "artifacts/forest-v9"
out.mkdir(exist_ok=True, parents=True)
log = out / "probe-render.log"
log.write_text(str(source.get("quality_revision")) + "\n")
assert source["quality_revision"] == "continuous-shell-metric-surfaces-courtyard-v5"
scene = source.copy()
world = source.world.copy()
scene.world = world
lens = bpy.data.cameras.new("Courtyard panorama")
probe = bpy.data.objects.new(lens.name, lens)
lights = [(obj.data, obj.data.energy) for obj in source.objects if obj.type == "LIGHT"]
try:
    scene.collection.objects.link(probe)
    scene.camera = probe
    probe.location = (0, -4, 3)
    probe.rotation_euler = Vector((1, 0, 0)).to_track_quat("-Z", "Y").to_euler()
    lens.type = "PANO"
    lens.panorama_type = "EQUIRECTANGULAR"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 96
    scene.cycles.use_auto_tile = True
    scene.cycles.tile_size = 256
    scene.render.use_simplify = True
    scene.render.simplify_subdivision_render = 6
    scene.cycles.texture_limit_render = "1024"
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 512
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "32"
    for state in ("day", "night"):
        if state == "night":
            # Use exactly the evening world and practicals from render.py.
            for light, energy in lights:
                light.energy = 0 if light.type == "SUN" else 2.5 * energy
            bg = world.node_tree.nodes["Background"]
            world.node_tree.links.remove(bg.inputs["Color"].links[0])
            bg.inputs["Color"].default_value = (.08, .16, .35, 1)
            bg.inputs["Strength"].default_value = .22
        scene.render.filepath = str(out / f"forest-{state}.exr")
        log.write_text(log.read_text() + state + " started\n")
        bpy.ops.render.render(scene=scene.name, write_still=True)
        log.write_text(log.read_text() + state + " finished\n")
except Exception as error:
    log.write_text(log.read_text() + repr(error))
    raise
finally:
    for light, energy in lights:
        light.energy = energy
    bpy.data.scenes.remove(scene)
    bpy.data.objects.remove(probe, do_unlink=True)
    bpy.data.cameras.remove(lens)
    bpy.data.worlds.remove(world)
