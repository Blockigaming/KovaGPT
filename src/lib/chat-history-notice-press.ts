let pressedTranscript: HTMLElement | null = null;
let pendingPresentation: (() => void) | undefined;

/** Sync keeps running while its notice waits for the native interaction to finish. */
export function presentAfterTranscriptPress(present: () => void) {
  if (pressedTranscript) pendingPresentation = present;
  else present();
}

export function watchTranscriptControlPress(transcript: HTMLElement) {
  const window = transcript.ownerDocument.defaultView;
  if (!window) return;
  let pointerId: number | null = null;
  let releaseFrame = 0;
  const finish = () => {
    window.cancelAnimationFrame(releaseFrame);
    pointerId = null;
    if (pressedTranscript !== transcript) return;
    pressedTranscript = null;
    const present = pendingPresentation;
    pendingPresentation = undefined;
    present?.();
  };
  const press = (event: PointerEvent) => {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      !transcript.contains(
        event.target.closest(
          "button, summary, a[href], input, select, textarea, [role=button], [role=slider]",
        ),
      )
    )
      return;
    window.cancelAnimationFrame(releaseFrame);
    pointerId = event.pointerId;
    pressedTranscript = transcript;
  };
  const release = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    releaseFrame = window.requestAnimationFrame(finish);
  };
  transcript.addEventListener("pointerdown", press, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("blur", finish);
  return () => {
    transcript.removeEventListener("pointerdown", press, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
    window.removeEventListener("blur", finish);
    finish();
  };
}
