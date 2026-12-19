const numeric = (v) => typeof v === "number" && Number.isFinite(v);
const nonnegative = (v) => numeric(v) && v >= 0;
const color = (v) =>
  v === "none" ||
  (typeof v === "string" && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v));
const scalar = (v) => numeric(v) && Math.abs(v) <= 1_000_000;
const sceneCoordinate = (value, maximum) => numeric(value) && value >= 0 && value <= maximum;

/** Never pass model-supplied markup, CSS, path data, URLs or handlers to SVG. */
export function sceneRowsValid(rows) {
  const common = ["mark", "label", "fill", "stroke", "opacity", "strokeWidth"];
  const shapes = {
    line: ["x", "y", "x2", "y2"],
    rect: ["x", "y", "width", "height", "rx"],
    circle: ["x", "y", "r"],
    ellipse: ["x", "y", "rx", "ry"],
    polygon: ["points"],
    polyline: ["points"],
    text: ["x", "y", "text", "fontSize", "anchor"],
    arc: ["x", "y", "r", "inner", "start", "end"],
  };
  return (
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.length <= 500 &&
    rows.every((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        typeof row.mark !== "string" ||
        !Object.hasOwn(shapes, row.mark)
      )
        return false;
      const fields = shapes[row.mark];
      if (!fields || Object.keys(row).some((key) => !common.includes(key) && !fields.includes(key)))
        return false;
      if (row.fill !== undefined && !color(row.fill)) return false;
      if (row.stroke !== undefined && !color(row.stroke)) return false;
      if (row.label !== undefined && (typeof row.label !== "string" || row.label.length > 300))
        return false;
      if (
        row.opacity !== undefined &&
        (!numeric(row.opacity) || row.opacity < 0 || row.opacity > 1)
      )
        return false;
      if (
        row.strokeWidth !== undefined &&
        (!numeric(row.strokeWidth) || row.strokeWidth < 0 || row.strokeWidth > 20)
      )
        return false;
      if (row.mark === "polygon" || row.mark === "polyline") {
        if (
          typeof row.points !== "string" ||
          row.points.length > 12_000 ||
          !/^[-+0-9.eE,\s]+$/.test(row.points)
        )
          return false;
        const values = row.points
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        return (
          values.length >= (row.mark === "polygon" ? 6 : 4) &&
          values.length <= 1000 &&
          values.length % 2 === 0 &&
          values.every((value, index) => sceneCoordinate(value, index % 2 ? 600 : 1000))
        );
      }
      if (!sceneCoordinate(row.x, 1000) || !sceneCoordinate(row.y, 600)) return false;
      if (row.mark === "text")
        return (
          typeof row.text === "string" &&
          row.text.length <= 1000 &&
          (row.fontSize === undefined ||
            (numeric(row.fontSize) && row.fontSize >= 8 && row.fontSize <= 96)) &&
          (row.anchor === undefined || ["start", "middle", "end"].includes(row.anchor))
        );
      if (row.mark === "line") return sceneCoordinate(row.x2, 1000) && sceneCoordinate(row.y2, 600);
      if (row.mark === "rect")
        return (
          nonnegative(row.width) &&
          row.x + row.width <= 1000 &&
          nonnegative(row.height) &&
          row.y + row.height <= 600 &&
          (row.rx === undefined || (nonnegative(row.rx) && row.rx <= 100))
        );
      if (row.mark === "ellipse")
        return (
          nonnegative(row.rx) &&
          row.x - row.rx >= 0 &&
          row.x + row.rx <= 1000 &&
          nonnegative(row.ry) &&
          row.y - row.ry >= 0 &&
          row.y + row.ry <= 600
        );
      if (!nonnegative(row.r) || row.r > 600) return false;
      if (
        row.mark === "circle" &&
        (row.x - row.r < 0 || row.x + row.r > 1000 || row.y - row.r < 0 || row.y + row.r > 600)
      )
        return false;
      if (row.mark !== "arc") return true;
      if (!(
        numeric(row.start) &&
        numeric(row.end) &&
        row.end > row.start &&
        row.end - row.start <= 360 &&
        Math.abs(row.start) <= 720 &&
        Math.abs(row.end) <= 1080 &&
        (row.inner === undefined || (nonnegative(row.inner) && row.inner < row.r))
      ))
        return false;
      const angles = [row.start, row.end];
      for (let quarter = Math.ceil(row.start / 90); quarter <= Math.floor(row.end / 90); quarter++)
        angles.push(quarter * 90);
      return angles.every((angle) => {
        const x = row.x + row.r * Math.sin((angle * Math.PI) / 180),
          y = row.y - row.r * Math.cos((angle * Math.PI) / 180);
        return x >= -1e-8 && x <= 1000 + 1e-8 && y >= -1e-8 && y <= 600 + 1e-8;
      });
    })
  );
}

