const HELD_PROPERTIES = [
  "height",
  "min-height",
  "max-height",
  "box-sizing",
  "overflow-x",
  "overflow-y",
  "flex-shrink",
] as const;

/** Keep asynchronous notices from moving a control between press and activation. */
export function createChatNoticeLayoutController(frame: HTMLElement) {
  const document = frame.ownerDocument;
  const window = document.defaultView;
  const main = frame.closest("main");
  if (!window || !main) return { dispose() {} };

  let disposed = false;
  let pointerId: number | null = null;
  let releaseTask: number | null = null;
  let releaseVersion = 0;
  let previousStyles: { property: string; value: string; priority: string }[] | null = null;

  function cancelRelease() {
    releaseVersion++;
    if (releaseTask !== null) window!.clearTimeout(releaseTask);
    releaseTask = null;
  }

  function restore() {
    cancelRelease();
    pointerId = null;
    if (!previousStyles) return;
    for (const { property, value, priority } of previousStyles) {
      if (value) frame.style.setProperty(property, value, priority);
      else frame.style.removeProperty(property);
    }
    previousStyles = null;
  }

  function onPointerDown(event: PointerEvent) {
    if (disposed || !event.isPrimary || event.button !== 0 || pointerId !== null) return;
    cancelRelease();
    pointerId = event.pointerId;
    // A new press can arrive before the preceding release task. Keep its original
    // style snapshot and the already-held geometry until this press also finishes.
    if (previousStyles) return;
    const height = `${frame.getBoundingClientRect().height}px`;
    previousStyles = HELD_PROPERTIES.map((property) => ({
      property,
      value: frame.style.getPropertyValue(property),
      priority: frame.style.getPropertyPriority(property),
    }));
    for (const property of ["height", "min-height", "max-height"])
      frame.style.setProperty(property, height, "important");
    frame.style.setProperty("box-sizing", "border-box", "important");
    frame.style.setProperty("overflow-x", "hidden", "important");
    frame.style.setProperty("overflow-y", "hidden", "important");
    frame.style.setProperty("flex-shrink", "0", "important");
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    const version = ++releaseVersion;
    // Native click activation follows pointerup in this input task. A microtask
    // or a synchronous release could move the summary before that activation.
    releaseTask = window!.setTimeout(() => {
      if (!disposed && version === releaseVersion && pointerId === null) restore();
    }, 0);
  }

  function onPointerCancel(event: PointerEvent) {
    if (event.pointerId === pointerId) restore();
  }

  function onPointerLeave(event: PointerEvent) {
    if (event.target === main && event.pointerId === pointerId) restore();
  }

  function onPointerOut(event: PointerEvent) {
    if (event.relatedTarget === null && event.pointerId === pointerId) restore();
  }

  function onVisibilityChange() {
    if (document.visibilityState === "hidden") restore();
  }

  // Listen outside the frame because the pressed control is usually below it.
  // Capture the press before a React handler can insert or remove notice content.
  main.addEventListener("pointerdown", onPointerDown, true);
  main.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", onPointerCancel, true);
  window.addEventListener("pointerout", onPointerOut, true);
  window.addEventListener("blur", restore);
  window.addEventListener("pagehide", restore);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      restore();
      main.removeEventListener("pointerdown", onPointerDown, true);
      main.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerCancel, true);
      window.removeEventListener("pointerout", onPointerOut, true);
      window.removeEventListener("blur", restore);
      window.removeEventListener("pagehide", restore);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
