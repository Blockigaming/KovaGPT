/** Transfer keyboard focus only while a just-opened sidebar is becoming interactive. */
export function focusReopenedSidebar(
  trigger?: HTMLElement,
  getTarget = () =>
    document.querySelector<HTMLElement>('#kova-primary-navigation [aria-label="Collapse sidebar"]'),
) {
  const deadline = performance.now() + 500;
  let attempts = 0;
  let verifyAfterPaint = true;
  let frame: number | null = null;
  let cancelled = false;
  const neutral = (element: Element | null) =>
    !element || element === document.body || element === document.documentElement;

  function cancel() {
    cancelled = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    document.removeEventListener("pointerdown", cancel, true);
    document.removeEventListener("keydown", cancel, true);
    document.removeEventListener("focusin", focusMoved, true);
  }

  function focusMoved(event: FocusEvent) {
    const target = event.target;
    if (
      target instanceof Element &&
      !neutral(target) &&
      target !== trigger &&
      target !== getTarget()
    )
      cancel();
  }

  function focus() {
    frame = null;
    if (cancelled) return;
    const active = document.activeElement;
    const expired = performance.now() >= deadline || attempts >= 60;
    if (expired || (!neutral(active) && active !== trigger)) {
      cancel();
      return;
    }
    attempts += 1;
    const target = getTarget();
    if (
      target?.isConnected &&
      !target.closest("[inert]") &&
      target.getClientRects().length > 0 &&
      getComputedStyle(target).visibility === "visible"
    ) {
      target.focus({ preventScroll: true });
      if (document.activeElement === target) {
        // WebKit can drop focus when it finishes making the former rail inert.
        // Verify the handoff once, while still respecting new user input.
        if (!cancelled && verifyAfterPaint && trigger?.closest("[inert]")) {
          verifyAfterPaint = false;
          frame = requestAnimationFrame(focus);
        } else cancel();
        return;
      }
    }
    if (!cancelled) frame = requestAnimationFrame(focus);
  }

  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("keydown", cancel, true);
  document.addEventListener("focusin", focusMoved, true);
  // The layout effect runs after the visible control is mounted. Try now so
  // native keyboard activation does not depend on the next WebKit paint.
  // If the control is still inert or hidden, the bounded frame loop takes over.
  focus();
  return cancel;
}
