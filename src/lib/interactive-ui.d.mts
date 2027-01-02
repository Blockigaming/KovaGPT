export type ResponsePicture = { src: string; alt: string; caption?: string };
export type InteractiveOption = { value: string; label: string; image?: ResponsePicture };
export type InteractiveFieldKind =
  | "text"
  | "search"
  | "time"
  | "color"
  | "textarea"
  | "number"
  | "radio"
  | "checkbox"
  | "select"
  | "multi-select"
  | "segmented"
  | "slider"
  | "range"
  | "date"
  | "toggle";
export type InteractiveField = {
  id: string;
  label: string;
  kind: InteractiveFieldKind;
  required: boolean;
  help?: string;
  placeholder?: string;
  options?: InteractiveOption[];
  min?: number | string;
  max?: number | string;
  step?: number;
  default?: string | number | boolean | string[] | number[];
};
export type InteractiveAction = { id: string; label: string; style: "primary" | "secondary" };
export type InteractiveForm = {
  version: 1;
  type: "form";
  id: string;
  title: string;
  description?: string;
  fields: InteractiveField[];
  submitLabel?: string;
  actions: InteractiveAction[];
};
export type InteractiveTable = {
  version: 1;
  type: "table";
  id: string;
  title: string;
  description?: string;
  columns: { id: string; label: string; align: "start" | "end" }[];
  rows: { id: string; cells: (string | number)[] }[];
  selection: "none" | "single" | "multiple";
  submitLabel?: string;
};
export type Flashcard = { front: string; back: string; image?: ResponsePicture };
export type QuizCard = Flashcard & { hint?: string; difficulty?: number } & (
    | { kind: "choice"; options: InteractiveOption[]; answer: string }
    | { kind: "multiple" | "ordering"; options: InteractiveOption[]; answer: string[] }
    | {
        kind: "matching";
        items: InteractiveOption[];
        options: InteractiveOption[];
        answer: string[];
      }
    | { kind: "number"; answer: number; tolerance: number }
    | { kind: "short"; answer: string[] }
  );
type StudyDeck = { version: 1; id: string; title: string; description?: string };
export type StudyBlock =
  | (StudyDeck & { type: "flashcards"; cards: Flashcard[]; adaptive?: boolean })
  | (StudyDeck & {
      type: "quiz";
      cards: QuizCard[];
      adaptive?: boolean;
      feedback?: "immediate" | "end";
      secondsPerQuestion?: number;
    });
export type SimulationRange = { min: number; max: number; step: number; value: number };
export type SimulationModel =
  | "linear"
  | "quadratic"
  | "rectangle"
  | "compound-interest"
  | "constant-acceleration"
  | "independent-events"
  | "molarity";
export type SimulationBlock = StudyDeck & {
  type: "simulation";
  model: SimulationModel;
  inputs: Record<string, SimulationRange>;
};
export type DiagramBlock = StudyDeck & {
  type: "diagram";
  nodes: {
    id: string;
    label: string;
    x: number;
    y: number;
    shape: "box" | "decision" | "terminal";
  }[];
  edges: { from: string; to: string; label?: string }[];
};
export type ResponseMapBlock = StudyDeck & {
  type: "map";
  places: { id: string; label: string; latitude: number; longitude: number; detail?: string }[];
  connect: boolean;
};
export type PatternBlock = StudyDeck & {
  type: "pattern";
  pattern: "stripes" | "dots" | "checks" | "gradient";
  colors: [string, string];
};
export type FileBundleBlock = StudyDeck & {
  type: "files";
  files: { name: string; content: string }[];
};
export type MemoryGameBlock = StudyDeck & {
  type: "memory-game";
  pairs: { first: string; second: string }[];
};
export type SpeechBlock = StudyDeck & { type: "speech"; script: string };
type WidgetItem = { label: string; detail?: string; value?: number };
export type LocalWidgetBlock = StudyDeck & { type: "widget" } & (
    | {
        mode: "checklist" | "tabs" | "accordion" | "metrics" | "progress" | "poll";
        items: WidgetItem[];
      }
    | { mode: "timer"; seconds: number }
    | { mode: "stopwatch" }
    | {
        mode: "calculator";
        inputs: Array<InteractiveField & { default: number }>;
        results: Array<{ label: string; tokens: (string | number)[]; unit?: string }>;
      }
  );
