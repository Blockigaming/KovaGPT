export function fetchBreachRange(
  prefix: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<string>;
