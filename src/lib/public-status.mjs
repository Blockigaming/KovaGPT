/** Only verifies the public application's liveness, not upstream providers. */
export async function checkApplicationHealth(fetcher, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 10000);
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });

  const result = (state, detail) => ({
    state,
    detail,
    checkedAt: new Date().toISOString(),
  });

  try {
    const response = await fetcher("/api/health", {
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return result("unverified", "The health endpoint returned HTTP " + response.status + ".");
    }
    const payload = await response.json();
    if (
      payload?.ok !== true ||
      payload?.status !== "ok" ||
      payload?.app !== "KovaGPT" ||
      payload?.service !== "kovagpt-web"
    ) {
      return result("unverified", "The endpoint did not return a recognized health response.");
    }
    return result("responding", "The application server returned a valid health response.");
  } catch {
    return result("unverified", "The health endpoint could not be reached or verified.");
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}
