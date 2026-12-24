"""Run with python3 -B blender/room-lab/test_v2.py. No Blender or images needed."""
import json
from pathlib import Path
import tempfile
import unittest

import lab


SAMPLE = Path(__file__).with_name("sample.json")
ITEM = dict(kind="table", wall=0, x=.5, width=1, height=.7, depth=.8, color="#a14050")


class PortableRoom(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "room.json"
        self.plan = dict(lab.read_room(SAMPLE), version=2, stucco=False, floorFinish="marble",
                         wallFinish="warm", openings=[], art=[], furnishings=[])

    def read(self, **changes):
        self.path.write_text(json.dumps(dict(self.plan, **changes)), encoding="utf-8")
        return lab.read_room(self.path)

    def test_strict_versions(self):
        v1 = lab.read_room(SAMPLE)
        self.assertEqual(self.read(**dict(v1, version=2))["furnishings"], [])
        for change in (dict(version=1), dict(version=True), dict(empty=True), dict(stucco=1),
                       dict(floorFinish=[]), dict(wallFinish="map.png"), dict(furnishings=None),
                       dict(furnishings=[ITEM]*13)):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.read(**change)
        for bad in (dict(wall=True), dict(kind="chair"), dict(depth=.09), dict(color="red"),
                    dict(x=float("nan")), dict(x=.49), dict(height=4), dict(depth=5), dict(y=0)):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.read(furnishings=[dict(ITEM, **bad)])

    def test_wall_and_floor_collisions(self):
        self.plan["furnishings"] = [ITEM]
        self.read(furnishings=[ITEM, dict(ITEM, x=1.5)])
        with self.assertRaises(ValueError):
            self.read(furnishings=[ITEM, dict(ITEM, wall=3, x=3.6)])
        aperture = dict(wall=3, x=3.6, y=1, width=.9, height=2, kind="door")
        with self.assertRaises(ValueError):
            self.read(openings=[aperture])
        picture = dict(wall=0, x=.6, y=.75, width=.5, height=.5, color="#ffffff")
        with self.assertRaises(ValueError):
            self.read(art=[picture])
        self.read(art=[dict(picture, y=1)])

    def test_level_views_down_an_off_centre_aisle(self):
        # Both legacy camera positions would be inside these tall cabinets.
        items = [dict(ITEM, kind="cabinet", height=2.2, width=4.1, x=2.05, wall=i, depth=depth)
                 for i, depth in [(3, 1.96), (1, 3)]]
        room = self.read(furnishings=items)
        views = list(lab.cameras(room))
        self.assertEqual(views, list(lab.cameras(room)))
        self.assertEqual([v[0] for v in views], ["front", "reverse"])
        for (_, (x, y, z), (dx, dy, dz)), side in zip(views, (1, -1)):
            self.assertTrue(1.96 < x + room["width"]/2 < 2.2)
            self.assertTrue(1 < y < 1.8)
            self.assertGreater(z*side, 1.5)
            self.assertEqual((dx, dy, dz), (0, 0, -side))

    def test_furnished_sample_framing(self):
        room = lab.read_room(SAMPLE.with_name("sample-v2.json"))
        visible = set()
        for _, (x, eye, z), (dx, dy, dz) in lab.cameras(room):
            self.assertEqual(dy, 0)
            self.assertAlmostEqual(dx*dx + dz*dz, 1)
            for item in room["furnishings"]:
                l, t, r, b = lab.footprint(room, item, item["depth"])
                u, v = x + room["width"]/2, z + room["depth"]/2
                self.assertFalse(l <= u <= r and t <= v <= b)
                u, v = (l+r)/2-u, (t+b)/2-v
                depth = u*dx + v*dz
                if depth > 2 and abs(u*dz-v*dx) < depth and abs(eye-item["height"]/2) < depth*9/16:
                    visible.add(item["kind"])
        self.assertEqual(visible, {"sofa", "table", "cabinet"})

    def test_legacy_camera_positions(self):
        room = lab.read_room(SAMPLE)
        for (_, (x, y, z), (dx, dy, dz)), side in zip(lab.cameras(room), (1, -1)):
            self.assertEqual((x, y, z), (-.31*5.2*side, 1.55, .43*4.1*side))
            self.assertAlmostEqual(dx/dz, -.35*5.2/(.85*4.1))
            self.assertEqual(dy, 0)

    def test_solids_and_preview(self):
        items = [dict(ITEM, x=2, wall=i, kind=k)
                 for i, k in enumerate(("sofa", "bed", "table", "cabinet"))]
        boxes = lab.geometry(self.read(furnishings=items, stucco=True))
        self.assertEqual(boxes[0].roughness, .28)
        self.assertTrue(all(min(box.size) > 0 for box in boxes))
        for kind in ("Sofa", "Bed", "Cabinet", "Table", "Cornice", "Stucco"):
            self.assertTrue(any(kind in box.name for box in boxes))
        shell = lab.geometry(dict(lab.read_room(SAMPLE), openings=[], art=[]))
        self.assertEqual(len(shell), 6)
        bare = lab.geometry(self.read())
        self.assertEqual(len(bare), 10)
        self.assertEqual(sum("Skirting" in box.name for box in bare), 4)
        glb = self.path.with_suffix(".glb")
        lab.preview_glb(boxes, glb)
        self.assertEqual(glb.read_bytes()[:4], b"glTF")


if __name__ == "__main__":
    unittest.main()
