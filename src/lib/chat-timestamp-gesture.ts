const LOCK_DISTANCE = 10;
const AXIS_RATIO = 1.35;
const RELEASE_DELAY = 220;
const WHEEL_IDLE = 180;

function excludedTarget(root: HTMLElement, target: EventTarget | null) {
  if (!(target instanceof Element) || !root.contains(target)) return true;
  if (
    target.closest(
      "button, a, input, textarea, select, [contenteditable=true], [role=slider], [role=dialog], [role=menu], [data-chat-timestamp-ignore]",
    )
  ) {
    return true;
  }
  for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
    if (
      node instanceof HTMLElement &&
      node.scrollWidth > node.clientWidth + 1 &&
      /auto|scroll/.test(getComputedStyle(node).overflowX)
    ) {
      return true;
    }
  }
  const selection = root.ownerDocument.getSelection();
  return Boolean(selection && !selection.isCollapsed && root.contains(selection.anchorNode));
}

/** A transient visual gesture only. Never change the transcript's reading anchor or messages. */
export function installChatTimestampGesture(root: HTMLElement): () => void {
  const view = root.ownerDocument.defaultView;
  if (!view) return () => {};
  let touch: {
    id: number;
    x: number;
    y: number;
    axis: "pending" | "horizontal" | "vertical";
  } | null = null;
  let mode: "touch" | "wheel" | "keyboard" | null = null;
  let reveal = 0;
  let releaseTimer: number | undefined;
  let idleTimer: number | undefined;
  const lane = () => Math.min(112, Math.max(84, root.clientWidth * 0.4));

  function clearTimers() {
    view?.clearTimeout(releaseTimer);
    view?.clearTimeout(idleTimer);
  }

  function reset() {
    clearTimers();
    reveal = 0;
    mode = null;
    touch = null;
    root.removeAttribute("data-timestamps-active");
    root.removeAttribute("data-timestamps-dragging");
    root.style.removeProperty("--kova-timestamp-reveal");
    root.style.removeProperty("--kova-timestamp-lane");
  }

  function show(amount: number, source: NonNullable<typeof mode>) {
    clearTimers();
    const width = lane();
    reveal = Math.max(0, Math.min(width, amount));
    mode = source;
    root.style.setProperty("--kova-timestamp-lane", width + "px");
    root.style.setProperty("--kova-timestamp-reveal", reveal + "px");
    root.setAttribute("data-timestamps-active", "true");
    if (source === "keyboard") root.removeAttribute("data-timestamps-dragging");
    else root.setAttribute("data-timestamps-dragging", "true");
  }

  function release() {
    clearTimers();
    touch = null;
    if (!mode && !root.hasAttribute("data-timestamps-active")) return;
    mode = null;
    reveal = 0;
    root.removeAttribute("data-timestamps-dragging");
    root.style.setProperty("--kova-timestamp-reveal", "0px");
    releaseTimer = view?.setTimeout(reset, RELEASE_DELAY);
  }

  function touchStart(event: TouchEvent) {
    if (event.touches.length !== 1 || excludedTarget(root, event.target)) {
      release();
      return;
    }
    const point = event.touches[0];
    reset();
    touch = { id: point.identifier, x: point.clientX, y: point.clientY, axis: "pending" };
  }

  function touchMove(event: TouchEvent) {
    if (!touch) return;
    if (event.touches.length !== 1) {
      release();
      return;
    }
    const point = Array.from(event.touches).find((candidate) => candidate.identifier === touch?.id);
    if (!point) return;
    const dx = touch.x - point.clientX;
    const dy = Math.abs(touch.y - point.clientY);
    if (touch.axis === "pending") {
      if (Math.max(Math.abs(dx), dy) < LOCK_DISTANCE) return;
      if (dy > Math.abs(dx) || dx <= 0) {
        touch.axis = "vertical";
        return;
      }
      if (dx < dy * AXIS_RATIO) return;
      touch.axis = "horizontal";
    }
    if (touch.axis !== "horizontal") return;
    // The browser has committed to scrolling if this event is no longer cancelable.
    if (!event.cancelable) {
      release();
      return;
    }
    event.preventDefault();
    show(dx, "touch");
  }

  function wheel(event: WheelEvent) {
    if (mode === "touch") return;
    if (
      event.ctrlKey ||
      event.metaKey ||
      excludedTarget(root, event.target) ||
      Math.abs(event.deltaX) <= Math.abs(event.deltaY) * AXIS_RATIO
    ) {
      if (mode === "wheel") release();
      return;
    }
    if (event.deltaX <= 0 && mode !== "wheel") return;
    if (!event.cancelable && mode !== "wheel") return;
    if (event.cancelable) event.preventDefault();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientWidth : 1;
    show((mode === "wheel" ? reveal : 0) + event.deltaX * scale, "wheel");
    idleTimer = view?.setTimeout(release, WHEEL_IDLE);
  }

  function keyDown(event: KeyboardEvent) {
    if (event.target !== root) return;
    if (
      event.shiftKey &&
      event.key === "ArrowLeft" &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      event.preventDefault();
      show(lane(), "keyboard");
    } else if (
      mode === "keyboard" &&
      (event.key === "Escape" || (event.shiftKey && event.key === "ArrowRight"))
    ) {
      event.preventDefault();
      release();
    }
  }

  function blur() {
    if (mode === "keyboard") release();
  }

  root.addEventListener("touchstart", touchStart, { passive: true });
  root.addEventListener("touchmove", touchMove, { passive: false });
  root.addEventListener("touchend", release, { passive: true });
  root.addEventListener("touchcancel", release, { passive: true });
  root.addEventListener("wheel", wheel, { passive: false });
  root.addEventListener("keydown", keyDown);
  root.addEventListener("blur", blur);
  view.addEventListener("blur", reset);
  root.ownerDocument.addEventListener("visibilitychange", reset);
  return () => {
    root.removeEventListener("touchstart", touchStart);
    root.removeEventListener("touchmove", touchMove);
    root.removeEventListener("touchend", release);
    root.removeEventListener("touchcancel", release);
    root.removeEventListener("wheel", wheel);
    root.removeEventListener("keydown", keyDown);
    root.removeEventListener("blur", blur);
    view.removeEventListener("blur", reset);
    root.ownerDocument.removeEventListener("visibilitychange", reset);
    reset();
  };
}
