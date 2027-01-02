// Chrome 113 has AbortController but not AbortSignal.any. Keep cancellation
// scoped to this operation, including the first cancellation reason.
export function linkSyncSignals(first, second) {
  if (typeof AbortSignal.any === "function")
    return { signal: AbortSignal.any([first, second]), dispose() {} };

  const controller = new AbortController();
  const sources = [first, second];
  function dispose() {
    for (const source of sources) source.removeEventListener("abort", cancel);
  }
  function cancel(event) {
    dispose();
    controller.abort(event.target.reason);
  }
  const aborted = sources.find((source) => source.aborted);
  if (aborted) controller.abort(aborted.reason);
  else for (const source of sources) source.addEventListener("abort", cancel, { once: true });
  return { signal: controller.signal, dispose };
}
