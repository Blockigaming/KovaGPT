import { useEffect, useId, useState } from "react";
import { normaliser, project3d } from "@/lib/chart-extra-math.mjs";
import { satelliteImageUrl, trackPosition } from "@/lib/chart-catalog-math.mjs";
import { loadGeo, type GeoModule } from "./ChatChartExtra";
import type { ChartSpec } from "./chat-chart-utils";

type Props = { spec: ChartSpec; colors: string[] };

/** Direct volume rendering by depth-ordered scalar splats, never an isosurface. */
export function VolumeChart({ spec, colors }: Props) {
  const [yaw, setYaw] = useState(0.65),
    [pitch, setPitch] = useState(0.45),
    [opacity, setOpacity] = useState(0.35);
  const id = useId().replaceAll(":", "");
  const normalized = ["x", "y", "z"].map((key) =>
    normaliser(spec.data.map((row) => Number(row[key]))),
  );
  const dimensions = ["x", "y", "z"].map((key) => new Set(spec.data.map((row) => row[key])).size);
  const points = spec.data
    .map((row) => ({
      row,
      ...project3d(
        [normalized[0](Number(row.x)), normalized[1](Number(row.y)), normalized[2](Number(row.z))],
        yaw,
        pitch,
      ),
    }))
    .sort((a, b) => a.depth - b.depth);
  const worldRadius = 0.6 / Math.max(...dimensions);
  const minX = Math.min(...points.map((point) => point.x - worldRadius)),
    maxX = Math.max(...points.map((point) => point.x + worldRadius)),
    minY = Math.min(...points.map((point) => point.y - worldRadius)),
    maxY = Math.max(...points.map((point) => point.y + worldRadius));
  const fit = Math.min(540 / (maxX - minX), 270 / (maxY - minY));
  const toScreen = (point: { x: number; y: number }) => ({
    x: 300 + (point.x - (minX + maxX) / 2) * fit,
    y: 160 + (point.y - (minY + maxY) / 2) * fit,
  });
  const radius = worldRadius * fit;
  const axis = (values: [number, number, number]) => {
    const p = project3d(values, yaw, pitch);
    return toScreen(p);
  };
  return (
    <div className="space-y-2">
      <svg
        viewBox="0 0 600 350"
        className="kova-native-plot block h-auto w-full"
        role="img"
        aria-label={spec.title ?? "Volume rendering"}
      >
        <defs>
          <radialGradient id={`${id}-splat`}>
            <stop offset="0%" stopColor={colors[0]} stopOpacity={1} />
            <stop offset="100%" stopColor={colors[0]} stopOpacity={0} />
          </radialGradient>
        </defs>
        {points
          .filter((p) => Number(p.row.value) > 0)
          .map((point, index) => (
            <circle
              key={index}
              cx={toScreen(point).x}
              cy={toScreen(point).y}
              r={radius}
              fill={`url(#${id}-splat)`}
              opacity={1 - Math.exp(-Number(point.row.value) * opacity * 3)}
            >
              <title>{`x ${point.row.x}, y ${point.row.y}, z ${point.row.z}: intensity ${point.row.value}`}</title>
            </circle>
          ))}
        {(["x", "y", "z"] as const).map((name, index) => {
          const end: [number, number, number] = [-0.5, -0.5, -0.5];
          end[index] = 0.62;
          const from = axis([-0.5, -0.5, -0.5]),
            to = axis(end);
          return (
            <g key={name}>
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--muted-foreground)" />
              <text x={to.x + 4} y={to.y + 4} fill="var(--muted-foreground)" fontSize={12}>
                {name}
              </text>
            </g>
          );
        })}
        <text x={300} y={318} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
          <tspan x={300}>Scalar intensity 0–1 · depth-composited volume splats</tspan>
          <tspan x={300} dy="1.3em">
            {dimensions.join(" × ")} samples
          </tspan>
        </text>
      </svg>
      <div className="flex flex-wrap gap-4 text-xs">
        <label htmlFor={`${id}-yaw`}>
          Rotate{" "}
          <input
            id={`${id}-yaw`}
            type="range"
            min={-3.14}
            max={3.14}
            step={0.02}
            value={yaw}
            onChange={(event) => setYaw(Number(event.target.value))}
          />
        </label>
        <label htmlFor={`${id}-pitch`}>
          Tilt{" "}
          <input
            id={`${id}-pitch`}
            type="range"
            min={-1.5}
            max={1.5}
            step={0.02}
            value={pitch}
            onChange={(event) => setPitch(Number(event.target.value))}
          />
        </label>
        <label htmlFor={`${id}-opacity`}>
          Opacity{" "}
          <input
            id={`${id}-opacity`}
            type="range"
            min={0.02}
            max={1}
            step={0.02}
            value={opacity}
            onChange={(event) => setOpacity(Number(event.target.value))}
          />
        </label>
      </div>
    </div>
  );
}

