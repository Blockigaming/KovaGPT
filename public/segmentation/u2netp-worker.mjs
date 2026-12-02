import { env, InferenceSession, Tensor } from "./ort-1.31.1/ort.wasm.min.mjs";

const size = 320;
const pixels = size * size;
const mean = [0.485, 0.456, 0.406];
const deviation = [0.229, 0.224, 0.225];
const runtime = new URL("./ort-1.31.1/", import.meta.url);
env.wasm.numThreads = 1;
env.wasm.wasmPaths = runtime.href;
env.wasm.initTimeout = 20_000;

self.addEventListener(
  "message",
  async ({ data }) => {
    let session;
    let input;
    let result;
    try {
      if (!(data instanceof Uint8ClampedArray) || data.length !== pixels * 4)
        throw new Error("Invalid model input");
      let max = 1;
      for (let i = 0; i < data.length; i += 4)
        max = Math.max(max, data[i], data[i + 1], data[i + 2]);
      const values = new Float32Array(pixels * 3);
      for (let channel = 0; channel < 3; channel++) {
        for (let i = 0; i < pixels; i++)
          values[channel * pixels + i] =
            (data[i * 4 + channel] / max - mean[channel]) / deviation[channel];
      }
      session = await InferenceSession.create(
        new URL("./u2netp-309c8469.onnx", import.meta.url).href,
        {
          executionProviders: ["wasm"],
          graphOptimizationLevel: "all",
        },
      );
      input = new Tensor("float32", values, [1, 3, size, size]);
      const output = session.outputNames[0];
      result = await session.run({ [session.inputNames[0]]: input }, [output]);
      const prediction = result[output].data;
      if (!(prediction instanceof Float32Array) || prediction.length !== pixels)
        throw new Error("Invalid model output");
      let minimum = Infinity;
      let maximum = -Infinity;
      for (const value of prediction) {
        if (!Number.isFinite(value)) throw new Error("Invalid model output");
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
      if (maximum - minimum < 0.2) throw new Error("No distinct foreground");
      const alpha = new Uint8ClampedArray(pixels);
      let foreground = 0;
      let background = 0;
      for (let i = 0; i < pixels; i++) {
        const value = (prediction[i] - minimum) / (maximum - minimum);
        alpha[i] = ((value - 0.08) / 0.84) * 255;
        if (value > 0.75) foreground++;
        if (value < 0.25) background++;
      }
      if (foreground < pixels * 0.005 || background < pixels * 0.005)
        throw new Error("No distinct foreground");
      self.postMessage(alpha, [alpha.buffer]);
    } catch {
      self.postMessage(null);
    } finally {
      for (const output of Object.values(result ?? {})) output.dispose();
      input?.dispose();
      await session?.release();
    }
  },
  { once: true },
);
