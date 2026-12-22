import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function readGallery(name) {
  const file = readFileSync(new URL(`../public/assets/demo/${name}.glb`, import.meta.url));
  assert.equal(file.toString("ascii", 0, 4), "glTF");
  assert.equal(file.readUInt32LE(8), file.length);
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString("utf8", 20, end));
  const binary = file.subarray(end + 8);
  function surface(node) {
    const primitive = doc.meshes[node.mesh].primitives[0];
    const material = doc.materials[primitive.material];
    return { attributes: primitive.attributes, material };
  }
  function image(material) {
    const texture = doc.textures[material.pbrMetallicRoughness.baseColorTexture.index];
    const source = doc.images[texture.extensions.EXT_texture_webp.source];
    const { byteOffset = 0, byteLength } = doc.bufferViews[source.bufferView];
    assert.ok(byteLength > 0 && byteOffset + byteLength <= binary.length, source.name);
    return { name: source.name, bytes: binary.subarray(byteOffset, byteOffset + byteLength) };
  }
  return { ...doc, surface, image };
}

for (const name of ["danny-gallery", "danny-gallery-mobile"]) {
  test(`${name} v3 preserves navigation, lights, animations and seven original artworks`, () => {
    const original = readGallery(name);
    const packed = readGallery(`${name}-v3`);
    assert.deepEqual(packed.scenes[0].extras, original.scenes[0].extras);
    assert.deepEqual(packed.extensions.KHR_lights_punctual, original.extensions.KHR_lights_punctual);
    assert.deepEqual(packed.animations, original.animations);
    assert.ok(original.scenes[0].nodes.every(i => packed.scenes[0].nodes.includes(i)));
    let artworks = 0;
    for (const [i, source] of original.nodes.entries()) {
      const node = packed.nodes[i];
      assert.equal(node.name, source.name);
      assert.deepEqual(node.extras, source.extras, source.name);
      if (source.mesh === undefined) assert.deepEqual(node, source, source.name);
      if (!/^(SURFACE_DETAIL_0[1-6]|WARTROBE_Genuine_Front)$/.test(source.name)) continue;
      const before = original.image(original.surface(source).material);
      const finish = packed.surface(node).material;
      assert.ok(finish.extensions.KHR_materials_unlit, node.name);
      const after = packed.image(finish);
      assert.equal(after.name, before.name, node.name);
      assert.ok(after.bytes.equals(before.bytes), node.name);
      artworks++;
    }
    assert.equal(artworks, 7);
  });

  test(`${name} v3 uses baked surfaces and replaces the old plaque and plants`, () => {
    const packed = readGallery(`${name}-v3`);
    const atlases = {
      ARCH_Wall: "Threshold_Plaster",
      ARCH_Floor_Tile_A: "Threshold_Marquina",
      ARCH_Floor_Tile_B: "Threshold_Marquina",
    };
    for (const id of ["DEMO_Floor_Tile_A", "DEMO_Floor_Tile_B"]) {
      const { material } = packed.surface(packed.nodes.find(node => node.name === id));
      assert.equal(packed.image(material).name, "Threshold_Annex_Marquina");
      assert.ok(material.extras.envMapIntensity < 0.3);
    }
    for (const id of ["ARCH_Shadow", "ARCH_Emissive", "DEMO_Shadow", "DEMO_Emissive"]) {
      const fixture = packed.nodes.find(node => node.name === "Threshold_Ceiling_" + id);
      assert.ok(fixture, "missing cutaway fixtures for " + id);
      const positions = packed.accessors[packed.surface(fixture).attributes.POSITION];
      assert.ok(positions.min[1] > 4.25, "cutaway must not lift picture frames or furniture");
    }
    for (const id of [...Object.keys(atlases), "Threshold_Leaves", "Threshold_New_Leaves"]) {
      assert.ok(packed.nodes.some(n => n.name === id && n.mesh !== undefined), id);
    }
    for (const node of packed.nodes) {
      const id = node.name;
      if (/^ARCH_(Leaf_[AB]|Stem|Plaque)$|^Botanical_.*_Leaf_/.test(id)) {
        assert.equal(node.mesh, undefined, id);
        for (const i of node.children ?? []) assert.equal(packed.nodes[i].mesh, undefined, id);
        continue;
      }
      if (node.mesh === undefined || !/^(ARCH_|Threshold_)/.test(id)) continue;
      const { material, attributes } = packed.surface(node);
      assert.equal(material.extras.thresholdBaked, true, id);
      assert.ok(material.extensions.KHR_materials_unlit, id);
      if (id.endsWith("_Leaves")) assert.equal(material.doubleSided, true, id);
      if (atlases[id] || material.pbrMetallicRoughness.baseColorTexture) {
        const image = packed.image(material);
        if (atlases[id]) assert.ok(image.name.startsWith(atlases[id]), id);
        assert.ok(attributes.TEXCOORD_0 !== undefined, id);
        assert.equal(attributes.COLOR_0, undefined, id);
      } else {
        const colors = packed.accessors[attributes.COLOR_0];
        assert.equal(colors.type, "VEC3", id);
        assert.equal(colors.normalized, true, id);
        assert.equal(colors.componentType, 5123, id);
        assert.equal(colors.count, packed.accessors[attributes.POSITION].count, id);
      }
    }
  });
}
