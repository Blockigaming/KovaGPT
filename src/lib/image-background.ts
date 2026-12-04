/**
 * Find edge-connected backdrop pixels with colors similar to the sampled frame.
 * Pixels enclosed by the subject are preserved, even when they share its color.
 */
export function removeEdgeBackground(image: ImageData, tolerance: number): boolean {
  const { width, height, data } = image;
  const pixelCount = width * height;
  const colors = new Map<number, { count: number; rgb: number[] }>();
  const sample = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    if (data[offset + 3] < 128) return;
    const r = data[offset],
      g = data[offset + 1],
      b = data[offset + 2];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const match = colors.get(key);
    if (match) {
      match.count++;
      match.rgb[0] += r;
      match.rgb[1] += g;
      match.rgb[2] += b;
    } else colors.set(key, { count: 1, rgb: [r, g, b] });
  };
  for (let x = 0; x < width; x++) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sample(0, y);
    sample(width - 1, y);
  }
  const dominant = [...colors.values()].sort((left, right) => right.count - left.count)[0];
  if (!dominant) return false;
  const [r, g, b] = dominant.rgb.map((channel) => channel / dominant.count);
  const queue = new Int32Array(pixelCount);
  const visited = new Uint8Array(pixelCount);
  const outer = tolerance * 1.45;
  const limit = outer * outer;
  let head = 0,
    tail = 0,
    changed = 0;
  const visit = (pixel: number) => {
    if (visited[pixel]) return;
    visited[pixel] = 1;
    const offset = pixel * 4;
    const alpha = data[offset + 3];
    const distance =
      (data[offset] - r) ** 2 + (data[offset + 1] - g) ** 2 + (data[offset + 2] - b) ** 2;
    if (alpha && distance >= limit) return;
    if (alpha) {
      const opacity = Math.max(0, (Math.sqrt(distance) - tolerance) / (outer - tolerance));
      const nextAlpha = Math.round(alpha * opacity);
      if (nextAlpha !== alpha) changed++;
      data[offset + 3] = nextAlpha;
    }
    queue[tail++] = pixel;
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (head < tail) {
    const pixel = queue[head++];
    const column = pixel % width;
    if (column > 0) visit(pixel - 1);
    if (column < width - 1) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel < pixelCount - width) visit(pixel + width);
  }
  if (!changed) return false;
  for (let offset = 3; offset < data.length; offset += 4) {
    if (data[offset] > 127) return true;
  }
  return false;
}
