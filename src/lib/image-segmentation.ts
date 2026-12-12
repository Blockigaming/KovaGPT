const SIZE = 320;

function predictAlpha(pixels: Uint8ClampedArray, allowed: () => boolean) {
  return new Promise<Uint8ClampedArray | null>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker("/segmentation/u2netp-worker.mjs", { type: "module" });
    } catch {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (alpha: Uint8ClampedArray | null) => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      window.clearTimeout(deadline);
      window.clearInterval(watch);
      worker.terminate();
      resolve(alpha);
    };
    const deadline = window.setTimeout(() => finish(null), 65_000);
    const watch = window.setInterval(() => {
      if (!allowed()) finish(null);
    }, 250);
    worker.onmessage = ({ data }) =>
      finish(data instanceof Uint8ClampedArray && data.length === SIZE * SIZE ? data : null);
    worker.onerror = () => finish(null);
    worker.onmessageerror = () => finish(null);
    try {
      worker.postMessage(pixels, [pixels.buffer]);
    } catch {
      finish(null);
    }
  });
}

export async function removePhotographicBackground(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  allowed: () => boolean,
): Promise<boolean> {
  if (!allowed() || typeof Worker !== "function") return false;
  const sample = document.createElement("canvas");
  sample.width = sample.height = SIZE;
  const sampleContext = sample.getContext("2d", { willReadFrequently: true });
  if (!sampleContext) return false;

  sampleContext.drawImage(canvas, 0, 0, SIZE, SIZE);
  const pixels = sampleContext.getImageData(0, 0, SIZE, SIZE);
  // A nearly solid frame is the case where the existing edge cutout preserves
  // more exact geometry without downloading or starting the segmentation model.
  if (hasEvenFrame(pixels.data)) return false;
  const alpha = await predictAlpha(pixels.data, allowed);
  if (!alpha || !allowed()) return false;
  let foreground = 0;
  let background = 0;
  for (const value of alpha) {
    if (value >= 192) foreground++;
    if (value <= 64) background++;
  }
  // A malformed or degenerate result must not erase the whole image or
  // silently claim that an unchanged image has been segmented.
  if (foreground < alpha.length * 0.005 || background < alpha.length * 0.005) return false;
  const mask = sampleContext.createImageData(SIZE, SIZE);
  for (let i = 0; i < alpha.length; i++) mask.data[i * 4 + 3] = alpha[i];
  sampleContext.putImageData(mask, 0, 0);
  context.save();
  context.globalCompositeOperation = "destination-in";
  context.imageSmoothingQuality = "high";
  context.drawImage(sample, 0, 0, canvas.width, canvas.height);
  context.restore();
  return true;
}

function hasEvenFrame(pixels: Uint8ClampedArray): boolean {
  const colors = new Map<number, number>();
  let samples = 0;
  let top = 0;
  const sample = (x: number, y: number) => {
    const index = (y * SIZE + x) * 4;
    const key =
      pixels[index + 3] < 128
        ? -1
        : (pixels[index] >> 4) * 256 + (pixels[index + 1] >> 4) * 16 + (pixels[index + 2] >> 4);
    const count = (colors.get(key) ?? 0) + 1;
    colors.set(key, count);
    top = Math.max(top, count);
    samples++;
  };
  for (let i = 0; i < SIZE; i += 2) {
    sample(i, 0);
    sample(i, SIZE - 1);
    sample(0, i);
    sample(SIZE - 1, i);
  }
  return top / samples >= 0.94;
}
