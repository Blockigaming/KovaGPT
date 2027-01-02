import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import { SceneArt } from "./ModelScenes";
import { posters } from "./OpeningPosters";
import { Experiment } from "./StoryExperiments";

type Beat = [title: string, detail: string, value: string, unit: string];
const films: Record<
  ConsumerModelId,
  { chapter: string; scenes: [Beat, Beat, Beat]; answer: string; close: string }
> = {
  "kova-xenon-6.2": {
    chapter: "Orbital telemetry",
    scenes: [
      [
        "Two passes over Earth",
        "The spacecraft sent 80 packets on each pass. The ground archive holds all 80 from the first pass and just 60 from the second.",
        "60 of 80",
        "Archived on pass two",
      ],
      [
        "Trace a single packet",
        "Packet 041 is missing from the archive. If 041 appears in the receiver log, it reached Earth and went missing on the ground.",
        "041",
        "Sequence ID",
      ],
      [
        "Replay the downlink",
        "Run the same receiver log through both versions of the decoder. Compare the missing packet numbers to see exactly where the results diverge.",
        "20",
        "IDs to check",
      ],
    ],
    answer:
      "Look for all 20 missing packets in the receiver log, then trace each one through decoding and storage before the next orbit.",
    close: "A signal leaves a trail.",
  },
  "kova-xenon-6.1": {
    chapter: "Remote operations",
    scenes: [
      [
        "The optimistic plan",
        "The full update takes 28 minutes, leaving seven. Restoring the old software takes 22 minutes alone, and the team needs five minutes to check the readings.",
        "−20",
        "Minutes short · full update",
      ],
      [
        "A narrower route",
        "Updating in two stages takes 19 minutes, with 14 more for recovery. That leaves two minutes to watch the instruments, three short of the minimum.",
        "−3",
        "Minutes short · two stages",
      ],
      [
        "One instrument first",
        "Try one sensor first. Allow twelve minutes to install, five to watch the readings and eight to reverse the update if anything looks wrong.",
        "+10",
        "Minutes spare · one sensor",
      ],
    ],
    answer:
      "Check the sensor at minute 17. That leaves ten minutes for a second look before the last chance to start recovery at minute 27.",
    close: "Leave room for the return.",
  },
  "kova-xenon-5": {
    chapter: "Performance analysis",
    scenes: [
      [
        "A quicker split",
        "Half the requests now finish within 140 milliseconds, down from 180. That 40-millisecond improvement tells the team little about the longest waits.",
        "−40",
        "ms · median",
      ],
      [
        "The last five percent",
        "Look at how long it takes 95 of every 100 requests to finish. That wait jumped from 620 to 890 milliseconds.",
        "+270",
        "ms · 95th percentile",
      ],
      [
        "Run the same lap",
        "Replay the same lap with identical traffic on both versions. Time the first load separately to see whether the delay disappears on later refreshes.",
        "890",
        "ms · new p95",
      ],
    ],
    answer:
      "Match requests by route and traffic across both laps. Ask Xenon to check whether the delay depends on what the dashboard has already loaded.",
    close: "Stay for the last lap.",
  },
  "kova-xenon-4.6": {
    chapter: "Manufacturing",
    scenes: [
      [
        "Cut",
        "The cutter turns out 120 housings an hour, enough for 480 in a shift. The order calls for just 90 an hour.",
        "120",
        "Cut per hour",
      ],
      [
        "Fit",
        "The gripper fits bearings into 70 housings an hour. Even with parts ready at the start, it can finish only 280 by the deadline.",
        "70",
        "Fitted per hour",
      ],
      [
        "Pack",
        "The crew can pack 100 parts an hour. Try moving a second operator to fitting and count how many boxes leave during a short trial.",
        "100",
        "Packed per hour",
      ],
    ],
    answer:
      "Time a trial batch at both stations. Fitting and packing each need at least 90 parts an hour, plus room for startup delays.",
    close: "Count what leaves the factory.",
  },
  "kova-neon-4.6": {
    chapter: "Audience research",
    scenes: [
      [
        "The room",
        "Seventy people voted after rehearsal. Thirty chose electric, thirty chose acoustic and ten wanted the show to end on the last song.",
        "30 : 30",
        "Electric vs acoustic",
      ],
      [
        "From the floor",
        "Of the 40 people in the audience, 24 chose acoustic, 12 wanted electric and four would have skipped the encore altogether.",
        "60%",
        "Audience · acoustic",
      ],
      [
        "From the stage",
        "Eighteen of the 30 musicians picked electric, six preferred acoustic and six wanted to stop. Both groups have a clear favorite, and they disagree.",
        "60%",
        "Musicians · electric",
      ],
    ],
    answer:
      "Ask each group separately, “Which moment from the show would you take home?” Let people choose a song already in the set.",
    close: "Leave the last song open.",
  },
  "kova-neon-4.5": {
    chapter: "Documentary editing",
    scenes: [
      [
        "Open on a breath",
        "Let the whale surface before the narrator speaks. Trim the 240 words about reaching the dive site to 90, keeping the location and date.",
        "−150",
        "Opening words",
      ],
      [
        "Keep the observation",
        "The diver saw a smaller whale beside the adult. Give the field notes 80 more words to describe what happened and leave their relationship open.",
        "+80",
        "Words for evidence",
      ],
      [
        "Fade to water",
        "Cut the 50 words that repeat the opening and let the whale’s next breath close the film. Read the remaining 560 words against the footage.",
        "560",
        "Words in the cut",
      ],
    ],
    answer:
      "“The smaller whale surfaced beside the adult three times.” Keep that count only if the dive log confirms all three sightings.",
    close: "Leave the last breath unspoken.",
  },
  "kova-argon-4.6": {
    chapter: "Everyday planning",
    scenes: [
      [
        "Start the clock",
        "Thirty minutes to read, thirty to solve problems and twenty to check your work. The bus would pull away with twenty minutes still to go.",
        "80:00",
        "First plan",
      ],
      [
        "Hold the middle",
        "Keep the full half hour for problems and read only the definitions and examples they use. That saves ten minutes, with ten still to find.",
        "70:00",
        "After trimming the reading",
      ],
      [
        "Finish on time",
        "Spend the last ten minutes on the two mistakes you find hardest to explain. You still get all thirty minutes to solve problems.",
        "60:00",
        "Ready for the bus",
      ],
    ],
    answer:
      "Give each mistake five minutes. Try again with the book closed, then mark the exact step you want to ask about in class.",
    close: "Close the book. Hit the track.",
  },
  "kova-argon-4.5": {
    chapter: "Everyday calculations",
    scenes: [
      [
        "The original",
        "The recipe for four calls for 200 grams of flour, 160 grams of orange juice and 40 grams of butter. Each serving needs ten grams of butter.",
        "4",
        "Original servings",
      ],
      [
        "Six at the table",
        "Multiply by one and a half for six guests. You need 300 grams of flour, 240 of juice and 60 of butter, but the scale stops at 50.",
        "6",
        "Guests",
      ],
      [
        "A smaller slice",
        "Fifty grams of butter makes five full portions. Multiply the recipe by 1.25 for 250 grams of flour and 200 grams of juice, then cut six slices.",
        "5",
        "Full portions available",
      ],
    ],
    answer:
      "Each slice is five sixths of a full serving. Scale the remaining ingredients for five portions and check the suggested pan size.",
    close: "Save a slice for everyone.",
  },
};

