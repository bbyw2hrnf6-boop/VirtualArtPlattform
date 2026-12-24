"""LIEUVA Room Lab. From a measured room.json to a new directory of assets.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    --python lab.py -- room.json my-room
python3 lab.py room.json my-room --preview

The isolated preview works in standard Python without Blender. No photos,
text prompts or asset URLs are read. Input distances are in metres, Y up.
"""
import argparse
import json
import math
import os
import re
import stat
import struct
import sys
import zlib
from pathlib import Path
from typing import NamedTuple


def fields(obj, keys):
    if not isinstance(obj, dict) or set(obj) != set(keys.split()):
        raise ValueError(f"Expected only these fields: {keys}")


def number(n, low, high):
    if type(n) not in (int, float) or not low <= n <= high:
        raise ValueError(f"Expected a number in [{low}, {high}]")
    return n


def color(s):
    if not isinstance(s, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", s):
        raise ValueError("Expected a six-digit sRGB color")


def unique_keys(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("Duplicate JSON field")
    return result


MAX_BYTES = 65536

# Base roughness in scene/roomFinishes.ts. Keep the plan's own sRGB tints.
FLOORS = {"oak": .48, "walnut": .46, "parquet": .47, "concrete": .42, "marble": .28, "terrazzo": .41}
WALLS = {"chalk": .89, "limestone": .86, "warm": .90, "travertine": .73, "charcoal": .80}


def footprint(room, obj, depth):
    """Clockwise floor coordinates from the front left, as in room-lab/model.mjs."""
    w, d = room["width"], room["depth"]
    a, b = obj["x"] - obj["width"]/2, obj["x"] + obj["width"]/2
    return ((a, 0, b, depth), (w-depth, a, w, b),
            (w-b, d-depth, w-a, d), (0, d-b, depth, d-a))[obj["wall"]]


def validate_details(room):
    if type(room["stucco"]) is not bool:
        raise ValueError("Expected a boolean for stucco")
    for key, choices in [("floorFinish", FLOORS), ("wallFinish", WALLS)]:
        if not isinstance(room[key], str) or room[key] not in choices:
            raise ValueError(f"Unknown {key}")
    items = room["furnishings"]
    if not isinstance(items, list) or len(items) > 12:
        raise ValueError("Expected at most 12 furnishings")
    occupied = []
    for obj in items:
        fields(obj, "kind wall x width height depth color")
        if obj["kind"] not in ("sofa", "cabinet", "table", "bed"):
            raise ValueError("Unsupported furniture")
        color(obj["color"])
        i = obj["wall"]
        if type(i) is not int or not 0 <= i < 4:
            raise ValueError("Invalid wall index")
        spans = (room["width"], room["depth"])
        length = spans[i % 2]
        half = number(obj["width"], .1, length + 2e-6) / 2
        number(obj["x"], half - 1e-6, length - half + 1e-6)
        height = number(obj["height"], .1, room["height"])
        depth = number(obj["depth"], .1, spans[1 - i % 2])
        box = footprint(room, obj, depth)
        left, top, right, bottom = box
        if any(left < c-1e-6 and right > a+1e-6 and top < d-1e-6 and bottom > b+1e-6
               for a, b, c, d in occupied):
            raise ValueError("Overlapping furniture")
        for other in room["openings"] + room["art"]:
            if other["y"] - other["height"]/2 >= height:
                continue
            a, b, c, d = footprint(room, other, .03)
            if left < c and right > a and top < d and bottom > b:
                raise ValueError("Furniture obstructs a door, window or artwork")
        occupied.append(box)


def read_room(path):
    """Only parse a bounded, stable snapshot of a regular file."""
    meta = path.lstat()
    if not stat.S_ISREG(meta.st_mode) or meta.st_size > MAX_BYTES or meta.st_nlink != 1:
        raise ValueError("Expected a regular room JSON file of at most 64 KiB without links")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags | getattr(os, "O_BINARY", 0)), "rb") as stream:
        if not os.path.samestat(meta, os.fstat(stream.fileno())):
            raise ValueError("Room file changed during open")
        raw = stream.read(MAX_BYTES + 1)
        if len(raw) != meta.st_size or meta.st_mtime_ns != os.fstat(stream.fileno()).st_mtime_ns:
            raise ValueError("Room file changed during read")
    r = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_keys)
    version = r.get("version") if isinstance(r, dict) else None
    if type(version) is not int or version not in (1, 2):
        raise ValueError("Unsupported room version")
    extra = " furnishings stucco floorFinish wallFinish" if version == 2 else ""
    fields(r, "version width depth height walls floor ceiling openings art" + extra)
    w = number(r["width"], 1.5, 30)
    d = number(r["depth"], 1.5, 30)
    h = number(r["height"], 2, 6)
    if not isinstance(r["walls"], list) or len(r["walls"]) != 4:
        raise ValueError("Expected four walls")
    for value in [*r["walls"], r["floor"], r["ceiling"]]:
        color(value)
    occupied = [[] for _ in range(4)]
    for key, limit in [("openings", 12), ("art", 16)]:
        if not isinstance(r[key], list) or len(r[key]) > limit:
            raise ValueError(f"Expected at most {limit} entries in {key}")
        for item in r[key]:
            fields(item, "wall x y width height " + ("kind" if key == "openings" else "color"))
            if key == "openings":
                if item["kind"] not in ("window", "door"):
                    raise ValueError("Expected a window or door")
            else:
                color(item["color"])
            i = item["wall"]
            if type(i) is not int or not 0 <= i < 4:
                raise ValueError("Invalid wall index")
            length = (w, d)[i % 2]
            a = number(item["width"], 0.02, length) / 2
            b = number(item["height"], 0.02, h) / 2
            x = number(item["x"], a - 1e-6, length - a + 1e-6)
            y = number(item["y"], b - 1e-6, h - b + 1e-6)
            if any(abs(x - xx) < a + aa - 1e-6 and abs(y - yy) < b + bb - 1e-6
                   for xx, yy, aa, bb in occupied[i]):
                raise ValueError(f"Overlapping placements on wall {i}")
            occupied[i].append((x, y, a, b))
    if version == 2:
        validate_details(r)
    return r


