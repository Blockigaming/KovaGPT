type Row = Record<string, string | number>;
export function sceneRowsValid(rows: Row[]): boolean;
export function catalogRowsFit(
  type: string,
  spec: { data: Row[]; xKey?: string; keys?: string[]; description?: string },
): boolean;
export function empiricalCdf(values: number[], count?: boolean): { x: number; y: number }[];
export function heikinAshi(rows: Row[]): Row[];
export function ternaryPoint(a: number, b: number, c: number): { x: number; y: number };
export function arcPath(
  cx: number,
  cy: number,
  radius: number,
  inner: number,
  start: number,
  end: number,
): string;
export function hexBins(
  points: { x: number; y: number }[],
  size?: number,
): { x: number; y: number; count: number }[];
export function satelliteImageUrl(row: Row): string | null;
export function trackPosition(
  rows: { time: number; lat: number; lon: number }[],
  time: number,
): { lat: number; lon: number };
