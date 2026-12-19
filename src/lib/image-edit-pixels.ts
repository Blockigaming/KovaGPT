export type ImageEditPoint = { x: number; y: number };
export type ImageEditStroke = {
  mode: "draw" | "erase";
  points: ImageEditPoint[];
  width: number;
  color: string;
};

/** Rasterize the same normalized strokes that the image preview displays. */
export function applyImageEditStrokes(
  context: CanvasRenderingContext2D,
  strokes: readonly ImageEditStroke[],
) {
  context.save();
  try {
    context.setTransform(context.canvas.width / 100, 0, 0, context.canvas.height / 100, 0, 0);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalAlpha = 1;
    for (const { mode, points, width, color } of strokes) {
      const first = points[0];
      if (!first || !Number.isFinite(width) || width <= 0) continue;
      // The eraser always removes actual image pixels. Its opacity cannot depend
      // on the chosen ink or an inherited drawing style.
      context.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
      context.strokeStyle = "#3b82f6";
      context.strokeStyle = mode === "erase" ? "#000000" : color;
      context.fillStyle = context.strokeStyle;
      context.lineWidth = width;
      context.beginPath();
      if (points.length === 1 || points.every(({ x, y }) => x === first.x && y === first.y)) {
        context.arc(first.x, first.y, width / 2, 0, Math.PI * 2);
        context.fill();
      } else {
        context.moveTo(first.x, first.y);
        for (const { x, y } of points.slice(1)) context.lineTo(x, y);
        context.stroke();
      }
    }
  } finally {
    context.restore();
  }
}
