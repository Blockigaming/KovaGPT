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
        "The spacecraft reports sending 80 packets on each pass. The ground archive has 80 for the first and 60 for the second. A gap in the archive could mean a radio dropout, a decoding error, or a perfectly good packet discarded later.",
        "60 of 80",
        "Archived on pass two",
      ],
      [
        "Trace a single packet",
        "Ask Xenon to line up sequence numbers across the transmitter, receiver and archive. Suppose packet 041 is absent from the archive. If the raw receiver log contains 041, you can stop looking for that packet in space.",
        "041",
        "Sequence ID",
      ],
      [
        "Replay the downlink",
        "Feed a copy of the same raw log through the old decoder and the new one. Keep the inputs identical. List the missing IDs from each run before drawing a conclusion about the update.",
        "20",
        "IDs to check",
      ],
    ],
    answer:
      "Find all 20 missing IDs in the raw receiver log. Then check which ones the decoder passed downstream. A replay can isolate a software fault without waiting for another orbit.",
    close: "A signal leaves a trail.",
  },
  "kova-xenon-6.1": {
    chapter: "Remote operations",
    scenes: [
      [
        "The optimistic plan",
        "Installing the update takes 28 minutes. That leaves seven. The old software takes 22 minutes to restore, even before the five minutes needed to verify fresh readings.",
        "−20",
        "Minutes short · full update",
      ],
      [
        "A narrower route",
        "Two stages reduce installation to 19 minutes and recovery to 14. Ask Xenon to reserve both before it allocates time for testing. With only two minutes left, the team would have to skip three minutes of observations.",
        "−3",
        "Minutes short · two stages",
      ],
      [
        "One instrument first",
        "Try a limited release on a single sensor. Twelve minutes to install, five to observe, eight to reverse. Agree on the readings that would trigger a rollback while everyone is still connected.",
        "+10",
        "Minutes spare · one sensor",
      ],
    ],
    answer:
      "For the single sensor, the latest possible rollback begins at minute 27. A check at minute 17 preserves ten minutes for a second look. The remaining sensors can wait for the next connection.",
    close: "Leave room for the return.",
  },
  "kova-xenon-5": {
    chapter: "Performance analysis",
    scenes: [
      [
        "A quicker split",
        "Half the requests used to finish within 180 milliseconds. Now half finish within 140. The median improved by 40 milliseconds, a real gain that says very little about the longest waits.",
        "−40",
        "ms · median",
      ],
      [
        "The last five percent",
        "Ask for the time it takes 95 out of every 100 requests to finish. That threshold jumped from 620 to 890 milliseconds. Both the dashboard team and the pit crew have a point.",
        "+270",
        "ms · 95th percentile",
      ],
      [
        "Run the same lap",
        "Replay one lap against both builds with the same traffic. Separate the first load of a session from later refreshes. If only the first load slows down, start the investigation before the cache fills.",
        "890",
        "ms · new p95",
      ],
    ],
    answer:
      "The summary can’t identify individual requests. Give Xenon trace samples from both runs and ask for matched comparisons by route, load and cache state. Test one suspected cause at a time.",
    close: "Stay for the last lap.",
  },
  "kova-xenon-4.6": {
    chapter: "Manufacturing",
    scenes: [
      [
        "Cut",
        "At 120 housings an hour, the first station has capacity for 480 in one shift. The order only needs 90 per hour. That looks comfortable from this end of the line.",
        "120",
        "Cut per hour",
      ],
      [
        "Fit",
        "A gripper seats a bearing in each housing. This station handles 70 units an hour. Even if parts are waiting at the start, it can complete only 280 by the deadline.",
        "70",
        "Fitted per hour",
      ],
      [
        "Pack",
        "The packing station handles 100 an hour. More boxes won’t help. Ask Xenon what would happen if the team moved a second operator to fitting and measured the result over a short run.",
        "100",
        "Packed per hour",
      ],
    ],
    answer:
      "Time a representative batch. Fitting must reach at least 90 parts an hour while packing stays above that rate. Allow extra time for the first part to cross the line and the last box to close.",
    close: "Count what leaves the factory.",
  },
  "kova-neon-4.6": {
    chapter: "Audience research",
    scenes: [
      [
        "The room",
        "Seventy people voted after rehearsal. Thirty chose electric, thirty chose acoustic and ten preferred no encore. Keep those ten in the count. They joined a different conversation than the one the band expected.",
        "30 : 30",
        "Electric vs acoustic",
      ],
      [
        "From the floor",
        "Of the 40 audience members, 24 chose acoustic, 12 electric and four no encore. Ask Neon to include the group size whenever it quotes a percentage.",
        "60%",
        "Audience · acoustic",
      ],
      [
        "From the stage",
        "Eighteen of the 30 musicians chose electric. Six chose acoustic and six chose to end on the last song. The vote shows a difference in taste. The reasons are still missing.",
        "60%",
        "Musicians · electric",
      ],
    ],
    answer:
      "“Which moment would you want to carry home from this show?” Ask listeners and musicians separately, before mentioning either arrangement. Give them room to pick a moment already in the set.",
    close: "Leave the last song open.",
  },
  "kova-neon-4.5": {
    chapter: "Documentary editing",
    scenes: [
      [
        "Open on a breath",
        "The script spends 240 words explaining the trip to the dive site. Let the whale surface before anyone speaks. Keep 90 words of context, including the location and date.",
        "−150",
        "Opening words",
      ],
      [
        "Keep the observation",
        "The diver saw a calf surface beside the adult. The footage cannot establish their relationship. Give the field notes 80 more words to explain what the team could actually see.",
        "+80",
        "Words for evidence",
      ],
      [
        "Fade to water",
        "The final paragraph repeats the opening. Cut 50 words and end on the sound of the next breath. The revised script comes to 560 words. Now read it against the footage.",
        "560",
        "Words in the cut",
      ],
    ],
    answer:
      "“The smaller whale surfaced beside the adult three times.” Keep that line only if the dive log supports the count. Let the camera show the distance between them.",
    close: "Leave the last breath unspoken.",
  },
  "kova-argon-4.6": {
    chapter: "Everyday planning",
    scenes: [
      [
        "Start the clock",
        "Thirty minutes to read, thirty for problems, twenty to check the work. You’d still have twenty minutes left when the bus pulls away.",
        "80:00",
        "First plan",
      ],
      [
        "Hold the middle",
        "Keep the whole half hour for solving problems. Read just the definitions and worked examples those questions depend on. Ten minutes saved, ten still to find.",
        "70:00",
        "After trimming the reading",
      ],
      [
        "Finish on time",
        "Save the last ten minutes for the two mistakes that were hardest to explain. Flag everything else for tomorrow. The practice block stays at thirty minutes.",
        "60:00",
        "Ready for the bus",
      ],
    ],
    answer:
      "Pick two mistakes. Give each five minutes. Try the problem again without looking, then write down exactly where your reasoning changed. Take the unanswered question to class.",
    close: "Close the book. Hit the track.",
  },
  "kova-argon-4.5": {
    chapter: "Everyday calculations",
    scenes: [
      [
        "The original",
        "For the four-serving cake, focus on three ingredients. The recipe calls for 200 grams of flour, 160 of orange juice and 40 of butter. Each full portion uses ten grams of butter.",
        "4",
        "Original servings",
      ],
      [
        "Six at the table",
        "Multiply each amount by one and a half. That makes 300 grams of flour, 240 of juice and 60 of butter. The scale stops at 50.",
        "6",
        "Guests",
      ],
      [
        "A smaller slice",
        "Fifty grams of butter buys five full portions. Multiply the original amounts by 1.25 instead. Weigh out 250 grams of flour and 200 of juice, then divide the finished cake six ways.",
        "5",
        "Full portions available",
      ],
    ],
    answer:
      "Each guest gets five sixths of the original serving. Scale the remaining ingredients for five portions too, and check the recipe’s guidance for the pan you’re using.",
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

export function StoryRail({ id, children }: { id: ConsumerModelId; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [end, setEnd] = useState(false);
  const [chapter, setChapter] = useState(0);
  useEffect(() => {
    const rail = nav.current!;
    const root = rail.closest("article")!;
    const parts = Array.from(root.querySelectorAll<HTMLElement>("[data-film-chapter]"));
    let frame = 0;
    function position() {
      frame = 0;
      const bounds = root.getBoundingClientRect();
      const progress = Math.max(
        0,
        Math.min(1, -bounds.top / Math.max(1, bounds.height - window.innerHeight)),
      );
      rail.style.setProperty("--film-progress", String(progress));
      rail.toggleAttribute("data-cover", bounds.top > -parts[0].clientHeight + rail.clientHeight);
      setEnd(progress >= 0.999);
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
          if (entry.isIntersecting) entry.target.setAttribute("data-lit", "true");
          else if (entry.boundingClientRect.top > 0) entry.target.removeAttribute("data-lit");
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
  useEffect(() => {
    if (!playing) return;
    const el = nav.current!.closest("article")!;
    let y = window.scrollY,
      prev = performance.now(),
      frame = 0;
    const pause = () => setPlaying(false);
    const manual = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest(".film-toggle") &&
        (e.type === "pointerdown" ||
          e.type === "touchstart" ||
          (e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ")))
      )
        return;
      pause();
    };
    function advance(now: number) {
      const remaining = el.getBoundingClientRect().bottom - innerHeight;
      if (remaining <= 1 || document.hidden) {
        pause();
        return;
      }
      y += Math.min(
        remaining,
        (Math.min(65, now - prev) * Math.max(62, innerHeight * 0.112)) / 1000,
      );
      prev = now;
      window.scrollTo({ top: y, behavior: "instant" });
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    const events = ["keydown", "pointerdown", "wheel", "touchstart", "hashchange", "blur"];
    events.forEach((type) => window.addEventListener(type, manual, { passive: true }));
    document.addEventListener("visibilitychange", pause);
    return () => {
      events.forEach((type) => window.removeEventListener(type, manual));
      document.removeEventListener("visibilitychange", pause);
      cancelAnimationFrame(frame);
    };
  }, [playing]);
  return (
    <nav className="film-rail" aria-label="Story controls" ref={nav}>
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
      <span className="film-name">{films[id].chapter}</span>
      <button
        type="button"
        className="motion-control"
        aria-label={paused ? "Resume scene motion" : "Pause scene motion"}
        title={paused ? "Resume scene motion" : "Pause scene motion"}
        onClick={() => {
          nav.current?.closest("article")?.toggleAttribute("data-still", !paused);
          setPaused(!paused);
        }}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d={paused ? "M4 2L14 8L4 14Z" : "M3 2H6V14H3ZM10 2H13V14H10Z"} />
        </svg>
      </button>
      <button
        className="film-toggle"
        type="button"
        onClick={() => {
          if (end && !playing)
            nav.current!.closest("article")!.scrollIntoView({ behavior: "instant" });
          setPlaying(!playing);
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            fill="currentColor"
            d={playing ? "M3 2h4v12H3zM10 2h4v12h-4z" : "M3 1L14 8L3 15Z"}
          />
        </svg>
        {playing ? "Pause" : end ? "Replay" : "Play story"}
      </button>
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
      const pinned = window.matchMedia("(max-width: 760px)").matches;
      const mid = pinned ? h * 0.73 : h * 0.52;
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
        <p className="film-kicker">{film.chapter}</p>
        <h2>{title}</h2>
        <p>{intro}</p>
      </header>
      <div className="film-reel" ref={reel} data-scene={step}>
        <figure className="film-stage">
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
                onClick={() => {
                  const page = reel.current!.querySelectorAll(".film-beat")[i];
                  const mobile = window.matchMedia("(max-width:760px)").matches;
                  const rect = page.getBoundingClientRect();
                  window.scrollTo({
                    top:
                      scrollY +
                      rect.top +
                      Math.min(rect.height * 0.5, innerHeight * 0.24) -
                      innerHeight * (mobile ? 0.67 : 0.49),
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                      ? "instant"
                      : "smooth",
                  });
                }}
              />
            ))}
          </div>
        </figure>
        <div className="film-script">
          {film.scenes.map(([name, detail], i) => (
            <section className="film-beat" data-focus={step === i} key={name}>
              <span className="film-kicker">0{i + 1} &nbsp; / &nbsp; 03</span>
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
      <div className="film-final">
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
