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
    fields(r, "version width depth height walls floor ceiling openings art")
    if type(r["version"]) is not int or r["version"] != 1:
        raise ValueError("Unsupported room version")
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
    return r


class Box(NamedTuple):
    name: str
    center: tuple
    size: tuple
    finish: str
    glow: float = 0


def geometry(room):
    """Build the same closed, axis-aligned solids for Cycles and the CPU proof."""
    w, d, h = room["width"], room["depth"], room["height"]
    boxes = [Box("Floor", (0, -.05, 0), (w, .1, d), room["floor"]),
             Box("Ceiling", (0, h + .05, 0), (w, .1, d), room["ceiling"])]
    for i, paint in enumerate(room["walls"]):
        length = (w, d)[i % 2]

        def piece(label, u, v, inset, width, height, thickness, finish, glow=0):
            # Facing wall 0, left is negative X. Clockwise wall 1 faces east.
            centers = [(u - w/2, v, -d/2 + inset), (w/2 - inset, v, u - d/2),
                       (w/2 - u, v, d/2 - inset), (-w/2 + inset, v, d/2 - u)]
            size = (width, height, thickness) if i % 2 == 0 else (thickness, height, width)
            boxes.append(Box(f"{i}_{label}_{len(boxes):03}", centers[i], size, finish, glow))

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
            else:
                piece("Frame", x, y, .018, a, b, .036, dark)
                piece("Art", x, y, .039, a-2*rim, b-2*rim, .006, o["color"])
    return boxes


def cameras(room):
    w, d, h = room["width"], room["depth"], room["height"]
    for name, side in [("front", 1), ("reverse", -1)]:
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
    scene.cycles.max_bounces = 5
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = width
    scene.render.resolution_y = width * 9 // 16
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 92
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
        key = box.finish, box.glow, box.name == "Floor"
        if key not in materials:
            rgba = (*linear(box.finish), 1)
            mat = bpy.data.materials.new(box.finish)
            mat.diffuse_color = rgba
            mat.use_nodes = True
            shader = mat.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Base Color"].default_value = rgba
            shader.inputs["Roughness"].default_value = .38 if key[2] else .72
            if box.glow:
                emission = "Emission Color" if "Emission Color" in shader.inputs else "Emission"
                shader.inputs[emission].default_value = rgba
                shader.inputs["Emission Strength"].default_value = box.glow
            materials[key] = mat
        obj.data.materials.append(materials[key])

    # Export just the editable geometry. The lighting rig and two cameras stay in the blend.
    bpy.ops.export_scene.gltf(filepath=str(out/"room.glb"), export_format='GLB', export_yup=True)
    w, d, h = room["width"], room["depth"], room["height"]
    light = bpy.data.lights.new("Softbox", type="AREA")
    light.shape = 'RECTANGLE'
    light.size, light.size_y = w*.74, d*.74
    light.energy = w*d*10 + h*h*3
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
        key = box.finish, box.glow, box.name == "Floor"
        if key not in cache:
            i = cache[key] = len(cache)
            rgb = linear(box.finish)
            doc["materials"].append({
                "pbrMetallicRoughness": {"baseColorFactor": rgb+[1], "metallicFactor": 0,
                                         "roughnessFactor": .38 if key[2] else .72},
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
    cli.add_argument("--width", type=int, default=960)
    cli.add_argument("--samples", type=int, default=16)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--preview", action="store_true", help="Force the CPU proof only")
    mode.add_argument("--require-blender", action="store_true", help="Fail if bpy isn't installed")
    args = cli.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:])
    if not 256 <= args.width <= 1920 or not 1 <= args.samples <= 128:
        cli.error("Use a width of 256 to 1920 and 1 to 128 samples")
    room = read_room(args.room)
    boxes = geometry(room)
    bpy = None
    if not args.preview:
        try:
            import bpy
        except ModuleNotFoundError as e:
            if e.name != "bpy" or args.require_blender:
                raise
    if args.out.is_symlink():
        cli.error("Output directory cannot be a symbolic link")
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        cli.error("Output directory must be empty")
    if bpy:
        blender_build(bpy, room, boxes, out, args.width, args.samples)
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
              "solids": len(boxes), "files": files}
    (out/"report.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    run()