class Box(NamedTuple):
    name: str
    center: tuple
    size: tuple
    finish: str
    glow: float = 0
    roughness: float = .72


def furniture(obj, piece):
    """Local component sizes and centres as fractions of the validated envelope."""
    w, h, d = obj["width"], obj["height"], obj["depth"] - .03
    kind, paint = obj["kind"], obj["color"]

    def block(label, x, y, z, width, height, depth, tone=paint):
        piece(kind.title() + label, obj["x"] + x*w, y*h, .03 + z*d, width*w, height*h, depth*d, tone)

    foot = .92 if kind == "table" else min(.14, .135/h)
    leg = min(.075, .07/w, .14*d/w)
    for side in (-1, 1):
        for end in (-1, 1):
            block("Foot", side*.41, foot/2, .5 + end*.38, leg, foot, leg*w/d,
                  paint if kind == "table" else "#694730")
    if kind == "table":
        block("Apron", 0, .87, .5, .82, .1, .77, "#694730")
        block("Top", 0, .96, .5, 1, .08, 1)
    elif kind == "cabinet":
        block("Body", 0, (.96+foot)/2, .45, 1, .96-foot, .9, "#594633")
        block("Top", 0, .98, .5, 1, .04, 1)
        panels = min(8, max(1, round(w/.49)))
        for j in range(panels):
            x = (j+.5)/panels - .5
            block("Door", x, (.96+foot)/2, .93, .97/panels, .94-foot, .06)
            block("Handle", x, .82, .98, .28/panels, .018, .04, "#d9af72")
    elif kind == "bed":
        block("Headboard", 0, (1+foot)/2, .04, 1, 1-foot, .08)
        block("Base", 0, (.34+foot)/2, .54, .99, .34-foot, .92)
        block("Mattress", 0, .43, .535, .97, .18, .90, "#eadeca")
        block("Cover", 0, .58, .67, 1, .12, .66, "#f4eee3")
        block("Fold", 0, .67, .39, 1, .06, .10, "#e5d6c5")
        count = 2 if w > 1.2 else 1
        for j in range(count):
            block("Pillow", (j+.5)/count-.5, .60, .21, .85/count, .16, .22, "#fffaf0")
    else:
        arm = min(.125, .19/w)
        block("Base", 0, (.35+foot)/2, .5, 1, .35-foot, .96)
        block("Back", 0, .62, .09, 1, .54, .18)
        for side in (-1, 1):
            block("Arm", side*(1-arm)/2, .53, .59, arm, .36, .82)
        seats = min(5, max(1, round(w*(1-2*arm)/.72)))
        width = (1-2*arm)/seats
        for j in range(seats):
            x = (j+.5-seats/2)*width
            block("Seat", x, .45, .59, width*.984, .20, .82)
            block("Cushion", x, .775, .29, width*.984, .45, .22)


