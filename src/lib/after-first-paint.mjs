// Give the browser one paint opportunity before starting secondary work.
// The bounded fallback also handles throttled/background tabs. Cancellation
// prevents a stale owner or an unmounted screen from starting work later.
export function afterFirstPaint(host, run, fallbackMs = 250) {
  let finished = false;
  let frame = 0;
  let timer = 0;
  const cancel = () => {
    finished = true;
    host.cancelAnimationFrame(frame);
    host.clearTimeout(timer);
  };
  const finish = () => {
    if (finished) return;
    cancel();
    run();
  };
  timer = host.setTimeout(finish, fallbackMs);
  frame = host.requestAnimationFrame(() => {
    if (!finished) frame = host.requestAnimationFrame(finish);
  });
  return cancel;
}
