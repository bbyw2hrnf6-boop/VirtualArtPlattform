"""Render a transparent, layered woodland strip for the far ridge only.

Run with forest-fold-house.blend open. No changes to the source scene.
"""
from pathlib import Path
import math
import random

import bpy

source = bpy.context.scene
assert bpy.path.basename(bpy.data.filepath) == "forest-fold-house.blend"
out = Path(bpy.data.filepath).parents[3] / "artifacts/forest-v9"
out.mkdir(exist_ok=True, parents=True)
rng = random.Random(1603)
trees = [o for o in source.objects if o.type == "MESH" and
         any(m and m.name.startswith("tree_small_02_leaves") for m in o.data.materials)]
assert trees
scene = bpy.data.scenes.new("Far forest strip")
scene.world = source.world
copies = []
lens = bpy.data.cameras.new("Far forest camera")
try:
    def link(obj):
        scene.collection.objects.link(obj)
        copies.append(obj)
        return obj

    camera = link(bpy.data.objects.new(lens.name, lens))
    camera.location = (0, -22, 7.5)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    lens.type = 'ORTHO'
    lens.ortho_scale = 48
    scene.camera = camera
    link(bpy.data.objects['Southwest afternoon sun'].copy())
    # Three rows at varying depths, plus lower mixed coppice on the forest edge.
    for y, count, lo, hi in [(13, 26, 10, 15.4), (7, 18, 8, 14), (3, 14, 6, 12), (0, 35, 2.8, 6), (-3, 62, 1.4, 3.2)]:
        for i in range(count):
            tree = rng.choice(trees)
            height = rng.uniform(lo, hi)
            obj = link(tree.copy())
            obj.scale = tree.scale * (height / tree.dimensions.z)
            obj.rotation_euler.z = rng.random() * math.tau
            obj.location = (-26 + 52 * (i + rng.random()) / count, y + rng.uniform(-1, 1), -.3)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.use_auto_tile = True
    scene.cycles.tile_size = 512
    scene.cycles.transparent_max_bounces = 24
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 3072
    scene.render.resolution_y = 1024
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 0.6
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = str(out / 'ridge.png')
    bpy.ops.render.render(scene=scene.name, write_still=True)
finally:
    bpy.data.scenes.remove(scene)
    for obj in copies:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.cameras.remove(lens)
