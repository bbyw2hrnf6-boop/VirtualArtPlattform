import { copyFile, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { zipSync } from "fflate";
import { adminShell } from "./lib/admin-shell.mjs";
import { releaseStamp } from "./lib/release-stamp.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const generatedDirectory = path.join(repositoryRoot, "functions", "generated");
await writeFile(path.join(repositoryRoot, "dist", "release.json"), JSON.stringify(releaseStamp(process.env)));

await mkdir(generatedDirectory, { recursive: true });
await copyFile(
  path.join(repositoryRoot, "dist", "index.html"),
  path.join(generatedDirectory, "app-shell.html"),
);

const adminDirectory = path.join(repositoryRoot, "dist", "admin");
await mkdir(adminDirectory, { recursive: true });
await writeFile(path.join(adminDirectory, "index.html"), adminShell(
  await readFile(path.join(repositoryRoot, "dist", "index.html"), "utf8"),
));

// Retain v6 for reproducible authoring, but ship only v9 and its shared geometry.
// Validate both manifests before omitting any superseded build outputs.
const forest = path.join(repositoryRoot, "dist/assets/showcases/forest-fold-house");
const models = path.join(forest, "desktop-v6");
const legacy = "forest-fold-house-desktop.gltf";
const model = async (name) => JSON.parse(await readFile(path.join(models, name), "utf8"));
const current = new Set();
for (const tier of ["desktop", "mobile"]) {
  const doc = await model(`forest-${tier}-v9.gltf`);
  for (const { uri, byteLength } of doc.buffers) {
    if (!uri) continue;
    if (path.basename(uri) !== uri || (await stat(path.join(models, uri))).size !== byteLength)
      throw new Error(`Invalid Forest ${tier} buffer ${uri}`);
    current.add(uri);
  }
  if (doc.images.some(image => !Number.isInteger(image.bufferView)))
    throw new Error("Expected embedded Forest textures");
}
if (!current.has("woodland-v9.bin")) throw new Error("Missing shared Forest geometry");
const oldTextures = new Set((await model(legacy)).images.map(image => image.uri));
for (const name of oldTextures) {
  if (!/^[\w.-]+\.(jpg|webp|png)$/.test(name) || current.has(name))
    throw new Error(`Unexpected legacy Forest texture ${name}`);
  await unlink(path.join(models, name));
}
await unlink(path.join(models, legacy));
await unlink(path.join(forest, "forest-fold-house-mobile.glb"));

// These are authoring inputs. Never ship duplicate historical buffers.
for (const name of ["forest-fold-house-desktop.bin", "grove-v8.bin",
  ...Array.from({ length: 7 }, (_, i) => `desktop-v7-${i}.bin`),
  ...["desktop", "mobile"].flatMap(tier => [7, 8].map(v => `forest-${tier}-v${v}.gltf`))]) {
  if (!current.has(name)) await unlink(path.join(models, name));
}

const pavilion = path.join(forest, "../sculpture-pavilion");
for (const tier of ["desktop", "mobile"]) {
  await stat(path.join(pavilion, `sculpture-pavilion-${tier}-v3.glb`));
  await unlink(path.join(pavilion, `sculpture-pavilion-${tier}.glb`));
}
for (const dir of [pavilion, forest]) await stat(path.join(dir, "probes-v1.webp"));

// A small, auditable companion. Never include a local incoming directory or renders.
const companion = {};
for (const name of ["lab.py", "sample.json", "sample-v2.json", "watch.py", "RoomLab.command", "README.md"]) {
  const data = await readFile(path.join(repositoryRoot, "blender/room-lab", name));
  const mode = name.endsWith(".command") ? 0o100755 : 0o100644;
  companion["LIEUVA-Blender/" + name] = [data, { os: 3, attrs: mode * 65536, mtime: new Date(2026, 0, 1) }];
}
// Ship the same local finishes as Room Studio. No network lookup at render time.
for (const name of [
  "premium-v3/natural-oak", "premium-v3/honed-concrete", "aura-american-walnut-v2",
  "aura-calacatta-marble-v4", "aura-light-terrazzo-v3", "aura-chalk-plaster-v5",
  "aura-clay-limewash-v5", "aura-graphite-concrete-v5", "aura-golden-sandstone-v4",
  "aura-roman-travertine-v2",
]) {
  const file = "materials/" + name + ".webp";
  const data = await readFile(path.join(repositoryRoot, "public/assets", file));
  companion["LIEUVA-Blender/" + file] = [data, { level: 0, mtime: new Date(2026, 0, 1) }];
}
await writeFile(path.join(repositoryRoot, "dist/room-lab/LIEUVA-Blender.zip"), zipSync(companion));