export function catalogRowsFit(type, spec) {
  const rows = spec.data;
  const xKey = spec.xKey ?? "name";
  const keys = spec.keys?.length
    ? spec.keys
    : [...new Set(rows.flatMap(Object.keys))].filter(
        (key) => key !== xKey && rows.some((row) => numeric(row[key])),
      );
  const first = keys[0];
  const observations = () => !!first && rows.every((row) => numeric(row[first]));
  switch (type) {
    case "scene":
      return (
        sceneRowsValid(rows) &&
        typeof spec.description === "string" &&
        spec.description.trim().length > 0
      );
    case "unit":
      return (
        observations() &&
        rows.every((row) => Number.isInteger(row[first]) && row[first] >= 0) &&
        rows.reduce((sum, row) => sum + row[first], 0) <= 500
      );
    case "gauge":
      return (
        rows.length <= 24 &&
        rows.every(
          (row) =>
            numeric(row.value) &&
            numeric(row.max) &&
            numeric(row.min ?? 0) &&
            row.max > (row.min ?? 0) &&
            Number.isFinite(row.max - (row.min ?? 0)) &&
            row.value >= (row.min ?? 0) &&
            row.value <= row.max &&
            (row.target === undefined ||
              (numeric(row.target) && row.target >= (row.min ?? 0) && row.target <= row.max)),
        )
      );
    case "progress-rings":
      return (
        rows.length <= 12 &&
        rows.every(
          (row) =>
            nonnegative(row.value) && numeric(row.max) && row.max > 0 && row.value <= row.max,
        )
      );
    case "radial-bar":
    case "word-cloud":
      return (
        observations() &&
        rows.length <= 100 &&
        rows.every((row) => nonnegative(row[first])) &&
        rows.some((row) => row[first] > 0)
      );
    case "polar-line":
      return rows.every((row) => numeric(row.angle) && nonnegative(row.radius));
    case "network": {
      if (rows.length > 150) return false;
      const positions = new Map();
      for (const row of rows) {
        if (
          ![row.source, row.target].every(
            (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 80,
          )
        )
          return false;
        if (row.value !== undefined && (!nonnegative(row.value) || row.value === 0)) return false;
        const coordinates = [row.sourceX, row.sourceY, row.targetX, row.targetY];
        if (coordinates.some((value) => value !== undefined) && !coordinates.every(scalar))
          return false;
        if (coordinates.every(scalar)) {
          for (const [name, x, y] of [
            [row.source, row.sourceX, row.sourceY],
            [row.target, row.targetX, row.targetY],
          ]) {
            const old = positions.get(name);
            if (old && (old[0] !== x || old[1] !== y)) return false;
            positions.set(name, [x, y]);
          }
        }
      }
      return new Set(rows.flatMap((row) => [row.source, row.target])).size <= 64;
    }
    case "parallel-coordinates":
      return (
        keys.length >= 2 &&
        keys.length <= 12 &&
        rows.every((row) => keys.every((key) => numeric(row[key])))
      );
    case "ternary":
      return rows.every(
        (row) => [row.a, row.b, row.c].every(nonnegative) && row.a + row.b + row.c > 0,
      );
    case "beeswarm":
    case "raincloud":
    case "rug":
      return (
        keys.length > 0 &&
        keys.length <= 12 &&
        keys.every((key) => rows.filter((row) => numeric(row[key])).length >= 2)
      );
    case "ecdf":
    case "frequency-polygon":
      return observations();
    case "stem-leaf":
      return (
        observations() &&
        rows.every((row) => Number.isInteger(row[first]) && row[first] >= 0 && row[first] <= 999999)
      );
    case "hexbin":
      return rows.every((row) => numeric(row[xKey]) && numeric(row[first]));
    case "percent-stacked-area":
    case "donut-rings":
      return (
        keys.length > 0 &&
        rows.every((row) => keys.every((key) => nonnegative(row[key]))) &&
        (type === "percent-stacked-area"
          ? rows.every((row) => keys.reduce((sum, key) => sum + row[key], 0) > 0)
          : keys.every((key) => rows.reduce((sum, row) => sum + row[key], 0) > 0))
      );
    case "exploded-pie":
      return (
        observations() &&
        rows.every((row) => nonnegative(row[first])) &&
        rows.some((row) => row[first] > 0)
      );
    case "heikin-ashi":
      return (
        rows.length <= 100 &&
        rows.every(
          (row) =>
            [row.open, row.high, row.low, row.close].every(numeric) &&
            row.low <= Math.min(row.open, row.close) &&
            row.high >= Math.max(row.open, row.close),
        )
      );
    case "globe":
      return rows.every(
        (row) =>
          numeric(row.lat) &&
          numeric(row.lon ?? row.lng) &&
          Math.abs(row.lat) <= 90 &&
          Math.abs(row.lon ?? row.lng) <= 180,
      );
    case "satellite-map":
      return rows.length === 1 && satelliteImageUrl(rows[0]) !== null;
    case "movement-map": {
      if (
        !rows.every(
          (row) =>
            numeric(row.time) &&
            row.time >= 0 &&
            numeric(row.lat) &&
            numeric(row.lon) &&
            Math.abs(row.lat) <= 90 &&
            Math.abs(row.lon) <= 180 &&
            (row.track === undefined || (typeof row.track === "string" && row.track.length <= 80)),
        )
      )
        return false;
      const tracks = new Map();
      for (const row of rows) {
        const name = row.track ?? "Track";
        const times = tracks.get(name) ?? [];
        times.push(row.time);
        tracks.set(name, times);
      }
      return (
        tracks.size <= 12 &&
        [...tracks.values()].every(
          (times) => times.length >= 2 && new Set(times).size === times.length,
        )
      );
    }
    case "volume-rendering": {
      if (
        !rows.every(
          (row) =>
            [row.x, row.y, row.z].every(scalar) &&
            numeric(row.value) &&
            row.value >= 0 &&
            row.value <= 1,
        )
      )
        return false;
      const dimensions = ["x", "y", "z"].map((key) => new Set(rows.map((row) => row[key])).size);
      return (
        dimensions.every((count) => count >= 2 && count <= 16) &&
        dimensions.reduce((a, b) => a * b, 1) === rows.length &&
        new Set(rows.map((row) => `${row.x},${row.y},${row.z}`)).size === rows.length
      );
    }
    default:
      return false;
  }
}

export function empiricalCdf(values, count = false) {
  const sorted = values.filter(numeric).sort((a, b) => a - b);
  const points = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i === sorted.length - 1 || sorted[i + 1] !== sorted[i])
      points.push({ x: sorted[i], y: count ? i + 1 : (i + 1) / sorted.length });
  }
  return points;
}

