export function afterFirstPaint(
  host: Pick<
    Window,
    "requestAnimationFrame" | "cancelAnimationFrame" | "setTimeout" | "clearTimeout"
  >,
  run: () => void,
  fallbackMs?: number,
): () => void;
