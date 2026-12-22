import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { compactThreeShaders } from './scripts/lib/compact-shader-source.mjs';

export default defineConfig(({ command }) => ({
  plugins: [react(), compactThreeShaders()],
  // Firebase Hosting and clean deep links use root-relative assets. The retained
  // Pages rollback workflow opts into a relative repository-subpath bundle.
  base:
    command === 'build' && process.env.LEGACY_GITHUB_PAGES === 'true'
      ? './'
      : '/',
  build: {
    manifest: true,
    target: 'es2020',
    // Minify for the existing browser target; keep all rendering features and
    // avoid unsafe arithmetic/property transformations.
    minify: 'terser',
    terserOptions: {
      ecma: 2020,
      safari10: false,
      // Avoid two raw-size rewrites that regress the measured gzip total for
      // this multi-chunk build; all ordinary safe compression stays enabled.
      compress: { passes: 4, reduce_funcs: false, lhs_constants: false },
    },
    rolldownOptions: {
      input: {index: 'index.html', roomLab: 'room-lab/index.html'},
      output: {
        codeSplitting: {
          // Keep the SDK and its account adapter together for compression.
          groups: [{
            // Keep Three and its decoders in a dependency-only chunk. Otherwise
            // the shared scene and its lazy wrapper can form an evaluation cycle
            // and read MeshoptDecoder before it has initialized.
            name: 'three',
            test: /node_modules[\\/]three[\\/]/,
            includeDependenciesRecursively: false,
          }, {
            // Share the lightweight poster UI and room descriptions across
            // showcases. No additional page chunks on the way into the house.
            name: 'showcase-pages',
            test: /src[\\/]features[\\/]showcase[\\/](?:(?:ForestPage|ObsidianPage|FlightControls|ShowcaseActions|ShowcaseStage)\.tsx|(?:showcaseLoad|forestRooms)\.ts|(?:obsidian|sculpture-pavilion)\.json)$/,
            includeDependenciesRecursively: false,
          }, {
            // Fetch the three small scene adapters with their common renderer
            // on entry, without pulling the 3D runtime into any poster page.
            name: 'showcase-3d',
            test: /src[\\/]features[\\/]showcase[\\/](?:\w+Scene\.tsx|(?:cameraFlight|floorReflection|forest(?!Rooms)\w+|navigation|pavilion\w+|showcase(?!Load)\w+)\.ts|forest-colliders\.json)$/,
            includeDependenciesRecursively: false,
          }, {
            name: 'firebase',
            test: /node_modules[\\/](?:@firebase|firebase)[\\/]|src[\\/]services[\\/](?:firebase|accountService)\.ts$/,
            // Shared public helpers imported by accountService must stay in the
            // entry chunk; recursively claiming them makes Firebase a preload.
            includeDependenciesRecursively: false,
          }],
        },
      },
    },
    // Public source maps add several megabytes to every Pages deployment and
    // expose implementation details without helping the production visitor.
    sourcemap: false,
    chunkSizeWarningLimit: 750
  }
}));
