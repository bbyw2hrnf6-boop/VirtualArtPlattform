// One short-lived worker per scan. Only the local, pinned runtime and model
// are requested. Close the worker before loading the full 3D editor.
const root = new URL('/assets/scan-v1/', self.location.origin).href;
let engine;
async function start() {
  const ort = await import(/* @vite-ignore */ root+'ort.wasm.min.mjs');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = root;
  const session = await ort.InferenceSession.create(root+'pp-mobile-v1.onnx', {
    executionProviders:['wasm'], graphOptimizationLevel:'basic',
  });
  return {ort,session};
}
self.onmessage = async ({data}) => {
  try {
    const {ort,session} = await (engine ??= start());
    const pixels = 512*512, values = new Float32Array(3*pixels);
    for(let i=0;i<pixels;i++) {
      values[i] = (data[4*i]/255-.485)/.229;
      values[i+pixels] = (data[4*i+1]/255-.456)/.224;
      values[i+2*pixels] = (data[4*i+2]/255-.406)/.225;
    }
    const input = new ort.Tensor('float32',values,[1,3,512,512]);
    const {labels} = await session.run({x:input});
    self.postMessage(labels.data);
    input.dispose();
    labels.dispose();
  } catch {
    self.postMessage(null);
  }
};
