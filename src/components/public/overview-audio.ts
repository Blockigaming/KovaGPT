// The static host can answer Range with a full 200 response. A local object
// URL gives the native player a seekable source without changing other media.
export function attachOverviewAudio(audio: HTMLAudioElement | null) {
  const panel = audio?.closest("details");
  if (!audio || !panel) return;
  const controller = new AbortController();
  const source = audio.src;
  if (new URL(source).origin !== window.location.origin) return;
  let url: string | undefined;
  let pending = false;
  async function prepare() {
    if (!audio || !panel?.open || pending || url || !audio.paused) return;
    pending = true;
    try {
      const response = await fetch(source, { signal: controller.signal, redirect: "error" });
      if (!response.ok) return;
      const file = await response.blob();
      if (controller.signal.aborted || !file.size || !audio.paused || audio.currentTime !== 0)
        return;
      url = URL.createObjectURL(file);
      audio.src = url;
    } catch {
      // The original same-origin source remains usable if preloading fails.
    } finally {
      pending = false;
    }
  }
  const toggle = () => {
    if (panel.open) void prepare();
    else audio.pause();
  };
  panel.addEventListener("toggle", toggle);
  void prepare();
  return () => {
    controller.abort();
    panel.removeEventListener("toggle", toggle);
    audio.pause();
    if (url) {
      audio.src = source;
      URL.revokeObjectURL(url);
    }
  };
}