export function heikinAshi(rows) {
  const result = [];
  for (const row of rows) {
    const previous = result.at(-1);
    const open = previous ? previous.open / 2 + previous.close / 2 : row.open / 2 + row.close / 2;
    const close = row.open / 4 + row.high / 4 + row.low / 4 + row.close / 4;
    result.push({
      ...row,
      open,
      close,
      high: Math.max(row.high, open, close),
      low: Math.min(row.low, open, close),
    });
  }
  return result;
}

export function ternaryPoint(a, b, c) {
  const magnitude = Math.max(a, b, c) || 1;
  const aa = a / magnitude,
    bb = b / magnitude,
    cc = c / magnitude,
    sum = aa + bb + cc;
  return { x: (aa * 300 + bb * 60 + cc * 540) / sum, y: (aa * 32 + (bb + cc) * 300) / sum };
}

export function arcPath(cx, cy, radius, inner, start, end) {
  // Avoid exactly coincident endpoints, which SVG interprets as an empty arc.
  const span = Math.min(359.9999, end - start);
  const point = (r, angle) => [
    cx + r * Math.sin((angle * Math.PI) / 180),
    cy - r * Math.cos((angle * Math.PI) / 180),
  ];
  const a = point(radius, start),
    b = point(radius, start + span);
  const large = span > 180 ? 1 : 0;
  if (!inner) return `M${cx},${cy} L${a} A${radius},${radius} 0 ${large} 1 ${b} Z`;
  const c = point(inner, start + span),
    d = point(inner, start);
  return `M${a} A${radius},${radius} 0 ${large} 1 ${b} L${c} A${inner},${inner} 0 ${large} 0 ${d} Z`;
}