export function evaluateInteractiveCalculation(
  tokens: (string | number)[],
  values: Record<string, number>,
): number | null;
export type GraphicBlock = StudyDeck & {
  type: "graphic";
  width: number;
  height: number;
  layers: Array<{
    label: string;
    color?: string;
    marks: Array<
      { label?: string } & (
        | { kind: "path"; d: string; fill?: boolean }
        | { kind: "circle"; x: number; y: number; r: number }
        | { kind: "text"; x: number; y: number; text: string }
      )
    >;
  }>;
};
export type GalleryBlock = StudyDeck & {
  type: "gallery";
  mode: "grid" | "carousel" | "comparison";
  images: ResponsePicture[];
};
type ProgramExpression = (number | string)[];
type ProgramMark = {
  label: string;
  color?: string;
  when?: ProgramExpression;
  x: ProgramExpression;
  y: ProgramExpression;
} & (
  | { kind: "circle"; r: ProgramExpression }
  | { kind: "rectangle"; width: ProgramExpression; height: ProgramExpression }
  | { kind: "line"; endX: ProgramExpression; endY: ProgramExpression }
  | { kind: "plot" }
);
export type VisualProgramBlock = StudyDeck & {
  type: "program";
  width: number;
  height: number;
  variables: { id: string; value: number }[];
  inputs: (InteractiveField & { min: number; max: number; default: number })[];
  actions: {
    label: string;
    updates: Record<string, ProgramExpression>;
    key?: string;
    when?: ProgramExpression;
  }[];
  pointer?: { label: string; updates: Record<string, ProgramExpression> };
  marks: ProgramMark[];
  results: { label: string; tokens: ProgramExpression; unit?: string }[];
  tick?: { ms: number; updates: Record<string, ProgramExpression> };
  editable?: boolean;
  renderer?: "svg" | "canvas" | "webgl";
};
export type PersonalityBlock = StudyDeck & {
  type: "personality";
  profiles: { id: string; title: string; description: string }[];
  questions: { prompt: string; options: { label: string; profile: string }[] }[];
};
export type DashboardBlock = StudyDeck & {
  type: "dashboard";
  filter: { field: string; label: string };
  charts: import("../components/chat-chart-utils.ts").ChartSpec[];
};
export type CalendarBlock = StudyDeck & {
  type: "calendar";
  date: string;
  events: { date: string; title: string; detail?: string }[];
};
export type InteractiveBlock =
  | InteractiveForm
  | InteractiveTable
  | StudyBlock
  | SimulationBlock
  | DiagramBlock
  | ResponseMapBlock
  | PatternBlock
  | FileBundleBlock
  | MemoryGameBlock
  | SpeechBlock
  | LocalWidgetBlock
  | GraphicBlock
  | GalleryBlock
  | VisualProgramBlock
  | PersonalityBlock
  | DashboardBlock
  | CalendarBlock;
export type FormValue = string | number | boolean | string[] | number[];
export type FormValues = Record<string, FormValue>;
export type InteractiveSubmission = {
  values?: FormValues;
  action?: string;
  selected?: string[];
  other?: string;
};
export type InteractivePart =
  { kind: "text"; text: string } | { kind: "interactive"; block: InteractiveBlock; index: number };
export const FIELD_KINDS: InteractiveFieldKind[];
export function validateInteractiveBlock(value: unknown): InteractiveBlock | null;
export function initialFormValues(block: InteractiveForm): FormValues;
export function validateFormValues(
  block: InteractiveForm,
  values: FormValues,
): Record<string, string>;
export function formatSubmission(
  block: InteractiveBlock,
  submission: InteractiveSubmission,
): string;
export function splitInteractiveContent(value: string): InteractivePart[];
export const COMPACT_INTERACTIVE_UI_INSTRUCTIONS: string;
export const CUSTOM_GRAPHIC_INSTRUCTION: string;
export const INTERACTIVE_UI_INSTRUCTIONS: string;
export const INTELLIGENT_INTERFACE_NAME: "Intelligent Interface";
