export type PreviewLimits = {
  characters: number;
  rows: number;
  columns: number;
  cellCharacters: number;
  textLines: number;
  drawingElements: number;
  drawingPoints: number;
};
export const FILE_PREVIEW_LIMITS: Readonly<PreviewLimits>;
export type PreviewSource = {
  name: string;
  mimeType?: string | null;
  size?: number | null;
  text?: string | null;
  imageUrl?: string | null;
  textKind?: "original" | "extracted";
  drawing?: string | null;
};
export type PreviewTable = {
  label: string;
  headers: string[];
  rows: string[][];
  rowNumbers: number[];
  truncated: boolean;
  malformed: boolean;
};
export type DrawingElement = {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
  opacity: number;
  points?: number[][];
  text?: string;
  fontSize?: number;
};
export type PreviewDrawing = {
  elements: DrawingElement[];
  omitted: number;
  sanitized: boolean;
  background: string;
  viewBox: number[];
};
export function filePreviewKind(
  source: PreviewSource,
): "image" | "drawing" | "table" | "workbook" | "text" | "unavailable";
export function parseFilePreviewTable(
  text: string,
  delimiter?: string,
  limits?: PreviewLimits,
): PreviewTable | null;
export function previewDelimiter(source: PreviewSource): string;
export function parseExtractedWorkbook(text: string, limits?: PreviewLimits): PreviewTable[] | null;
export function filePreviewText(
  text: string,
  limits?: PreviewLimits,
): { lines: string[]; truncated: boolean };
export function parseFilePreviewDrawing(
  source: string,
  limits?: PreviewLimits,
): PreviewDrawing | null;