def geometry(room):
    """Build the same closed, axis-aligned solids for Cycles and the CPU proof."""
    w, d, h = room["width"], room["depth"], room["height"]
    boxes = [Box("Floor", (0, -.05, 0), (w, .1, d), room["floor"],
                 roughness=FLOORS.get(room.get("floorFinish"), .38)),
             Box("Ceiling", (0, h + .05, 0), (w, .1, d), room["ceiling"])]
    for i, paint in enumerate(room["walls"]):
        length = (w, d)[i % 2]

        def piece(label, u, v, inset, width, height, thickness, finish, glow=0):
            # Facing wall 0, left is negative X. Clockwise wall 1 faces east.
            centers = [(u - w/2, v, -d/2 + inset), (w/2 - inset, v, u - d/2),
                       (w/2 - u, v, d/2 - inset), (-w/2 + inset, v, d/2 - u)]
            size = (width, height, thickness) if i % 2 == 0 else (thickness, height, width)
            roughness = WALLS.get(room.get("wallFinish"), .72) if label == "Wall" else .72
            boxes.append(Box(f"{i}_{label}_{len(boxes):03}", centers[i], size, finish, glow, roughness))

        holes = [o for o in room["openings"] if o["wall"] == i]
        # Cut wall slabs around the exact aperture instead of painting on a decal.
        edges = {0, length}
        for o in holes:
            edges.update([o["x"] - o["width"]/2, o["x"] + o["width"]/2])
        edges = sorted(edges)
        for left, right in zip(edges, edges[1:]):
            if right - left < .00001:
                continue
            u = (left + right) / 2
            gaps = sorted((o["y"] - o["height"]/2, o["y"] + o["height"]/2)
                          for o in holes if abs(u - o["x"]) < o["width"]/2)
            bottom = 0
            for top, end in gaps + [(h, h)]:
                if top - bottom > .00001:
                    piece("Wall", u, (bottom+top)/2, -.06, right-left, top-bottom, .12, paint)
                    if bottom == 0 and top >= .09 and room["version"] == 2:
                        lo, hi = max(left, .012*(i % 2)), min(right, length-.012*(i % 2))
                        if hi - lo > .00001:
                            piece("Skirting", (lo+hi)/2, .042, .006, hi-lo, .084, .012, "#f4f0e9")
                bottom = end

        for o in holes + [a for a in room["art"] if a["wall"] == i]:
            x, y, a, b = [o[k] for k in ("x", "y", "width", "height")]
            label = o.get("kind", "art")
            rim = min(.035, .12 * a, .12 * b)
            dark = "#38352f"
            if label == "door":
                piece("Door", x, y, -.057, a, b, .036, dark)
                piece("Panel", x, y, -.023, a-2*rim, b-2*rim, .032, "#946c50")
                piece("Handle", x + .32*a, y, .018, min(.145, a*.2), rim, .05, "#c2a778")
            elif label == "window":
                piece("Window", x, y, -.108, a, b, .024, "#d5e5f3", 2.2)
                for side in (-1, 1):
                    piece("Jamb", x+side*(a-rim)/2, y, -.046, rim, b, .1, "#ede7dc")
                    piece("Rail", x, y+side*(b-rim)/2, -.046, a-2*rim, rim, .1, "#ede7dc")
                if a > 1:
                    piece("Mullion", x, y, -.046, rim, b-2*rim, .1, "#ede7dc")
                if room["version"] == 2 and y - b/2 > .12:
                    piece("Sill", x, y - (b-rim)/2, .015, a, rim, .022, "#f6f1e7")
            else:
                piece("Frame", x, y, .018, a, b, .036, dark)
                piece("Art", x, y, .039, a-2*rim, b-2*rim, .006, o["color"])
        for obj in room.get("furnishings", []):
            if obj["wall"] == i:
                furniture(obj, piece)
        if room.get("stucco"):
            # Successive bands meet at the corners without overlapping in plan.
            previous = 0
            for drop, inset in [(.016, .182), (.042, .134), (.070, .095), (.119, .054), (.157, .025)]:
                piece("Cornice", length/2, h-(drop+previous)/2, inset/2,
                      length - 2*inset*(i % 2), drop-previous, inset, "#fbf7f0")
                previous = drop
    if room.get("stucco"):
        scale = min(1.25, w/2, d/2, h/2.8)
        previous = 0
        for n, (side, drop) in enumerate([(.69, .01), (.57, .03), (.49, .045), (.26, .06), (.11, .084)]):
            boxes.append(Box(f"Stucco_Centre_{n}", (0, h-scale*(drop+previous)/2, 0),
                             (side*scale, (drop-previous)*scale, side*scale), "#fbf7f0"))
            previous = drop
    return boxes


