/** Bounded, inert preview models. File contents are always rendered as text or native shapes. */
export const FILE_PREVIEW_LIMITS = Object.freeze({
  characters: 500_000,
  rows: 2_000,
  columns: 64,
  cellCharacters: 4_000,
  textLines: 10_000,
  drawingElements: 200,
  drawingPoints: 10_000,
});

const extension = (name) =>
  String(name ?? "")
    .toLowerCase()
    .replace(/\.extracted\.txt$/, "")
    .split(".")
    .pop();

export function filePreviewKind(source) {
  if (source?.imageUrl) return "image";
  if (typeof source?.drawing === "string") return "drawing";
  const ext = extension(source?.name);
  if (ext === "excalidraw" && typeof source?.text === "string") return "drawing";
  if (typeof source?.text !== "string") return "unavailable";
  if (
    ["csv", "tsv"].includes(ext) ||
    /^(?:text\/(?:csv|tab-separated-values)|application\/csv)(?:;|$)/i.test(source.mimeType ?? "")
  )
    return "table";
  if (ext === "xlsx") return "workbook";
  return "text";
}

/** Quoted CSV/TSV, including escaped quotes and embedded newlines; never evaluates cells. */
export function parseFilePreviewTable(text, delimiter = ",", limits = FILE_PREVIEW_LIMITS) {
  if (typeof text !== "string" || ![",", "\t", ";", "|"].includes(delimiter)) return null;
  const source = text.replace(/^\uFEFF/, "").slice(0, limits.characters);
  const rows = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false,
    malformed = false;
  let truncated = text.length > limits.characters,
    stopped = false;
  const append = (char) => {
    if (field.length < limits.cellCharacters) field += char;
    else truncated = true;
  };
  const cell = () => {
    if (row.length < limits.columns) row.push(field);
    else truncated = true;
    field = "";
    closed = false;
  };
  const push = () => {
    cell();
    if (rows.length < limits.rows + 1) rows.push(row);
    else {
      truncated = true;
      stopped = true;
    }
    row = [];
  };
  for (let index = 0; index < source.length && !stopped; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          append('"');
          index++;
        } else {
          quoted = false;
          closed = true;
        }
      } else append(char);
    } else if (char === '"' && field === "" && !closed) quoted = true;
    else if (char === delimiter) cell();
    else if (char === "\n" || char === "\r") {
      push();
      if (char === "\r" && source[index + 1] === "\n") index++;
    } else {
      if (closed || char === '"') malformed = true;
      append(char);
    }
  }
  if (quoted) malformed = true;
  if (!stopped && (field.length || row.length || closed || quoted)) push();
  if (!rows.length)
    return { headers: [], rows: [], rowNumbers: [], truncated, malformed, label: "Data" };
  const width = Math.min(limits.columns, Math.max(...rows.map((entry) => entry.length)));
  const headers = Array.from({ length: width }, (_, index) => rows[0][index] ?? "");
  const values = rows.slice(1);
  if (values.some((entry) => entry.length !== rows[0].length)) malformed = true;
  return {
    headers,
    rows: values.map((entry) => Array.from({ length: width }, (_, index) => entry[index] ?? "")),
    rowNumbers: values.map((_, index) => index + 1),
    truncated,
    malformed,
    label: "Data",
  };
}

