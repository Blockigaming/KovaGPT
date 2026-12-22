export type VisualizationEntry = {
  id: number;
  slug: string;
  family: string;
  name: string;
  renderer: string;
  mode: string;
  status: "native" | "prepared-data" | "declarative" | "requires-specialized-runtime";
  dataRequirements: string;
  verification: string;
};
export const VISUALIZATION_CATALOG: readonly VisualizationEntry[];
export const CATALOG_NATIVE_TYPES: readonly string[];
export function getVisualization(value: unknown): VisualizationEntry | null;
export const VISUALIZATION_CAPABILITIES: readonly {
  id: number;
  name: string;
  status: string;
  detail: string;
  verification: string;
}[];
export const VISUALIZATION_CATALOG_INSTRUCTIONS: string;
export function visualizationInstructionsForRequest(value: unknown): string;
