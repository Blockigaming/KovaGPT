// Progressive enhancement for the public Features page. All routes and native
// example controls remain available without these effects.
export function installFeatureMotion(root: HTMLElement) {
  const cleanups: (() => void)[] = [];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const paused = () =>
    reduced.matches || !!root.querySelector<HTMLInputElement>(".feature-motion input")?.checked;
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    name: K,
    handler: (event: HTMLElementEventMap[K]) => void,
  ) => {
    target.addEventListener(name, handler);
    cleanups.push(() => target.removeEventListener(name, handler));
  };
  const stage = root.querySelector<HTMLElement>(".feature-stage");
  const modes = Array.from(root.querySelectorAll<HTMLInputElement>('input[name="feature-mode"]'));
  const prev = root.querySelector<HTMLButtonElement>("[data-scene-prev]");
  const next = root.querySelector<HTMLButtonElement>("[data-scene-next]");
  const counter = root.querySelector<HTMLElement>("[data-scene-counter]");
  let current = Math.max(0, modes.findIndex((mode) => mode.checked));
  function syncScene() {
    const index = Math.max(0, modes.findIndex((mode) => mode.checked));
    if (stage) stage.dataset.sceneDirection = index < current ? "back" : "forward";
    current = index;
    if (prev) prev.disabled = current === 0;
    if (next) next.disabled = current === modes.length - 1;
    if (counter) counter.textContent = `${current + 1} / ${modes.length}`;
  }
  const moveScene = (direction: number) => modes[current + direction]?.click();
  modes.forEach((mode) => listen(mode, "change", syncScene));
  if (prev) listen(prev, "click", () => moveScene(-1));
  if (next) listen(next, "click", () => moveScene(1));
  syncScene();
  if (stage) {
    let start: { id: number; x: number; y: number } | undefined;
    listen(stage, "pointerdown", (event) => {
      if (
        event.pointerType !== "touch" ||
        (event.target as Element).closest("a,button,input,label,summary")
      )
        return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    listen(stage, "pointerup", (event) => {
      if (start?.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      start = undefined;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) moveScene(dx < 0 ? 1 : -1);
    });
    listen(stage, "pointercancel", () => {
      start = undefined;
    });
  }
  for (const section of root.querySelectorAll<HTMLElement>("[data-feature-rail]")) {
    const track = section.querySelector<HTMLElement>("[data-rail-track]");
    const left = section.querySelector<HTMLButtonElement>("[data-rail-prev]");
    const right = section.querySelector<HTMLButtonElement>("[data-rail-next]");
    const progress = section.querySelector<HTMLInputElement>("[data-rail-progress]");
    if (!track || !left || !right || !progress) continue;
    const max = () => Math.max(0, track.scrollWidth - track.clientWidth);
    const sync = () => {
      const limit = max();
      const x = Math.max(0, track.scrollLeft);
      left.disabled = x <= 2;
      right.disabled = x >= limit - 2;
      progress.disabled = limit <= 2;
      progress.value = String(limit > 0 ? Math.round((x / limit) * 100) : 0);
    };
    const move = (direction: number) => {
      const step = Math.max(
        1,
        (track.firstElementChild?.getBoundingClientRect().width ?? track.clientWidth) + 16,
      );
      track.scrollBy({ left: step * direction, behavior: paused() ? "instant" : "smooth" });
    };
    listen(left, "click", () => move(-1));
    listen(right, "click", () => move(1));
    listen(progress, "input", () =>
      track.scrollTo({ left: (max() * Number(progress.value)) / 100, behavior: "instant" }),
    );
    listen(track, "scroll", sync);
    listen(track, "keydown", (event) => {
      if (event.target !== track || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;
      event.preventDefault();
      if (event.key === "Home" || event.key === "End") {
        track.scrollTo({ left: event.key === "Home" ? 0 : max(), behavior: "instant" });
      } else {
        move(event.key === "ArrowRight" ? 1 : -1);
      }
    });
    const resize = new ResizeObserver(sync);
    resize.observe(track);
    cleanups.push(() => resize.disconnect());
    sync();
  }
  const compare = root.querySelector<HTMLInputElement>("[data-compare-control]");
  if (compare) {
    const visual = root.querySelector<HTMLElement>(".feature-compare");
    const syncCompare = () => visual?.style.setProperty("--compare", `${compare.value}%`);
    listen(compare, "input", syncCompare);
    if (visual) {
      let dragging = false;
      const update = (event: PointerEvent) => {
        const box = visual.getBoundingClientRect();
        const value = Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100));
        compare.value = String(Math.round(value));
        syncCompare();
      };
      listen(visual, "pointerdown", (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        dragging = true;
        visual.setPointerCapture(event.pointerId);
        update(event);
      });
      listen(visual, "pointermove", (event) => {
        if (dragging && event.isPrimary) update(event);
      });
      listen(visual, "lostpointercapture", () => {
        dragging = false;
      });
    }
  }
  const plan = root.querySelector<HTMLInputElement>("[data-plan-control]");
  if (plan) {
    listen(plan, "input", () => {
      const daily = Number(plan.value);
      const count = root.querySelector<HTMLElement>("[data-plan-daily]");
      const total = root.querySelector<HTMLElement>("[data-plan-total]");
      if (count) count.textContent = String(daily);
      if (total) total.textContent = String(daily * 7);
      root
        .querySelector<HTMLElement>(".feature-plan-visual")
        ?.style.setProperty("--plan-height", `${(daily / 30) * 100}%`);
    });
  }
  const tones: Record<string, string> = {
    friendly:
      "Join us on Saturday for a creative afternoon at the community garden. Bring a friend and your ideas.",
    concise: "Community garden day is Saturday. Bring a friend and an idea.",
    formal:
      "You are invited to a community garden event on Saturday. Guests are welcome to share ideas and participate.",
  };
  const toneButtons = root.querySelectorAll<HTMLButtonElement>("[data-tone]");
  for (const button of toneButtons) {
    listen(button, "click", () => {
      const result = root.querySelector<HTMLElement>("[data-writing-result]");
      const copy = tones[button.dataset.tone ?? ""];
      if (!result || !copy) return;
      toneButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      result.textContent = copy;
    });
  }
  if ("IntersectionObserver" in window) {
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (!paused()) (entry.target as HTMLElement).dataset.featureEntered = "true";
          reveal.unobserve(entry.target);
        }
      },
      { threshold: 0.12 },
    );
    root
      .querySelectorAll(
        ".about-statement, .feature-spotlight, .feature-experiment, .feature-group, .about-structure",
      )
      .forEach((node) => reveal.observe(node));
    cleanups.push(() => reveal.disconnect());
  }
  return () => cleanups.reverse().forEach((cleanup) => cleanup());
}
