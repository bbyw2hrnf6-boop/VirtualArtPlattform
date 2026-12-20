# LIEUVA Three worlds · WebGL edit

The two 20-second films use nine real camera moves through three read-only showcases. There are no Studio templates, generated substitutes, superimposed titles or text in the picture. The film thumbnail is Obsidian at frame 51 (1.70 s). The app adds captions separately.

| Frames at 30 fps | Seconds | Shot |
| --- | --- | --- |
| 0–79 | 0–2.67 | Pull back from Canopy of Tomorrow to reveal Obsidian |
| 80–145 | 2.67–4.87 | Move through the walnut portal |
| 146–209 | 4.87–7 | Push into Tidal Memory |
| 210–276 | 7–9.23 | Circle Rooted Silence in the Sculpture Pavilion |
| 277–333 | 9.23–11.13 | Approach Aerial Bloom |
| 334–389 | 11.13–13 | Follow Gentle Engine with the original animation |
| 390–460 | 13–15.37 | Approach Forest Fold House over the watercourt |
| 461–515 | 15.37–17.20 | Cross the glass bridge |
| 516–599 | 17.20–20 | Pull back to reveal the two wings and woodland |

## Build on a Mac with WebGL 2 and H.264 / AAC WebCodecs

Use the repository's Node and installed dependencies, including the Vite dependency Rolldown. From the repository root, run `node blender/showcases/three-world-film/webgl/prepare.mjs` to prepare an offline rendering page. A different narration file can be supplied as an argument when updating the edit list in `cues.json`. All generated intermediates stay under the ignored `artifacts/film-dec20/` folder. This step bundles only the local 3D scenes and their desktop assets. It will stop if the camera hook changes.

1. In Chrome, open the generated `Film.html`. Use **Preview shots** to inspect framing. **Render 20s film** creates both resolutions at the same timestamps. Save the verified ZIP in the same folder and unpack it there.
2. Open the generated `Sound.html`, choose **Mix and export**, then save and unpack the audio ZIP in that folder. The original LIEUVA AAC score comes from the earlier montage and is retained in `score.m4a`. Its deterministic music recipe remains in the previous Cycles edit's Python source. Music is at 20% under speech, gently rising between the phrases. The mix is 48 kHz stereo. The source and destination cue times in seconds are [start, end, output start].
3. Run `node artifacts/film-dec20/attach-sound.mjs --voice` from the checkout root to generate the H.264/AAC MP4 files and byte reports. Without the flag this remuxes the original score alone. Each deliverable has 600 video samples, progressive metadata and interleaved half-second chunks. Check both players, captions, audio, scrubbing and the poster before replacing the public files. Browser encoders may vary between OS and browser versions.

The camera hook operates only in this offline bundle. It sets desktop assets, 2560 × 1440 antialiased frames and full-resolution transmission. The app’s adaptive visitor renderer remains unchanged. Each shot interpolates position, target and FOV in the existing Three.js Y-up convention. The edited master corrects color slightly and downsamples to 1920 × 1080 or 1280 × 720 before encoding. The source asset digests are recorded in `sources.json`.

## Narration

The English narration is a synthetic voice generated for this LIEUVA edit with Higgsfield Seed Audio 1.5. The retained WAV preserves the original 48 kHz stereo PCM samples, without provider metadata. The first 420 ms, including an inhale before the opening word, are trimmed from the mix. Four intact spoken sections are placed at the chapter beats without time stretching. See `cues.json` for the cut points.
