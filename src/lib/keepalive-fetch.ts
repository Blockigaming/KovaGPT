// Only for small background requests that can overlap a document reload.
// Preserve the caller's auth headers, credentials and abort signal.
export const keepaliveFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, keepalive: true });
