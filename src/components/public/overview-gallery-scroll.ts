/** Progressive enhancement: native vertical scroll drives a sticky horizontal rail. */
export function connectOverviewGallery(chapter: HTMLElement, rail: HTMLElement) {
  const panel = chapter.querySelector<HTMLElement>(".overview-gallery-panel")!;
  const header = chapter
    .closest("[data-public-shell]")
    ?.querySelector<HTMLElement>(".kova-public-header");
  const media = window.matchMedia(
    "(min-width: 1024px) and (min-height: 720px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
  );
  let frame = 0;
  let travel = 0;
  let top = 0;
  let expectedLeft = rail.scrollLeft;
  let lastY = window.scrollY;
  const start = () =>
    chapter.getBoundingClientRect().top +
    window.scrollY +
    parseFloat(getComputedStyle(chapter).paddingTop) -
    top;
  const pinned = () => chapter.dataset.galleryScroll === "pinned";
  const inRange = () =>
    pinned() && window.scrollY >= start() - 2 && window.scrollY <= start() + travel + 2;
  const clamp = (value: number) => Math.max(0, Math.min(travel, value));
  function sync() {
    frame = 0;
    const y = window.scrollY;
    if (pinned()) {
      const from = start();
      // Update on either side when a scroll crosses the pinned segment, but
      // leave manually chosen chapters alone when browsing outside the segment.
      if (
        (y >= from && y <= from + travel) ||
        (lastY < from && y > from + travel) ||
        (lastY > from + travel && y < from) ||
        (lastY >= from && lastY <= from + travel)
      ) {
        expectedLeft = clamp(y - from);
        if (Math.abs(rail.scrollLeft - expectedLeft) > 1) rail.scrollLeft = expectedLeft;
      }
    }
    lastY = y;
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(sync);
  };
  function measure() {
    const previousStart = start();
    const wasInRange = inRange();
    const expanded = rail.querySelector<HTMLDetailsElement>(".overview-demo-disclosure[open]");
    const available = window.innerHeight - (header?.getBoundingClientRect().height ?? 64) - 32;
    top = window.innerHeight - available - 16;
    travel = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const canPin = media.matches && travel > 1 && panel.offsetHeight <= available && !expanded;
    if (canPin) {
      chapter.dataset.galleryScroll = "pinned";
      chapter.style.setProperty("--gallery-travel", `${travel}px`);
      chapter.style.setProperty("--gallery-top", `${top}px`);
    } else {
      delete chapter.dataset.galleryScroll;
      chapter.style.removeProperty("--gallery-travel");
      chapter.style.removeProperty("--gallery-top");
      if (wasInRange && expanded) {
        window.scrollTo({ top: previousStart, behavior: "instant" });
        expanded
          .querySelector("summary")
          ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      }
    }
    schedule();
  }
  function moveTo(left: number) {
    if (!inRange()) return false;
    expectedLeft = clamp(left);
    rail.scrollLeft = expectedLeft;
    window.scrollTo({ top: start() + expectedLeft, behavior: "instant" });
    lastY = window.scrollY;
    return true;
  }
  function onRailScroll() {
    if (inRange() && Math.abs(rail.scrollLeft - expectedLeft) > 2) {
      // Native trackpad, scrollbar and keyboard navigation remain usable.
      moveTo(rail.scrollLeft);
    }
  }
  // Pinning changes the chapter height and therefore the observed page.
  // Apply those writes after this resize delivery, at most once per frame.
  let measureFrame = 0;
  const observer = new ResizeObserver(() => {
    if (!measureFrame) {
      measureFrame = requestAnimationFrame(() => {
        measureFrame = 0;
        measure();
      });
    }
  });
  observer.observe(panel);
  observer.observe(rail);
  if (header) observer.observe(header);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", measure, { passive: true });
  rail.addEventListener("scroll", onRailScroll, { passive: true });
  rail.addEventListener("toggle", measure, true);
  media.addEventListener("change", measure);
  measure();
  return {
    moveTo,
    dispose() {
      observer.disconnect();
      if (measureFrame) cancelAnimationFrame(measureFrame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      rail.removeEventListener("scroll", onRailScroll);
      rail.removeEventListener("toggle", measure, true);
      media.removeEventListener("change", measure);
      if (frame) cancelAnimationFrame(frame);
      delete chapter.dataset.galleryScroll;
      chapter.style.removeProperty("--gallery-travel");
      chapter.style.removeProperty("--gallery-top");
    },
  };
}