export function hexBins(points, size = 18) {
  const bins = new Map();
  for (const point of points) {
    const fq = ((Math.sqrt(3) / 3) * point.x - point.y / 3) / size;
    const fr = (2 * point.y) / 3 / size;
    let q = Math.round(fq),
      r = Math.round(fr),
      s = Math.round(-fq - fr);
    const dq = Math.abs(q - fq),
      dr = Math.abs(r - fr),
      ds = Math.abs(s + fq + fr);
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    else s = -q - r;
    const key = `${q},${r}`;
    const bin = bins.get(key) ?? {
      x: size * Math.sqrt(3) * (q + r / 2),
      y: size * 1.5 * r,
      count: 0,
    };
    bin.count++;
    bins.set(key, bin);
  }
  return [...bins.values()];
}

/** Official NASA GIBS WMS only. No arbitrary URL, layer, credentials or markup. */
export function satelliteImageUrl(row) {
  if (
    !row ||
    Object.keys(row).some(
      (key) => !["date", "west", "south", "east", "north", "layer"].includes(key),
    )
  )
    return null;
  if (typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null;
  const date = new Date(`${row.date}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== row.date ||
    row.date < "2000-02-24" ||
    row.date > new Date().toISOString().slice(0, 10)
  )
    return null;
  if (
    ![row.west, row.south, row.east, row.north].every(numeric) ||
    row.west < -180 ||
    row.east > 180 ||
    row.west >= row.east ||
    row.south < -90 ||
    row.north > 90 ||
    row.south >= row.north
  )
    return null;
  const layers = {
    terra: "MODIS_Terra_CorrectedReflectance_TrueColor",
    aqua: "MODIS_Aqua_CorrectedReflectance_TrueColor",
  };
  if (!Object.hasOwn(layers, row.layer ?? "terra")) return null;
  const layer = layers[row.layer ?? "terra"];
  if (!layer) return null;
  const parameters = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.1.1",
    REQUEST: "GetMap",
    LAYERS: layer,
    STYLES: "",
    SRS: "EPSG:4326",
    BBOX: [row.west, row.south, row.east, row.north].join(","),
    WIDTH: "1000",
    HEIGHT: String(
      Math.max(
        100,
        Math.min(1000, Math.round((1000 * (row.north - row.south)) / (row.east - row.west))),
      ),
    ),
    FORMAT: "image/jpeg",
    TIME: row.date,
  });
  return `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?${parameters}`;
}

/** Interpolation follows the shorter longitude path across the antimeridian. */
export function trackPosition(rows, time) {
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return { lat: sorted[0].lat, lon: sorted[0].lon };
  if (time >= sorted.at(-1).time) return { lat: sorted.at(-1).lat, lon: sorted.at(-1).lon };
  const after = sorted.findIndex((row) => row.time >= time),
    a = sorted[after - 1],
    b = sorted[after];
  const fraction = (time - a.time) / (b.time - a.time);
  const difference = ((b.lon - a.lon + 540) % 360) - 180;
  const longitude = a.lon + difference * fraction;
  return { lat: a.lat + (b.lat - a.lat) * fraction, lon: ((longitude + 540) % 360) - 180 };
}
