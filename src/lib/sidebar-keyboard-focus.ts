/** Transfer keyboard focus only while a just-opened sidebar is becoming interactive. */
export function focusReopenedSidebar(
  trigger?: HTMLElement,
  getTarget = () =>
    document.querySelector<HTMLElement>('#kova-primary-navigation [aria-label="Collapse sidebar"]'),
) {
  const deadline = performance.now() + 500;
  let attempts = 0;
  let frame: number | null = null;
  let expiry: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;
  const neutral = (element: Element | null) =>
    !element || element === document.body || element === document.documentElement;

  function cancel() {
    cancelled = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (expiry !== null) clearTimeout(expiry);
    expiry = null;
    document.removeEventListener("pointerdown", cancel, true);
    document.removeEventListener("keydown", cancel, true);
    document.removeEventListener("focusin", focusMoved, true);
    document.removeEventListener("focusout", focusLost, true);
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

  function focusLost(event: FocusEvent) {
    // WebKit can discard the successful handoff after the native activation's
    // keyup. Only recover the destination's lost focus, never a new owner.
    if (!cancelled && event.target === getTarget() && frame === null)
      frame = requestAnimationFrame(focus);
  }

  function focus() {
    frame = null;
    if (cancelled) return;
    const active = document.activeElement;
    const target = getTarget();
    const expired = performance.now() >= deadline || attempts >= 60;
    if (expired || (!neutral(active) && active !== trigger && active !== target)) {
      cancel();
      return;
    }
    if (target && active === target) return;
    attempts += 1;
    if (
      target?.isConnected &&
      !target.closest("[inert]") &&
      target.getClientRects().length > 0 &&
      getComputedStyle(target).visibility === "visible"
    ) {
      target.focus({ preventScroll: true });
      // Keep the bounded focusout listener alive even after immediate success.
      if (document.activeElement === target) return;
    }
    if (!cancelled && frame === null) frame = requestAnimationFrame(focus);
  }

  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("keydown", cancel, true);
  document.addEventListener("focusin", focusMoved, true);
  document.addEventListener("focusout", focusLost, true);
  expiry = setTimeout(cancel, 500);
  // The layout effect runs after the visible control is mounted. Try now so
  // native keyboard activation does not depend on the next WebKit paint.
  // If the control is still inert or hidden, the bounded frame loop takes over.
  focus();
  return cancel;
}
