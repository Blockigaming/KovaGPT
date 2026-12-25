export type DeveloperAgentToolObservation = {
  ordinal: number;
  type: "web_search";
  status: "in_progress" | "searching" | "completed" | "failed" | null;
};
export function developerAgentToolObservations(
  turn: unknown,
  output: unknown,
): DeveloperAgentToolObservation[];