export function StorySignature({ id, effort = 5 }: { id: ConsumerModelId; effort?: number }) {
  return (
    <svg className="film-signature" aria-hidden="true" viewBox="0 0 176 48" fill="currentColor">
      {Array.from({ length: 6 }, (_, i) => (
        <g key={i} data-active={i <= effort}>
          {id.includes("neon") ? (
            <ellipse cx={14 + i * 29} cy="24" rx="12" ry={6 + i * 3.4} />
          ) : id.includes("argon") ? (
            <path d={`M${i * 26} 44l16 -40h18l-16 40Z`} />
          ) : (
            <rect x={3 + i * 29} y={36 - i * 6} width="24" height={9 + i * 6} rx="2" />
          )}
        </g>
      ))}
    </svg>
  );
}

function jump(el: Element | null, block: ScrollLogicalPosition = "start") {
  el?.scrollIntoView({
    block,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export function StoryRail({ children }: { children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(0);
  useEffect(() => {
    const rail = nav.current!;
    const root = rail.closest("article")!;
    const parts = Array.from(root.querySelectorAll<HTMLElement>("[data-film-chapter]"));
    let frame = 0;
    function position() {
      frame = 0;
      const bounds = root.getBoundingClientRect();
      rail.toggleAttribute("data-cover", bounds.top > -parts[0].clientHeight + rail.clientHeight);
      let active = 0;
      parts.forEach((part, index) => {
        const rect = part.getBoundingClientRect();
        if (rect.top <= window.innerHeight * 0.49) active = index;
        if (rect.bottom >= 0 && rect.top <= window.innerHeight) {
          const f = (window.innerHeight - rect.top) / (window.innerHeight + rect.height);
          part.style.setProperty("--film-pass", String(f));
        }
      });
      setChapter(active);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(position);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-lit", "true");
          reveal.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -5% 0px" },
    );
    root
      .querySelectorAll("[data-reveal], .story-row, .story-plans>div, .models-config-content")
      .forEach((e) => reveal.observe(e));
    position();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
      reveal.disconnect();
    };
  }, []);
  return (
    <nav className="film-rail" aria-label="Article navigation" ref={nav}>
      {children}
      <div className="film-chapters">
        {["Overview", "In practice", "Data", "Takeaway", "Settings", "More"].map((label, i) => (
          <button
            key={label}
            type="button"
            aria-current={chapter === i ? "step" : undefined}
            onClick={() =>
              jump(nav.current!.closest("article")!.querySelectorAll("[data-film-chapter]")[i])
            }
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function StorySequence({
  id,
  title,
  intro,
}: {
  id: ConsumerModelId;
  title: string;
  intro: string;
}) {
  const film = films[id];
  const [step, setStep] = useState(0);
  const reel = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  function choose(index: number) {
    const root = reel.current;
    if (!root) return;
    if (window.matchMedia("(max-width:760px)").matches) {
      setStep(index);
      // Leave the reader in control of the vertical position on touch.
      const rect = root.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight) jump(root, "center");
      return;
    }
    const rect = root.querySelectorAll(".film-beat")[index].getBoundingClientRect();
    window.scrollTo({
      top:
        scrollY + rect.top + Math.min(rect.height * 0.5, innerHeight * 0.24) - innerHeight * 0.49,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  useEffect(() => {
    const root = reel.current!;
    const pages = Array.from(root.querySelectorAll<HTMLElement>(".film-beat"));
    const art = root.querySelector<HTMLElement>(".film-stage")!;
    let frame = 0;
    function paint() {
      frame = 0;
      const h = window.innerHeight;
      const box = root.getBoundingClientRect();
      if (box.top > h || box.bottom < 0) return;
      if (window.matchMedia("(max-width: 760px)").matches) return;
      const mid = h * 0.52;
      let i = 0;
      for (const [index, page] of pages.entries()) {
        if (page.getBoundingClientRect().top <= mid) i = index;
      }
      setStep(i);
      const progress = Math.min(1, Math.max(0, (h * 0.5 - box.top) / box.height));
      art.style.setProperty("--film-roll", String(progress));
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    paint();
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  return (
    <section className="film-sequence" data-film-chapter="">
      <header className="film-intro" data-reveal="">
        <p className="film-kicker">{film.chapter} · Example</p>
        <h2>{title}</h2>
        <p>{intro}</p>
      </header>
      <div
        className="film-reel"
        ref={reel}
        data-scene={step}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          origin.current =
            event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchCancel={() => {
          origin.current = null;
        }}
        onTouchEnd={(event) => {
          const start = origin.current;
          origin.current = null;
          if (!start || !window.matchMedia("(max-width:760px)").matches) return;
          const touch = event.changedTouches[0],
            dx = touch.clientX - start.x;
          if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(touch.clientY - start.y)) {
            choose(Math.max(0, Math.min(2, step + (dx < 0 ? 1 : -1))));
          }
        }}
      >
        <figure className="film-stage" data-reveal="">
          <SceneArt id={id} shot={1} />
          <div className="film-visual" key={step} aria-hidden="true">
            <b>{film.scenes[step][2]}</b>
            <span>{film.scenes[step][3]}</span>
          </div>
          <div className="film-scrub" role="group" aria-label="Story scenes">
            {film.scenes.map(([name], i) => (
              <button
                type="button"
                aria-label={name}
                title={name}
                key={name}
                aria-pressed={i === step}
                onClick={() => choose(i)}
              >
                <span aria-hidden="true">0{i + 1}</span>
              </button>
            ))}
          </div>
        </figure>
        <div className="film-script" aria-live="polite" aria-atomic="true">
          {film.scenes.map(([name, detail], i) => (
            <section className="film-beat" data-focus={step === i} key={name}>
              <span className="film-kicker">Scene {i + 1} of 3</span>
              <h2>{name}</h2>
              <p>{detail}</p>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}

export function StoryResult({
  id,
  question,
  children,
}: {
  id: ConsumerModelId;
  question: string;
  children: ReactNode;
}) {
  const film = films[id];
  return (
    <>
      <section className="film-evidence" data-film-chapter="">
        {children}
      </section>
      <section className="film-verdict" data-film-chapter="">
        <SceneArt id={id} shot={2} />
        <div className="film-endcopy" data-reveal="">
          <h2>{question}</h2>
          <p>{film.answer}</p>
          <Experiment id={id} />
        </div>
      </section>
    </>
  );
}

export function StoryClose({ id, children }: { id: ConsumerModelId; children: ReactNode }) {
  return (
    <footer className="film-close" data-film-chapter="">
      <div className="film-final" data-reveal="">
        <img alt="" className="film-signature" loading="lazy" src={posters[id]} />
        <div data-reveal="">
          <p className="film-kicker">{films[id].chapter}</p>
          <h2>{films[id].close}</h2>
          <button type="button" onClick={(e) => jump(e.currentTarget.closest("article"))}>
            Back to the beginning
          </button>
        </div>
      </div>
      {children}
    </footer>
  );
}