def furnished_view(room, side):
    """Choose a level view across the room, using the same footprints as validation."""
    w, d, h = room["width"], room["depth"], room["height"]
    boxes = [(*footprint(room, obj, obj["depth"]), obj["height"]) for obj in room["furnishings"]]
    diagonal = math.hypot(w, d)

    def candidates(size, axis):
        # Also sample the gaps between furniture edges, even in a narrow aisle.
        edges = sorted({0, size, *(b[i] for b in boxes for i in (axis, axis+2))})
        points = {size*t for t in (.07, .19, .34, .5, .66, .81, .93)}
        points.update((a+b)/2 for a, b in zip(edges, edges[1:]) if b-a > .04)
        return sorted(points)

    def view(x, z, axial):
        dx, dz = w/2-x, (d/2-z)*1.4
        length = math.hypot(dx, dz)
        dx, dz = (dx/length, dz/length) if length and not axial else (0, -side)
        eye = min(1.38, .55*h, max(1.05, .34*diagonal))
        clearance = min(x, w-x, z, d-z)
        for l, t, r, b, top in boxes:
            gap = math.hypot(max(l-x, 0, x-r), max(t-z, 0, z-b))
            clearance = min(clearance, gap)
            if gap < .04:
                eye = max(eye, top+.12)  # Last resort when furniture covers the floor.

        def reach(offset):
            # Clip a horizontal ray to the shell and any tall furniture in its path.
            rx, rz = dx-dz*offset or 1e-12, dz+dx*offset or 1e-12
            distance = min(max(-x/rx, (w-x)/rx), max(-z/rz, (d-z)/rz))
            for l, t, r, b, top in boxes:
                if top < eye-.08:
                    continue
                x0, x1 = sorted(((l-x)/rx, (r-x)/rx))
                z0, z1 = sorted(((t-z)/rz, (b-z)/rz))
                near = max(x0, z0, 0)
                if near <= min(x1, z1):
                    distance = min(distance, near)
            return distance

        # Reward a clear central sight line, opposing views and subjects inside
        # the 18 mm lens's 90 degree field with some space around their edges.
        score = (reach(0) + .25*(reach(-.32) + reach(.32))) / diagonal
        score += side*(z/d-.5 + .42*(.5-x/w))
        for l, t, r, b, top in boxes:
            u, v = (l+r)/2-x, (t+b)/2-z
            depth = u*dx + v*dz
            if abs(u*dz-v*dx) < .84*depth and abs(eye-top/2) < .5*depth:
                score += .22
        rank = eye <= h-.18, clearance >= .1, clearance >= .04, score
        return rank, (x-w/2, min(eye, h-.18), z-d/2), (dx, 0, dz)

    # Keep a straight alternative for aisles where the diagonal runs into a cabinet.
    xs, zs = candidates(w, 0), candidates(d, 1)
    _, position, direction = max(view(x, z, axial) for x in xs for z in zs for axial in (True, False))
    return position, direction


