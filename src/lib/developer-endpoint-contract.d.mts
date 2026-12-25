export function developerEndpointContract(path: string): {
  method: string;
  contract: Record<string, unknown>;
  examples: Record<string, unknown>[];
}[];
