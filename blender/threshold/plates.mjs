// Encode the native RGB masters, then derive the two responsive page covers.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const dir = 'artifacts/threshold26/';
const files = {
  front: ['Threshold-Front-4K', 1920],
  angle: ['Threshold-Seitenansicht-4K', 1440],
  detail: ['Threshold-Detail-4K', 0],
};
fs.mkdirSync(dir + 'output', { recursive: true });
const shots = process.argv.slice(2);
for (const shot of shots.length ? shots : ['front', 'angle']) {
  const [name, width] = files[shot];
  const image = sharp(fs.readFileSync(dir + shot + '.rgb'), {
    raw: { width: 3840, height: 2160, channels: 3 },
  });
  await image
    .clone()
    .jpeg({ quality: 97, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toFile(dir + 'output/' + name + '.jpg');
  if (width)
    await image
      .clone()
      .resize(width)
      .webp({ quality: 91, effort: 6 })
      .toFile('public/assets/demo/threshold-' + shot + '-v3.webp');
}
