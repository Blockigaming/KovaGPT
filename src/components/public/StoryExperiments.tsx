import { useState } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";

function PacketLog() {
  const [index, select] = useState(0);
  const traces = [
    ["Transmitter", "041 sent", "The satellite logged packet 041. Did it arrive?"],
    [
      "Receiver",
      "041 received",
      "The ground station captured it. The radio link worked for this packet.",
    ],
    ["Archive", "041 missing", "Inspect the processing steps between reception and storage."],
  ];
  return (
    <>
      <div className="trace-path">
        {traces.map(([location], i) => (
          <button key={location} type="button" aria-pressed={index === i} onClick={() => select(i)}>
            {location}
          </button>
        ))}
      </div>
      <output key={index}>
        <b>{traces[index][1]}</b>
        {traces[index][2]}
      </output>
    </>
  );
}

function IceWindow() {
  const [start, setStart] = useState(17);
  const spare = 35 - start - 8;
  return (
    <>
      <label>
        Begin the eight-minute rollback at <strong>{start} min</strong>
        <input
          type="range"
          min={17}
          max={35}
          value={start}
          onChange={(e) => setStart(e.target.valueAsNumber)}
          aria-valuetext={"Minute " + start}
        />
      </label>
      <output>
        <b>
          {spare === 0
            ? "Just in time"
            : Math.abs(spare) +
              (Math.abs(spare) === 1 ? " minute" : " minutes") +
              (spare < 0 ? " late" : " to spare")}
        </b>
        Restoration ends at minute {start + 8}. The connection closes at 35.
      </output>
    </>
  );
}

function Timing() {
  const [tail, setTail] = useState(false);
  return (
    <>
      <div className="split-times">
        {[
          ["Old", 180, 620],
          ["New", 140, 890],
        ].map(([name, median, p95]) => {
          const value = Number(tail ? p95 : median);
          return (
            <div key={name}>
              {name}
              <span>
                <i style={{ width: value / 9 + "%" }} />
              </span>
              {value} ms
            </div>
          );
        })}
      </div>
      <button type="button" className="lap-switch" onClick={() => setTail(!tail)}>
        Compare {tail ? "medians" : "the slow end"} ↗
      </button>
      <output>{tail ? "95th percentile · 270 ms slower" : "Median · 40 ms faster"}</output>
    </>
  );
}

function Line() {
  const [rate, setRate] = useState(70);
  const cap = Math.min(100, rate);
  return (
    <>
      <div className="line-controls">
        <button
          type="button"
          aria-label="Decrease fitting rate"
          disabled={rate <= 60}
          onClick={() => setRate(rate - 10)}
        >
          −
        </button>
        <span>{rate} parts/hour at fitting</span>
        <button
          type="button"
          aria-label="Increase fitting rate"
          disabled={rate >= 120}
          onClick={() => setRate(rate + 10)}
        >
          +
        </button>
      </div>
      <output>
        <b>{4 * cap} in four hours</b>
        {rate < 90
          ? "Below target at steady output."
          : rate > 100
            ? "Packing now sets the limit."
            : rate === 90
              ? "On target, with no time for delays."
              : "Enough steady capacity for the order."}
      </output>
    </>
  );
}

function MixingDesk() {
  const [mix, setMix] = useState(0);
  const result = [
    "30 electric · 30 acoustic · 10 neither",
    "12 electric · 24 acoustic · 4 neither",
    "18 electric · 6 acoustic · 6 neither",
  ];
  return (
    <>
      <div className="faders">
        {["All 70", "Audience", "Musicians"].map((v, i) => (
          <button type="button" key={v} aria-pressed={mix === i} onClick={() => setMix(i)}>
            <span aria-hidden="true">
              {Array.from({ length: 13 }, (_, j) => (
                <i
                  key={j}
                  style={{ height: 4 + Math.abs(21 * Math.sin(j * 1.31 + i * 1.76)) + "px" }}
                />
              ))}
            </span>
            {v}
          </button>
        ))}
      </div>
      <output key={mix}>{result[mix]}</output>
    </>
  );
}

function Edit() {
  const [take, setTake] = useState(0);
  return (
    <>
      <div className="edit-reel">
        <button type="button" aria-pressed={!take} onClick={() => setTake(0)}>
          First take
        </button>
        <button type="button" aria-pressed={!!take} onClick={() => setTake(1)}>
          Field edit
        </button>
      </div>
      <output key={take}>
        <b>
          {take
            ? "“The smaller whale surfaces alongside the adult.”"
            : "“A mother teaches her calf to take its first breath.”"}
        </b>
        {take
          ? "The camera shows both animals surfacing."
          : "The camera can’t establish kinship or intent."}
      </output>
    </>
  );
}

function Clock() {
  const [read, setRead] = useState(20);
  return (
    <>
      <label>
        Keep 30 minutes for problems
        <input
          type="range"
          min={10}
          max={25}
          step={5}
          value={read}
          aria-label="Reading minutes"
          onChange={(e) => setRead(e.target.valueAsNumber)}
        />
      </label>
      <output className="splits">
        <span>
          <b>{read}</b> Read
        </span>
        <span>
          <b>30</b> Solve
        </span>
        <span>
          <b>{30 - read}</b> Review
        </span>
        <span>
          <b>60</b> Min
        </span>
      </output>
    </>
  );
}

function Servings() {
  const [n, setN] = useState(5);
  return (
    <>
      <div className="recipe-size">
        Full portions{" "}
        {[4, 5, 6].map((i) => (
          <button type="button" key={i} aria-pressed={n === i} onClick={() => setN(i)}>
            {i}
          </button>
        ))}
      </div>
      <output key={n}>
        <b>
          {n * 50}g flour · {n * 40}g juice · {n * 10}g butter
        </b>
        {n === 6
          ? "You need 10g more butter."
          : n === 5
            ? "Uses all 50g of butter. Cut six smaller slices."
            : "Leaves 10g of butter in the fridge."}
      </output>
    </>
  );
}

const experiments: Record<ConsumerModelId, () => React.JSX.Element> = {
  "kova-xenon-6.2": PacketLog,
  "kova-xenon-6.1": IceWindow,
  "kova-xenon-5": Timing,
  "kova-xenon-4.6": Line,
  "kova-neon-4.6": MixingDesk,
  "kova-neon-4.5": Edit,
  "kova-argon-4.6": Clock,
  "kova-argon-4.5": Servings,
};
export function Experiment({ id }: { id: ConsumerModelId }) {
  const Demo = experiments[id];
  return (
    <div className="film-demo" role="group" aria-label="Interactive example">
      <Demo />
    </div>
  );
}
