export function summarizeExcalidrawScene(source: string): string;
export function prepareExcalidrawAttachment(source: string): {
  text: string;
  note: string;
  omitted: number;
  sanitized: true;
};
export function serializeExcalidrawDrawing(
  strokes: readonly {
    points: readonly (readonly [number, number])[];
    color: string;
    width: number;
  }[],
  background: string,
): string;