export function previewDelimiter(source) {
  if (extension(source?.name) === "tsv" || /tab-separated-values/i.test(source?.mimeType ?? ""))
    return "\t";
  const line = String(source?.text ?? "").slice(0, 10_000);
  const counts = new Map([
    [",", 0],
    [";", 0],
    ["\t", 0],
    ["|", 0],
  ]);
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    if (line[index] === '"') {
      if (quoted && line[index + 1] === '"') index++;
      else quoted = !quoted;
    } else if (!quoted && (line[index] === "\n" || line[index] === "\r")) break;
    else if (!quoted && counts.has(line[index]))
      counts.set(line[index], counts.get(line[index]) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

function columnNumber(label) {
  let value = 0;
  for (const char of label) value = value * 26 + char.charCodeAt(0) - 64;
  return value;
}
function columnLabel(value) {
  let label = "";
  for (let current = value; current > 0; current = Math.floor((current - 1) / 26))
    label = String.fromCharCode(65 + ((current - 1) % 26)) + label;
  return label;
}

/** Only the existing XLSX extractor's explicit, addressed cell format becomes a grid. */
export function parseExtractedWorkbook(text, limits = FILE_PREVIEW_LIMITS) {
  if (typeof text !== "string" || text.length > limits.characters) return null;
  const sheets = [];
  let current = null,
    total = 0;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const heading = /^\[Sheet: ([^\r\n]{1,200})\]$/.exec(line);
    if (heading) {
      if (sheets.length >= 50) return null;
      current = { label: heading[1], cells: new Map(), columns: new Set(), truncated: false };
      sheets.push(current);
      continue;
    }
    if (!current) return null;
    let previousColumn = 0,
      rowNumber = null;
    for (const value of line.split("\t")) {
      const cell = /^([A-Z]{1,3})([1-9]\d{0,6}): ([^\r\n]*)$/.exec(value);
      if (!cell) return null;
      const column = columnNumber(cell[1]),
        row = Number(cell[2]);
      if (column > 16_384 || (rowNumber !== null && rowNumber !== row) || column <= previousColumn)
        return null;
      rowNumber = row;
      previousColumn = column;
      if (current.cells.has(row) && current.cells.get(row).has(column)) return null;
      if (
        total >= limits.rows * limits.columns ||
        (!current.cells.has(row) && current.cells.size >= limits.rows)
      ) {
        current.truncated = true;
        continue;
      }
      if (!current.columns.has(column) && current.columns.size >= limits.columns) {
        current.truncated = true;
        continue;
      }
      current.columns.add(column);
      if (!current.cells.has(row)) current.cells.set(row, new Map());
      current.cells.get(row).set(column, cell[3].slice(0, limits.cellCharacters));
      if (cell[3].length > limits.cellCharacters) current.truncated = true;
      total++;
    }
  }
  if (!sheets.length) return null;
  return sheets.map((sheet) => {
    const columns = [...sheet.columns].sort((a, b) => a - b);
    const rowNumbers = [...sheet.cells.keys()].sort((a, b) => a - b);
    return {
      label: sheet.label,
      headers: columns.map(columnLabel),
      rows: rowNumbers.map((row) =>
        columns.map((column) => sheet.cells.get(row).get(column) ?? ""),
      ),
      rowNumbers,
      truncated: sheet.truncated,
      malformed: false,
    };
  });
}

export function filePreviewText(text, limits = FILE_PREVIEW_LIMITS) {
  const bounded = String(text ?? "").slice(0, limits.characters);
  const all = bounded.split(/\r\n|\n|\r/);
  return {
    lines: all.slice(0, limits.textLines),
    truncated: String(text ?? "").length > limits.characters || all.length > limits.textLines,
  };
}

const color = (value, fallback) =>
  typeof value === "string" && /^(?:#[0-9a-f]{3,8}|transparent|black|white)$/i.test(value)
    ? value
    : fallback;
const finite = (value) =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000;
const SHAPES = new Set(["rectangle", "ellipse", "diamond", "line", "arrow", "freedraw", "text"]);

/** Native SVG geometry only: no imported SVG/HTML, embedded images, URLs or event handlers. */
export function parseFilePreviewDrawing(source, limits = FILE_PREVIEW_LIMITS) {
  if (typeof source !== "string" || source.length > limits.characters) return null;
  let scene;
  try {
    scene = JSON.parse(source);
  } catch {
    return null;
  }
  if (scene?.type !== "excalidraw" || scene.version !== 2 || !Array.isArray(scene.elements))
    return null;
  const elements = [];
  const sanitized =
    scene.source === "KovaGPT sanitized scene" && scene.kovaPreview?.sanitized === true;
  let omitted =
    sanitized &&
    Number.isSafeInteger(scene.kovaPreview?.omittedElements) &&
    scene.kovaPreview.omittedElements >= 0 &&
    scene.kovaPreview.omittedElements <= 1_000_000
      ? scene.kovaPreview.omittedElements
      : 0;
  let points = 0,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const item of scene.elements) {
    if (!item || item.isDeleted) continue;
    if (
      !SHAPES.has(item.type) ||
      elements.length >= limits.drawingElements ||
      !finite(item.x) ||
      !finite(item.y)
    ) {
      omitted++;
      continue;
    }
    const width = finite(item.width) && item.width >= 0 ? item.width : 0;
    const height = finite(item.height) && item.height >= 0 ? item.height : 0;
    const angle = finite(item.angle) ? item.angle % (Math.PI * 2) : 0;
    const entry = {
      type: item.type,
      x: item.x,
      y: item.y,
      width,
      height,
      angle,
      stroke: color(item.strokeColor, "#666666"),
      fill: color(item.backgroundColor, "transparent"),
      strokeWidth: finite(item.strokeWidth) ? Math.max(0.5, Math.min(12, item.strokeWidth)) : 1.5,
      opacity: finite(item.opacity) ? Math.max(0, Math.min(1, item.opacity / 100)) : 1,
    };
    let bounds = [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ];
    if (["line", "arrow", "freedraw"].includes(item.type)) {
      if (
        !Array.isArray(item.points) ||
        item.points.length < 2 ||
        points + item.points.length > limits.drawingPoints ||
        item.points.some((pair) => !Array.isArray(pair) || pair.length !== 2 || !pair.every(finite))
      ) {
        omitted++;
        continue;
      }
      entry.points = item.points.map(([x, y]) => [x, y]);
      points += item.points.length;
      bounds = entry.points;
    }
    if (item.type === "text") {
      if (typeof item.text !== "string") {
        omitted++;
        continue;
      }
      entry.text = item.text.slice(0, 4_000);
      entry.fontSize = finite(item.fontSize) ? Math.max(8, Math.min(160, item.fontSize)) : 20;
      entry.width =
        width ||
        Math.max(...entry.text.split("\n").map((line) => line.length), 1) * entry.fontSize * 0.65;
      entry.height = height || entry.text.split("\n").length * entry.fontSize * 1.25;
      bounds = [
        [0, 0],
        [entry.width, 0],
        [entry.width, entry.height],
        [0, entry.height],
      ];
    }
    if (!entry.points && item.type !== "text" && (!width || !height)) {
      omitted++;
      continue;
    }
    const cosine = Math.cos(angle),
      sine = Math.sin(angle),
      centerX = entry.width / 2,
      centerY = entry.height / 2;
    for (const [x, y] of bounds) {
      const rx = entry.x + centerX + (x - centerX) * cosine - (y - centerY) * sine;
      const ry = entry.y + centerY + (x - centerX) * sine + (y - centerY) * cosine;
      minX = Math.min(minX, rx);
      minY = Math.min(minY, ry);
      maxX = Math.max(maxX, rx);
      maxY = Math.max(maxY, ry);
    }
    elements.push(entry);
  }
  const padding = 24;
  return {
    elements,
    omitted,
    sanitized,
    background: color(scene.appState?.viewBackgroundColor, "#ffffff"),
    viewBox: elements.length
      ? [
          minX - padding,
          minY - padding,
          Math.max(1, maxX - minX) + padding * 2,
          Math.max(1, maxY - minY) + padding * 2,
        ]
      : [0, 0, 400, 240],
  };
}