def cameras(room):
    w, d, h = room["width"], room["depth"], room["height"]
    for name, side in [("front", 1), ("reverse", -1)]:
        if room.get("version") == 2:
            yield name, *furnished_view(room, side)
            continue
        position = (-.31*w*side, min(1.55, .7*h), .43*d*side)
        dx, dz = .35*w*side, -.85*d*side
        length = math.hypot(dx, dz)
        yield name, position, (dx/length, 0, dz/length)


CORNERS = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
           (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
FACES = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
         (2, 3, 7, 6), (3, 0, 4, 7)]


def linear(hex_color):
    return [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4
            for c in (v/255 for v in bytes.fromhex(hex_color[1:]))]


STUDIO_ASSETS = {
    "oak": "premium-v3/natural-oak", "walnut": "aura-american-walnut-v2",
    "marble": "aura-calacatta-marble-v4", "terrazzo": "aura-light-terrazzo-v3",
    "concrete": "premium-v3/honed-concrete", "chalk": "aura-chalk-plaster-v5",
    "warm": "aura-clay-limewash-v5", "charcoal": "aura-graphite-concrete-v5",
    "limestone": "aura-golden-sandstone-v4", "travertine": "aura-roman-travertine-v2",
}


def studio_map(bpy, kind, cache):
    """Only bundled Studio materials. A plan cannot supply paths or URLs."""
    if kind not in STUDIO_ASSETS:
        return None
    if kind not in cache:
        root = Path(__file__).resolve().parent
        assets = root / "materials"
        if root.name == "room-lab" and root.parent.name == "blender":
            assets = root.parent.parent / "public/assets/materials"
        source = assets / (STUDIO_ASSETS[kind] + ".webp")
        if not source.is_file():
            return None
        image = bpy.data.images.load(str(source), check_existing=True)
        if image.size[0] == 0:
            raise RuntimeError(f"Unable to decode Studio finish {kind}")
        # Sample a small grid in linear space to preserve the plan's photo tint.
        thumb = image.copy()
        thumb.scale(24, 24)
        pixels = thumb.pixels[:]
        mean = [max(.025, sum(pixels[i::4]) / (24*24)) for i in range(3)]
        bpy.data.images.remove(thumb)
        image.pack()
        cache[kind] = image, mean
    return cache[kind]


def surface_kind(room, label):
    if label == "Floor":
        return room.get("floorFinish", "oak")
    if label == "Wall":
        return room.get("wallFinish", "chalk")
    if label.endswith("Handle"):
        return "metal"
    if label == "Panel" or label.startswith(("Cabinet", "Table")) or label.endswith("Foot"):
        return "walnut"
    if label.startswith(("Sofa", "Bed")):
        return "fabric"
    return ""