export function MovementMap({ spec, colors }: Props) {
  const id = useId(),
    times = spec.data.map((row) => Number(row.time)),
    min = Math.min(...times),
    max = Math.max(...times);
  const [time, setTime] = useState(min),
    [playing, setPlaying] = useState(false),
    [geo, setGeo] = useState<GeoModule | null>(null),
    [mapFailed, setMapFailed] = useState(false);
  useEffect(() => {
    let active = true;
    loadGeo("world")
      .then((result) => {
        if (active) setGeo(result);
      })
      .catch(() => {
        if (active) setMapFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(
      () =>
        setTime((current) => {
          const next = Math.min(max, current + (max - min) / 200);
          return next;
        }),
      50,
    );
    return () => window.clearInterval(timer);
  }, [playing, min, max]);
  useEffect(() => {
    if (time >= max) setPlaying(false);
  }, [time, max]);
  useEffect(() => {
    setTime(min);
    setPlaying(false);
  }, [min, max]);
  const tracks = [...new Set(spec.data.map((row) => String(row.track ?? "Track")))];
  const at = (lon: number, lat: number): [number, number] =>
    geo?.point(lon, lat) ?? [((lon + 180) / 360) * 600, ((90 - lat) / 180) * 300];
  return (
    <div className="space-y-2">
      {!geo && (
        <p className="text-xs text-muted-foreground" role="status">
          {mapFailed
            ? "Map outlines unavailable; displaying the coordinate grid."
            : "Loading geographic outlines…"}
        </p>
      )}
      <svg
        viewBox="0 0 600 320"
        className="kova-native-plot block h-auto w-full"
        role="img"
        aria-label={spec.title ?? "Animated movement map"}
      >
        {geo?.features.map((feature, index) => (
          <path
            key={index}
            d={geo.path(feature) ?? ""}
            fill="var(--chart-map-land)"
            stroke="var(--chart-map-border)"
            strokeWidth={0.5}
          />
        ))}
        {!geo && (
          <g stroke="var(--border)">
            {[0, 60, 120, 180, 240, 300].map((y) => (
              <line key={y} x1={0} x2={600} y1={y} y2={y} />
            ))}
            {[0, 100, 200, 300, 400, 500, 600].map((x) => (
              <line key={x} x1={x} x2={x} y1={0} y2={300} />
            ))}
          </g>
        )}
        {tracks.map((track, index) => {
          const rows = spec.data
            .filter((row) => String(row.track ?? "Track") === track)
            .map((row) => ({ time: Number(row.time), lat: Number(row.lat), lon: Number(row.lon) }))
            .sort((a, b) => a.time - b.time);
          const position = trackPosition(rows, time),
            point = at(position.lon, position.lat),
            color = colors[index % colors.length];
          const previous = rows.filter((row) => row.time < time);
          const trail = [...previous, { ...position, time }];
          return (
            <g key={track}>
              {trail.slice(1).map((row, i) => {
                if (Math.abs(row.lon - trail[i].lon) > 180) return null;
                const a = at(trail[i].lon, trail[i].lat),
                  b = at(row.lon, row.lat);
                return (
                  <line
                    key={i}
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    stroke={color}
                    strokeWidth={2}
                  />
                );
              })}
              <circle cx={point[0]} cy={point[1]} r={5} fill={color} stroke="var(--card)">
                <title>{`${track}: ${position.lat.toFixed(3)}, ${position.lon.toFixed(3)} at ${time.toFixed(2)}`}</title>
              </circle>
              <text x={point[0] + 8} y={point[1] - 8} fontSize={11} fill="currentColor">
                {track}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <button
          type="button"
          className="rounded-md bg-muted px-3 py-2"
          onClick={() => {
            if (time >= max) setTime(min);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <label htmlFor={`${id}-time`} className="flex min-w-48 flex-1 items-center gap-2">
          Time{" "}
          <input
            id={`${id}-time`}
            className="min-w-0 flex-1"
            type="range"
            min={min}
            max={max}
            step={(max - min) / 1000}
            value={time}
            onChange={(event) => {
              setPlaying(false);
              setTime(Number(event.target.value));
            }}
          />
        </label>
        <output htmlFor={`${id}-time`} className="tabular-nums">
          {time.toFixed(2)} / {max}
        </output>
      </div>
      <p className="text-xs text-muted-foreground">
        Playback uses the supplied time units and interpolates between observations.
      </p>
    </div>
  );
}

export function SatelliteMap({ spec }: Props) {
  const initial = spec.data[0],
    [date, setDate] = useState(String(initial.date)),
    [state, setState] = useState<"loading" | "loaded" | "failed">("loading"),
    id = useId();
  const url = satelliteImageUrl({ ...initial, date })!;
  const aspect =
    (Number(initial.east) - Number(initial.west)) / (Number(initial.north) - Number(initial.south));
  return (
    <div className="space-y-2">
      <div
        className="relative overflow-hidden rounded-lg bg-muted"
        style={{ aspectRatio: String(Math.max(1, Math.min(10, aspect))) }}
      >
        {state === "loading" && (
          <p
            className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"
            role="status"
          >
            Loading NASA satellite imagery…
          </p>
        )}
        {state === "failed" && (
          <p
            className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted-foreground"
            role="alert"
          >
            Satellite imagery could not load for this date and region. Choose another date or check
            your connection.
          </p>
        )}
        <img
          key={url}
          src={url}
          alt={`${spec.title ?? "Satellite map"} · NASA MODIS ${initial.layer === "aqua" ? "Aqua" : "Terra"} true color · ${date}`}
          className={`h-full w-full object-contain ${state === "loaded" ? "" : "invisible"}`}
          referrerPolicy="no-referrer"
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <label htmlFor={`${id}-date`}>
          Imagery date{" "}
          <input
            id={`${id}-date`}
            type="date"
            min="2000-02-24"
            max={new Date().toISOString().slice(0, 10)}
            value={date}
            className="rounded-md bg-muted px-2 py-1"
            onChange={(event) => {
              if (!satelliteImageUrl({ ...initial, date: event.target.value })) return;
              setState("loading");
              setDate(event.target.value);
            }}
          />
        </label>
        <a
          href="https://nasa-gibs.github.io/gibs-api-docs/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Imagery: NASA EOSDIS GIBS
        </a>
      </div>
      <p className="text-xs text-muted-foreground">
        EPSG:4326 · {initial.west}° to {initial.east}° longitude, {initial.south}° to{" "}
        {initial.north}° latitude. Clouds and unavailable observations may obscure the surface.
      </p>
    </div>
  );
}