def studio_surface(bpy, mat, kind, color_value, cache):
    """Metric box projection keeps the plaster continuous across window cuts."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    def node(name, x, y):
        n = nodes.new("ShaderNode" + name)
        n.location = (x, y)
        return n

    pos = node("NewGeometry", -1340, 130).outputs["Position"]
    material = studio_map(bpy, kind, cache)
    if material:
        image, mean = material
        metric = node("VectorMath", -1120, 270)
        metric.operation = 'SCALE'
        metric.inputs["Scale"].default_value = 1 / (2.65 if kind in WALLS else 2.2)
        links.new(pos, metric.inputs[0])
        tex = node("TexImage", -880, 300)
        tex.image, tex.projection = image, 'BOX'
        links.new(metric.outputs[0], tex.inputs["Vector"])
        tint = node("MixRGB", -540, 300)
        tint.blend_type = 'MULTIPLY'
        tint.inputs[0].default_value = 1
        tint.inputs[2].default_value = (*[c/m for c, m in zip(color_value, mean)], 1)
        links.new(tex.outputs["Color"], tint.inputs[1])
        links.new(tint.outputs[0], shader.inputs["Base Color"])
        height = tex.outputs["Color"]
    else:
        texture = node("TexNoise", -1000, 250)
        texture.inputs["Scale"].default_value = 410 if kind == "fabric" else 85
        texture.inputs["Detail"].default_value = 2
        links.new(pos, texture.inputs["Vector"])
        height = texture.outputs["Fac"]
        if kind == "parquet":
            boards = node("TexBrick", -720, 340)
            for name, value in (("Scale", 1), ("Brick Width", .54), ("Row Height", .09),
                                ("Mortar Size", .001), ("Mortar Smooth", .5)):
                boards.inputs[name].default_value = value
            for name, value in (("Color1", .78), ("Color2", 1.15), ("Mortar", .37)):
                boards.inputs[name].default_value = (*[c * value for c in color_value], 1)
            links.new(pos, boards.inputs["Vector"])
            links.new(boards.outputs["Color"], shader.inputs["Base Color"])
            height = boards.outputs["Color"]
    bump = node("Bump", -480, -150)
    bump.inputs["Strength"].default_value = .35
    bump.inputs["Distance"].default_value = .00055 if kind == "fabric" else .002
    links.new(height, bump.inputs["Height"])
    links.new(bump.outputs["Normal"], shader.inputs["Normal"])


def blender_build(bpy, room, boxes, out, width, samples):
    from mathutils import Vector

    if not bpy.app.background:
        raise RuntimeError("Run in a separate background process to protect your current scene")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .012
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = width
    scene.render.resolution_y = width * 9 // 16
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 97
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("Sky")
    scene.world.color = (.35, .39, .46)
    if bpy.app.version >= (4, 0, 0):
        scene.view_settings.view_transform = "AgX"

    def z_up(v):
        return Vector((v[0], -v[2], v[1]))

    def link(name, data, location):
        obj = bpy.data.objects.new(name, data)
        obj.location = z_up(location)
        scene.collection.objects.link(obj)
        return obj

    materials = {}
    for box in boxes:
        x, y, z = [a/2 for a in box.size]
        mesh = bpy.data.meshes.new(box.name)
        mesh.from_pydata([(i*x, j*z, k*y) for i, j, k in CORNERS], [], FACES)
        mesh.update()
        obj = link(box.name, mesh, box.center)
        label = box.name.split("_")[1] if box.name[0].isdigit() else box.name
        kind = surface_kind(room, label)
        if label not in ("Wall", "Window", "Floor", "Ceiling", "Art", "Skirting"):
            soft = kind == "fabric"
            bevel = obj.modifiers.new("Edge radius", "BEVEL")
            bevel.width = min(.048 if soft else .004, min(box.size)*.28)
            bevel.segments = 6 if soft else 3
            bevel.harden_normals = True
            obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
        key = box.finish, box.glow, box.roughness, kind
        if key not in materials:
            rgba = (*linear(box.finish), 1)
            mat = bpy.data.materials.new(box.finish)
            mat.diffuse_color = rgba
            mat.use_nodes = True
            shader = mat.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Base Color"].default_value = rgba
            shader.inputs["Roughness"].default_value = box.roughness
            if kind == "metal":
                shader.inputs["Metallic"].default_value = .82
                shader.inputs["Roughness"].default_value = .29
            if box.glow:
                emission = "Emission Color" if "Emission Color" in shader.inputs else "Emission"
                shader.inputs[emission].default_value = rgba
                shader.inputs["Emission Strength"].default_value = box.glow
            materials[key] = mat
        obj.data.materials.append(materials[key])

    # Keep GLB portable. Procedural Cycles nodes and packed materials belong to the blend.
    bpy.ops.export_scene.gltf(filepath=str(out/"room.glb"), export_format='GLB',
                              export_yup=True, export_apply=True)
    maps = {}
    for (finish, _, _, kind), mat in materials.items():
        if kind and kind != "metal":
            studio_surface(bpy, mat, kind, linear(finish), maps)
    w, d, h = room["width"], room["depth"], room["height"]
    windows = [box for box in boxes if box.glow]
    for window in windows:
        wall = int(window.name[0])
        normal = [(0, 0, 1), (-1, 0, 0), (0, 0, -1), (1, 0, 0)][wall]
        daylight = bpy.data.lights.new("Daylight", type="AREA")
        daylight.shape = 'RECTANGLE'
        daylight.size = window.size[0 if wall % 2 == 0 else 2] * .92
        daylight.size_y = window.size[1] * .92
        daylight.energy = min(w*d*20/len(windows), daylight.size*daylight.size_y*95)
        daylight.color = (.90, .95, 1)
        center = [p + n*.135 for p, n in zip(window.center, normal)]
        lamp = link("Daylight", daylight, center)
        lamp.rotation_euler = z_up(normal).to_track_quat('-Z', 'Y').to_euler()
    light = bpy.data.lights.new("Softbox", type="AREA")
    light.shape = 'RECTANGLE'
    light.size, light.size_y = w*.74, d*.74
    light.energy = w*d*(5 if windows else 10) + h*h*3
    light.color = (1, .95, .88)
    link("Softbox", light, (0, h-.04, 0))
    views = []
    for name, location, direction in cameras(room):
        data = bpy.data.cameras.new(name)
        data.lens, data.sensor_width, data.clip_start = 18, 36, .01
        cam = link(name, data, location)
        cam.rotation_euler = z_up(direction).to_track_quat('-Z', 'Y').to_euler()
        views.append(cam)
    scene.camera = views[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(out/"room.blend"), compress=True, copy=True)
    for cam in views:
        scene.camera = cam
        scene.render.filepath = str(out/(cam.name+".jpg"))
        bpy.ops.render.render(write_still=True)
    return len(maps)


def preview_glb(boxes, path):
    """No Blender available. Reuse an indexed cube per finish, with hard edges."""
    vertices = [v / 2 for face in FACES for i in face for v in CORNERS[i]]
    normals = [v for n in [(0, 0, -1), (0, 0, 1), (0, -1, 0),
                           (1, 0, 0), (0, 1, 0), (-1, 0, 0)] for _ in range(4) for v in n]
    indices = [4*i+j for i in range(6) for j in (0, 1, 2, 0, 2, 3)]
    data = struct.pack("<144f36H", *vertices, *normals, *indices)
    doc = {
        "asset": {"version": "2.0", "generator": "LIEUVA Room Lab CPU preview"},
        "scene": 0, "scenes": [{"nodes": list(range(len(boxes)))}],
        "buffers": [{"byteLength": len(data)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": offset, "byteLength": size, "target": target}
            for offset, size, target in [(0, 288, 34962), (288, 288, 34962), (576, 72, 34963)]],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 24, "type": "VEC3",
             "min": [-.5]*3, "max": [.5]*3},
            {"bufferView": 1, "componentType": 5126, "count": 24, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5123, "count": 36, "type": "SCALAR"}],
        "nodes": [], "meshes": [], "materials": [],
    }
    cache = {}
    for box in boxes:
        key = box.finish, box.glow, box.roughness
        if key not in cache:
            i = cache[key] = len(cache)
            rgb = linear(box.finish)
            doc["materials"].append({
                "pbrMetallicRoughness": {"baseColorFactor": rgb+[1], "metallicFactor": 0,
                                         "roughnessFactor": box.roughness},
                "emissiveFactor": rgb if box.glow else [0]*3,
            })
            doc["meshes"].append({"primitives": [{
                "attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": i}]})
        doc["nodes"].append({"name": box.name, "mesh": cache[key],
                             "translation": box.center, "scale": box.size})
    payload = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    payload += b" " * (-len(payload) % 4)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28+len(payload)+len(data),
                                 len(payload), 0x4e4f534a) + payload +
                     struct.pack("<II", len(data), 0x004e4942) + data)


def preview_png(room, boxes, view, width, path):
    """Perspective ray/box proof. Share the horizontal slab test across a column."""
    _, (ox, oy, oz), (dx, _, dz) = view
    height = width * 9 // 16
    half = height / 2
    pixels = bytearray(width * height * 3)
    surfaces = []
    for box in boxes:
        x, y, z = [a-b for a, b in zip(box.center, (ox, oy, oz))]
        a, b, c = [s/2 for s in box.size]
        surfaces.append((x-a, x+a, y-b, y+b, z-c, z+c, bytes.fromhex(box.finish[1:]), box.glow))

    def rows(top, bottom):
        return range(max(0, math.ceil(top-.5)), min(height, math.ceil(bottom-.5)))

    for col in range(width):
        sx = (2*col+1)/width-1
        rx, rz = dx-dz*sx or 1e-12, dz+dx*sx or 1e-12
        zbuffer = [math.inf]*height

        def shade(row, distance, rgb, brightness):
            if distance >= zbuffer[row]:
                return
            zbuffer[row] = distance
            x, z = ox + rx*distance, oz + rz*distance
            r = (x / room["width"])**2 + (z / room["depth"])**2
            exposure = brightness * (1.13-.66*r)
            offset = 3*(row*width+col)
            for k, channel in enumerate(rgb):
                pixels[offset+k] = min(255, int(exposure*channel))

        for x0, x1, y0, y1, z0, z1, rgb, glow in surfaces:
            left, right = (x0/rx, x1/rx) if rx > 0 else (x1/rx, x0/rx)
            front, back = (z0/rz, z1/rz) if rz > 0 else (z1/rz, z0/rz)
            near, far = max(left, front), min(right, back)
            if far < max(near, .01):
                continue
            if near >= .01:
                base = 1.45 if glow else (.89 if left > front else 1.0)
                for row in rows(half-y1*width/(2*near), half-y0*width/(2*near)):
                    altitude = oy + (half-row-.5)*near*2/width
                    margin = min(altitude, room["height"]-altitude)
                    shade(row, near, rgb, base * (.76+.24*min(1, margin*3)))
            if y0 > 0 or y1 < 0:
                num = -(y0 if y0 > 0 else y1)*width/2
                t, b = sorted([half+num/far, half+num/max(.01, near)])
                for row in rows(t, b):
                    shade(row, num/(row+.5-half), rgb, .86 if y0 > 0 else .96)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag+data))

    raw = b"".join(b"\0"+pixels[i:i+3*width] for i in range(0, len(pixels), 3*width))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" +
                     chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) +
                     chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def run():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("room", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("--width", type=int)
    cli.add_argument("--samples", type=int, default=64)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--preview", action="store_true", help="Force the CPU proof only")
    mode.add_argument("--require-blender", action="store_true", help="Fail if bpy isn't installed")
    args = cli.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:])
    if (args.width is not None and not 256 <= args.width <= 3840) or not 1 <= args.samples <= 256:
        cli.error("Use a width of 256 to 3840 and 1 to 256 samples")
    room = read_room(args.room)
    boxes = geometry(room)
    bpy = None
    if not args.preview:
        try:
            import bpy
        except ModuleNotFoundError as e:
            if e.name != "bpy" or args.require_blender:
                raise
    if args.width is None:
        args.width = 1920 if bpy else 960
    if args.out.is_symlink():
        cli.error("Output directory cannot be a symbolic link")
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        cli.error("Output directory must be empty")
    studio_materials = 0
    if bpy:
        studio_materials = blender_build(bpy, room, boxes, out, args.width, args.samples)
        files = ["room.glb", "room.blend", "front.jpg", "reverse.jpg"]
    else:
        preview_glb(boxes, out/"room.glb")
        for view in cameras(room):
            preview_png(room, boxes, view, args.width, out/(view[0]+".png"))
        files = ["room.glb", "front.png", "reverse.png"]
    if any(not (out/f).is_file() or not (out/f).stat().st_size for f in files):
        raise RuntimeError("Missing or empty output")
    report = {"version": 1, "engine": "CYCLES" if bpy else "CPU_PREVIEW",
              "blender": bpy.app.version_string if bpy else None,
              "samples": args.samples if bpy else None,
              "width": args.width, "height": args.width*9//16,
              "studioMaterials": studio_materials, "solids": len(boxes), "files": files}
    (out/"report.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    run()
