import { parseChartSpec } from "../components/chat-chart-utils.ts";
import { responseFences } from "./response-fences.mjs";
import { cloudBrowserOrigin } from "./cloud-browser-rules.mjs";

// Model-generated interactive response components ("kova-interactive" fences).
// A closed, strictly validated data schema: React renders every string as text,
// nothing here can carry HTML, scripts, URLs to navigate, or event handlers.

const MAX_MESSAGE_CHARS = 128 * 1024;
const MAX_BLOCK_CHARS = 32 * 1024;
const MAX_BLOCKS = 6;
export const INTELLIGENT_INTERFACE_NAME = "Intelligent Interface";
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const FIELD_KINDS = [
  "text",
  "search",
  "time",
  "color",
  "textarea",
  "number",
  "radio",
  "checkbox",
  "select",
  "multi-select",
  "segmented",
  "slider",
  "range",
  "date",
  "toggle",
];

const isPlain = (v) =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const onlyKeys = (v, allowed) => Object.keys(v).every((k) => allowed.includes(k));
const str = (v, max, allowEmpty = false) =>
  typeof v === "string" && v.length <= max && (allowEmpty || v.trim().length > 0);
const num = (v) => typeof v === "number" && Number.isFinite(v);
const isDate = (v) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const isTime = (value) => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const isColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const uniq = (ids) => new Set(ids).size === ids.length;

function validatePicture(value) {
  if (
    !isPlain(value) ||
    !onlyKeys(value, ["src", "alt", "caption"]) ||
    !str(value.src, 12_000) ||
    !str(value.alt, 250) ||
    ("caption" in value && !str(value.caption, 400))
  )
    return null;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/iu.test(value.src))
    return { ...value };
  try {
    if (!value.src.startsWith("https://") || value.src.length > 2000) return null;
    const source = new URL(value.src);
    if (source.username || source.password || source.port || source.hash) return null;
    cloudBrowserOrigin(source.origin);
    return { ...value, src: source.href };
  } catch {
    return null;
  }
}

function validateOptions(options, allowPicture = false) {
  if (!Array.isArray(options) || options.length < 1 || options.length > 24) return null;
  const out = [];
  for (const o of options) {
    if (
      !isPlain(o) ||
      !onlyKeys(o, allowPicture ? ["value", "label", "image"] : ["value", "label"])
    )
      return null;
    if (!str(o.value, 120) || !str(o.label, 200)) return null;
    const image = "image" in o ? validatePicture(o.image) : undefined;
    if (image === null) return null;
    out.push({ value: o.value, label: o.label.trim(), ...(image ? { image } : {}) });
  }
  return uniq(out.map((o) => o.value)) ? out : null;
}

function isNumericRange(value, field) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(num) &&
    value[0] >= field.min &&
    value[0] <= value[1] &&
    value[1] <= field.max
  );
}

function validateField(f) {
  const keys = [
    "id",
    "label",
    "kind",
    "required",
    "help",
    "placeholder",
    "options",
    "min",
    "max",
    "step",
    "default",
  ];
  if (!isPlain(f) || !onlyKeys(f, keys)) return null;
  if (typeof f.id !== "string" || !ID.test(f.id) || !str(f.label, 200)) return null;
  if (!FIELD_KINDS.includes(f.kind)) return null;
  if ("required" in f && typeof f.required !== "boolean") return null;
  if ("help" in f && !str(f.help, 400)) return null;
  if ("placeholder" in f && !str(f.placeholder, 200)) return null;
  const field = { id: f.id, label: f.label.trim(), kind: f.kind, required: f.required === true };
  if (f.help) field.help = f.help;
  if (f.placeholder) field.placeholder = f.placeholder;
  const choice = ["radio", "checkbox", "select", "multi-select", "segmented"].includes(f.kind);
  if (choice) {
    const options = validateOptions(f.options);
    if (!options) return null;
    field.options = options;
  } else if ("options" in f) return null;
  const ranged = ["number", "slider", "range", "date", "time"].includes(f.kind);
  if (!ranged && ("min" in f || "max" in f || "step" in f)) return null;
  if (f.kind === "date" || f.kind === "time") {
    if ("step" in f) return null;
    const valid = f.kind === "date" ? isDate : isTime;
    if ("min" in f && !valid(f.min)) return null;
    if ("max" in f && !valid(f.max)) return null;
    if (f.min && f.max && f.min > f.max) return null;
    if (f.min) field.min = f.min;
    if (f.max) field.max = f.max;
  } else if (ranged) {
    for (const k of ["min", "max", "step"]) if (k in f && !num(f[k])) return null;
    if ("step" in f && f.step <= 0) return null;
    if (["slider", "range"].includes(f.kind) && (!("min" in f) || !("max" in f))) return null;
    if ("min" in f && "max" in f && f.min > f.max) return null;
    for (const k of ["min", "max", "step"]) if (k in f) field[k] = f[k];
  }
  if ("default" in f) {
    const d = f.default;
    let ok = false;
    switch (f.kind) {
      case "text":
      case "search":
      case "textarea":
        ok = str(d, 4000, true);
        break;
      case "number":
      case "slider":
        ok =
          num(d) &&
          (field.min === undefined || d >= field.min) &&
          (field.max === undefined || d <= field.max);
        break;
      case "color":
        ok = isColor(d);
        break;
      case "date":
      case "time":
        ok =
          (f.kind === "date" ? isDate(d) : isTime(d)) &&
          (!field.min || d >= field.min) &&
          (!field.max || d <= field.max);
        break;
      case "toggle":
        ok = typeof d === "boolean";
        break;
      case "range":
        ok = isNumericRange(d, field);
        break;
      case "radio":
      case "segmented":
      case "select":
        ok = typeof d === "string" && field.options.some((o) => o.value === d);
        break;
      case "checkbox":
      case "multi-select":
        ok =
          Array.isArray(d) &&
          d.every((x) => typeof x === "string" && field.options.some((o) => o.value === x)) &&
          uniq(d);
        break;
    }
    if (!ok) return null;
    field.default = Array.isArray(d) ? [...d] : d;
  }
  return field;
}

function validateActions(actions) {
  if (!Array.isArray(actions) || actions.length > 6) return null;
  const out = [];
  for (const a of actions) {
    if (!isPlain(a) || !onlyKeys(a, ["id", "label", "style"])) return null;
    if (typeof a.id !== "string" || !ID.test(a.id) || !str(a.label, 80)) return null;
    if ("style" in a && !["primary", "secondary"].includes(a.style)) return null;
    out.push({
      id: a.id,
      label: a.label.trim(),
      style: a.style === "primary" ? "primary" : "secondary",
    });
  }
  return uniq(out.map((a) => a.id)) ? out : null;
}

function validateForm(v) {
  if (
    !onlyKeys(v, [
      "version",
      "type",
      "id",
      "title",
      "description",
      "fields",
      "submitLabel",
      "actions",
    ])
  )
    return null;
  if ("description" in v && !str(v.description, 1000)) return null;
  if ("submitLabel" in v && !str(v.submitLabel, 60)) return null;
  const rawFields = v.fields ?? [];
  if (!Array.isArray(rawFields) || rawFields.length > 20) return null;
  const fields = [];
  for (const f of rawFields) {
    const field = validateField(f);
    if (!field) return null;
    fields.push(field);
  }
  if (!uniq(fields.map((f) => f.id))) return null;
  const actions = "actions" in v ? validateActions(v.actions) : [];
  if (!actions) return null;
  if (fields.length === 0 && actions.length === 0) return null;
  return {
    version: 1,
    type: "form",
    id: v.id,
    title: v.title.trim(),
    ...(v.description ? { description: v.description } : {}),
    fields,
    ...(v.submitLabel ? { submitLabel: v.submitLabel.trim() } : {}),
    actions,
  };
}

function validateTable(v) {
  if (
    !onlyKeys(v, [
      "version",
      "type",
      "id",
      "title",
      "description",
      "columns",
      "rows",
      "selection",
      "submitLabel",
    ])
  )
    return null;
  if ("description" in v && !str(v.description, 1000)) return null;
  if ("submitLabel" in v && !str(v.submitLabel, 60)) return null;
  if (!Array.isArray(v.columns) || v.columns.length < 1 || v.columns.length > 8) return null;
  const columns = [];
  for (const c of v.columns) {
    if (!isPlain(c) || !onlyKeys(c, ["id", "label", "align"])) return null;
    if (typeof c.id !== "string" || !ID.test(c.id) || !str(c.label, 120)) return null;
    if ("align" in c && !["start", "end"].includes(c.align)) return null;
    columns.push({ id: c.id, label: c.label.trim(), align: c.align === "end" ? "end" : "start" });
  }
  if (!uniq(columns.map((c) => c.id))) return null;
  if (!Array.isArray(v.rows) || v.rows.length < 1 || v.rows.length > 50) return null;
  const rows = [];
  for (const r of v.rows) {
    if (!isPlain(r) || !onlyKeys(r, ["id", "cells"])) return null;
    if (typeof r.id !== "string" || !ID.test(r.id)) return null;
    if (!Array.isArray(r.cells) || r.cells.length !== columns.length) return null;
    if (!r.cells.every((c) => str(c, 500, true) || num(c))) return null;
    rows.push({ id: r.id, cells: r.cells.map((c) => (typeof c === "number" ? c : String(c))) });
  }
  if (!uniq(rows.map((r) => r.id))) return null;
  const selection = v.selection ?? "none";
  if (!["none", "single", "multiple"].includes(selection)) return null;
  return {
    version: 1,
    type: "table",
    id: v.id,
    title: v.title.trim(),
    ...(v.description ? { description: v.description } : {}),
    columns,
    rows,
    selection,
    ...(v.submitLabel ? { submitLabel: v.submitLabel.trim() } : {}),
  };
}

function validateStudyBlock(value) {
  if (
    !onlyKeys(value, [
      "version",
      "type",
      "id",
      "title",
      "description",
      "cards",
      "adaptive",
      "feedback",
      "secondsPerQuestion",
    ])
  )
    return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (!Array.isArray(value.cards) || value.cards.length < 1 || value.cards.length > 30) return null;
  const quiz = value.type === "quiz";
  if ("feedback" in value && (!quiz || !["immediate", "end"].includes(value.feedback))) return null;
  if ("adaptive" in value && typeof value.adaptive !== "boolean") return null;
  if (
    "secondsPerQuestion" in value &&
    (!quiz ||
      !Number.isInteger(value.secondsPerQuestion) ||
      value.secondsPerQuestion < 5 ||
      value.secondsPerQuestion > 600)
  )
    return null;
  const cards = [];
  for (const card of value.cards) {
    if (!isPlain(card) || !str(card.front, 600) || !str(card.back, 1200)) return null;
    const image = "image" in card ? validatePicture(card.image) : undefined;
    if (image === null) return null;
    const text = { front: card.front, back: card.back, ...(image ? { image } : {}) };
    if (!quiz) {
      if (!onlyKeys(card, ["front", "back", "image"])) return null;
      cards.push(text);
      continue;
    }
    if (
      !onlyKeys(card, [
        "front",
        "back",
        "kind",
        "options",
        "answer",
        "hint",
        "difficulty",
        "tolerance",
        "items",
        "image",
      ])
    )
      return null;
    if ("hint" in card && !str(card.hint, 400)) return null;
    if (
      "difficulty" in card &&
      (!Number.isInteger(card.difficulty) || card.difficulty < 1 || card.difficulty > 5)
    )
      return null;
    const shared = {
      ...text,
      hint: card.hint,
      ...(card.difficulty ? { difficulty: card.difficulty } : {}),
    };
    const kind = card.kind ?? "choice";
    if (kind !== "matching" && "items" in card) return null;
    if (kind === "matching") {
      if ("tolerance" in card) return null;
      const options = validateOptions(card.options);
      const items = validateOptions(card.items);
      if (
        !options ||
        options.length < 2 ||
        !items ||
        items.length < 2 ||
        !Array.isArray(card.answer) ||
        card.answer.length !== items.length ||
        !card.answer.every((answer) => options.some(({ value }) => value === answer))
      )
        return null;
      cards.push({ ...shared, kind, options, items, answer: [...card.answer] });
    } else if (kind === "choice" || kind === "multiple" || kind === "ordering") {
      if ("tolerance" in card) return null;
      const options = validateOptions(card.options, kind !== "ordering");
      const answers = kind === "choice" ? [card.answer] : card.answer;
      if (
        !options ||
        options.length < 2 ||
        !Array.isArray(answers) ||
        !answers.length ||
        !uniq(answers) ||
        (kind === "ordering" && answers.length !== options.length) ||
        !answers.every((answer) => options.some(({ value }) => value === answer))
      )
        return null;
      cards.push({ ...shared, kind, options, answer: card.answer });
    } else if (kind === "number") {
      if (
        "options" in card ||
        !num(card.answer) ||
        ("tolerance" in card && (!num(card.tolerance) || card.tolerance < 0))
      )
        return null;
      cards.push({ ...shared, kind, answer: card.answer, tolerance: card.tolerance ?? 0 });
    } else if (kind === "short") {
      if (
        "options" in card ||
        "tolerance" in card ||
        !Array.isArray(card.answer) ||
        card.answer.length < 1 ||
        card.answer.length > 12 ||
        !card.answer.every((answer) => str(answer, 200))
      )
        return null;
      cards.push({ ...shared, kind, answer: card.answer.map((answer) => answer.trim()) });
    } else return null;
  }
  return {
    version: 1,
    type: value.type,
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    ...(value.adaptive ? { adaptive: true } : {}),
    ...(value.feedback ? { feedback: value.feedback } : {}),
    ...(value.secondsPerQuestion ? { secondsPerQuestion: value.secondsPerQuestion } : {}),
    cards,
  };
}

const simulationModels = {
  linear: ["slope", "intercept", "x"],
  quadratic: ["a", "b", "c", "x"],
  rectangle: ["width", "height"],
  "constant-acceleration": ["initialVelocity", "acceleration", "seconds"],
  "independent-events": ["probability", "trials"],
  molarity: ["moles", "liters"],
  "compound-interest": ["principal", "rate", "years"],
};

function validateSimulation(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "model", "inputs"]))
    return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (!Object.hasOwn(simulationModels, value.model) || !isPlain(value.inputs)) return null;
  const keys = simulationModels[value.model];
  if (!onlyKeys(value.inputs, keys)) return null;
  const inputs = {};
  for (const key of keys) {
    const range = value.inputs[key];
    if (!isPlain(range) || !onlyKeys(range, ["min", "max", "step", "value"])) return null;
    const { min, max, step, value: initial } = range;
    if (![min, max, step, initial].every(num) || min < -1e6 || max > 1e6) return null;
    if (min >= max || step <= 0 || step > max - min || initial < min || initial > max) return null;
    const offset = (initial - min) / step;
    if ((max - min) / step > 1e5 || Math.abs(offset - Math.round(offset)) > 1e-7) return null;
    if (["width", "height", "principal", "years", "seconds", "moles"].includes(key) && min < 0)
      return null;
    if (key === "liters" && min < 0.001) return null;
    if (key === "probability" && (min < 0 || max > 100)) return null;
    if (
      key === "trials" &&
      (min < 1 || max > 1000 || ![min, max, step, initial].every(Number.isInteger))
    )
      return null;
    if (key === "rate" && (min <= -100 || max > 100)) return null;
    if (key === "years" && (max > 100 || ![min, max, step, initial].every(Number.isInteger)))
      return null;
    inputs[key] = { min, max, step, value: initial };
  }
  return {
    version: 1,
    type: "simulation",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    model: value.model,
    inputs,
  };
}

function validateDiagram(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "nodes", "edges"]))
    return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (
    !Array.isArray(value.nodes) ||
    value.nodes.length < 1 ||
    value.nodes.length > 24 ||
    !Array.isArray(value.edges) ||
    value.edges.length > 60
  )
    return null;
  const nodes = [];
  for (const node of value.nodes) {
    if (
      !isPlain(node) ||
      !onlyKeys(node, ["id", "label", "x", "y", "shape"]) ||
      typeof node.id !== "string" ||
      !ID.test(node.id) ||
      !str(node.label, 26) ||
      ![node.x, node.y].every((n) => num(n) && n >= 0 && n <= 100) ||
      !["box", "decision", "terminal"].includes(node.shape ?? "box")
    )
      return null;
    nodes.push({
      id: node.id,
      label: node.label.trim(),
      x: node.x,
      y: node.y,
      shape: node.shape ?? "box",
    });
  }
  if (!uniq(nodes.map(({ id }) => id))) return null;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = [];
  for (const edge of value.edges) {
    if (
      !isPlain(edge) ||
      !onlyKeys(edge, ["from", "to", "label"]) ||
      !byId.has(edge.from) ||
      !byId.has(edge.to) ||
      edge.from === edge.to ||
      ("label" in edge && !str(edge.label, 48))
    )
      return null;
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (from.x === to.x && from.y === to.y) return null;
    edges.push({ from: edge.from, to: edge.to, label: edge.label });
  }
  if (!uniq(edges.map(({ from, to }) => from + ":" + to))) return null;
  return {
    version: 1,
    type: "diagram",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    nodes,
    edges,
  };
}

function validatePattern(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "pattern", "colors"]))
    return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (
    !["stripes", "dots", "checks", "gradient"].includes(value.pattern) ||
    !Array.isArray(value.colors) ||
    value.colors.length !== 2 ||
    !value.colors.every((color) => typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color))
  )
    return null;
  return {
    version: 1,
    type: "pattern",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    pattern: value.pattern,
    colors: [...value.colors],
  };
}

function validateFileBundle(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "files"])) return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (!Array.isArray(value.files) || value.files.length < 1 || value.files.length > 12) return null;
  const files = [];
  for (const file of value.files) {
    if (
      !isPlain(file) ||
      !onlyKeys(file, ["name", "content"]) ||
      typeof file.name !== "string" ||
      !/^[a-z0-9][a-z0-9 _.-]{0,79}\.(?:txt|md|csv|tsv|json|yaml|yml|toml|ipynb)$/i.test(
        file.name,
      ) ||
      !str(file.content, 24_000, true)
    )
      return null;
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[. ]|$)/i.test(file.name)) return null;
    files.push({ name: file.name, content: file.content });
  }
  if (!uniq(files.map((file) => file.name.toLowerCase()))) return null;
  return {
    version: 1,
    type: "files",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    files,
  };
}

function validateMemoryGame(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "pairs"])) return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (!Array.isArray(value.pairs) || value.pairs.length < 2 || value.pairs.length > 12) return null;
  const pairs = [];
  for (const pair of value.pairs) {
    if (
      !isPlain(pair) ||
      !onlyKeys(pair, ["first", "second"]) ||
      !str(pair.first, 48) ||
      !str(pair.second, 48)
    )
      return null;
    pairs.push({ first: pair.first.trim(), second: pair.second.trim() });
  }
  const identities = pairs.map(({ first, second }) =>
    JSON.stringify([first.toLowerCase(), second.toLowerCase()].sort()),
  );
  if (!uniq(identities)) return null;
  const labels = pairs.flatMap(({ first, second }) => [
    ...new Set([first.toLowerCase(), second.toLowerCase()]),
  ]);
  if (!uniq(labels)) return null;
  return {
    version: 1,
    type: "memory-game",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    pairs,
  };
}

function validateSpeechBlock(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "script"])) return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if (!str(value.script, 5000)) return null;
  return {
    version: 1,
    type: "speech",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    script: value.script.trim(),
  };
}

function validateResponseMap(value) {
  if (!onlyKeys(value, ["version", "type", "id", "title", "description", "places", "connect"]))
    return null;
  if ("description" in value && !str(value.description, 800)) return null;
  if ("connect" in value && typeof value.connect !== "boolean") return null;
  if (!Array.isArray(value.places) || value.places.length < 1 || value.places.length > 30)
    return null;
  const places = [];
  for (const place of value.places) {
    if (
      !isPlain(place) ||
      !onlyKeys(place, ["id", "label", "latitude", "longitude", "detail"]) ||
      typeof place.id !== "string" ||
      !ID.test(place.id) ||
      !str(place.label, 100) ||
      !num(place.latitude) ||
      Math.abs(place.latitude) > 90 ||
      !num(place.longitude) ||
      Math.abs(place.longitude) > 180 ||
      ("detail" in place && !str(place.detail, 400))
    )
      return null;
    places.push({
      id: place.id,
      label: place.label.trim(),
      latitude: place.latitude,
      longitude: place.longitude,
      detail: place.detail,
    });
  }
  if (!uniq(places.map((place) => place.id))) return null;
  return {
    version: 1,
    type: "map",
    id: value.id,
    title: value.title.trim(),
    description: value.description,
    places,
    connect: value.connect === true,
  };
}

const LOCAL_ITEM_MODES = ["checklist", "tabs", "accordion", "metrics", "progress", "poll"];
const MATH_OPERATIONS = new Map([
  ["+", { arity: 2, run: (a, b) => a + b }],
  ["-", { arity: 2, run: (a, b) => a - b }],
  ["*", { arity: 2, run: (a, b) => a * b }],
  ["/", { arity: 2, run: (a, b) => a / b }],
  ["^", { arity: 2, run: (a, b) => a ** b }],
  ["min", { arity: 2, run: Math.min }],
  ["max", { arity: 2, run: Math.max }],
  ["abs", { arity: 1, run: Math.abs }],
  ["sqrt", { arity: 1, run: Math.sqrt }],
  ["log", { arity: 1, run: Math.log }],
  ["sin", { arity: 1, run: Math.sin }],
  ["cos", { arity: 1, run: Math.cos }],
  ["tan", { arity: 1, run: Math.tan }],
  ["floor", { arity: 1, run: Math.floor }],
  ["round", { arity: 1, run: Math.round }],
  ["mod", { arity: 2, run: (a, b) => a % b }],
  ["lt", { arity: 2, run: (a, b) => Number(a < b) }],
  ["eq", { arity: 2, run: (a, b) => Number(a === b) }],
  ["and", { arity: 2, run: (a, b) => Number(Boolean(a && b)) }],
  ["if", { arity: 3, run: (condition, yes, no) => (condition ? yes : no) }],
]);

export function evaluateInteractiveCalculation(tokens, values) {
  const stack = [];
  for (const token of tokens) {
    if (num(token)) stack.push(token);
    else if (Object.hasOwn(values, token) && num(values[token])) stack.push(values[token]);
    else {
      const operation = MATH_OPERATIONS.get(token);
      if (!operation || stack.length < operation.arity) return null;
      const answer = operation.run(...stack.splice(-operation.arity));
      if (!num(answer)) return null;
      stack.push(answer);
    }
  }
  return stack.length === 1 ? stack[0] : null;
}

function validateLocalWidget(value) {
  const base = ["version", "type", "id", "title", "mode"];
  const common = {
    version: 1,
    type: "widget",
    id: value.id,
    title: value.title.trim(),
    mode: value.mode,
  };
  if (LOCAL_ITEM_MODES.includes(value.mode)) {
    if (
      !onlyKeys(value, [...base, "items"]) ||
      !Array.isArray(value.items) ||
      value.items.length < 1 ||
      value.items.length > 24
    )
      return null;
    for (const item of value.items) {
      if (
        !isPlain(item) ||
        !onlyKeys(item, ["label", "detail", "value"]) ||
        !str(item.label, 160) ||
        ("detail" in item && !str(item.detail, 1000)) ||
        ("value" in item && !num(item.value))
      )
        return null;
      if (value.mode === "progress" && (!num(item.value) || item.value < 0 || item.value > 100))
        return null;
      if (value.mode === "metrics" && !num(item.value)) return null;
    }
    return { ...common, items: value.items.map((item) => ({ ...item })) };
  }
  if (value.mode === "stopwatch") return onlyKeys(value, base) ? common : null;
  if (value.mode === "timer") {
    return onlyKeys(value, [...base, "seconds"]) &&
      Number.isInteger(value.seconds) &&
      value.seconds > 0 &&
      value.seconds <= 86400
      ? { ...common, seconds: value.seconds }
      : null;
  }
  if (
    value.mode !== "calculator" ||
    !onlyKeys(value, [...base, "inputs", "results"]) ||
    !Array.isArray(value.inputs) ||
    value.inputs.length > 12 ||
    !Array.isArray(value.results) ||
    value.results.length < 1 ||
    value.results.length > 8
  )
    return null;
  const inputs = value.inputs.map(validateField);
  if (
    inputs.some(
      (input) =>
        !input ||
        !["number", "slider"].includes(input.kind) ||
        !num(input.default) ||
        MATH_OPERATIONS.has(input.id),
    ) ||
    !uniq(inputs.map((input) => input.id))
  )
    return null;
  const inputIds = new Set(inputs.map((input) => input.id));
  for (const result of value.results) {
    if (
      !isPlain(result) ||
      !onlyKeys(result, ["label", "tokens", "unit"]) ||
      !str(result.label, 160) ||
      ("unit" in result && !str(result.unit, 24)) ||
      !Array.isArray(result.tokens) ||
      result.tokens.length < 1 ||
      result.tokens.length > 96
    )
      return null;
    if (!validExpression(result.tokens, inputIds)) return null;
  }
  return {
    ...common,
    inputs,
    results: value.results.map((result) => ({ ...result, tokens: [...result.tokens] })),
  };
}

function validExpression(tokens, names) {
  if (!Array.isArray(tokens) || tokens.length < 1 || tokens.length > 96) return false;
  let depth = 0;
  for (const token of tokens) {
    if (num(token) || names.has(token)) depth += 1;
    else {
      const operation = MATH_OPERATIONS.get(token);
      if (!operation || depth < operation.arity) return false;
      depth += 1 - operation.arity;
    }
  }
  return depth === 1;
}

const PROGRAM_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "w",
  "a",
  "s",
  "d",
]);
const PROGRAM_MARK_FIELDS = new Map([
  ["circle", ["x", "y", "r"]],
  ["rectangle", ["x", "y", "width", "height"]],
  ["line", ["x", "y", "endX", "endY"]],
  ["plot", ["x", "y"]],
]);

function validateProgram(value) {
  if (
    !onlyKeys(value, [
      "version",
      "type",
      "id",
      "title",
      "description",
      "width",
      "height",
      "variables",
      "inputs",
      "actions",
      "pointer",
      "marks",
      "results",
      "tick",
      "editable",
      "renderer",
    ]) ||
    ("renderer" in value && !["svg", "canvas", "webgl"].includes(value.renderer)) ||
    ("editable" in value && typeof value.editable !== "boolean") ||
    ("description" in value && !str(value.description, 1000)) ||
    ![value.width, value.height].every(
      (size) => Number.isInteger(size) && size >= 100 && size <= 1000,
    ) ||
    ![
      [value.variables, 16],
      [value.inputs, 8],
      [value.actions, 8],
      [value.marks, 60],
      [value.results, 8],
    ].every(([items, max]) => Array.isArray(items) && items.length <= max) ||
    (!value.marks.length && !value.results.length)
  )
    return null;
  const variables = new Set();
  for (const variable of value.variables) {
    if (
      !isPlain(variable) ||
      !onlyKeys(variable, ["id", "value"]) ||
      typeof variable.id !== "string" ||
      !ID.test(variable.id) ||
      variable.id === "sample" ||
      MATH_OPERATIONS.has(variable.id) ||
      variables.has(variable.id) ||
      !num(variable.value) ||
      Math.abs(variable.value) > 1e9
    )
      return null;
    variables.add(variable.id);
  }
  const inputs = value.inputs.map(validateField);
  const names = new Set(variables);
  for (const input of inputs) {
    if (
      !input ||
      !["slider", "number"].includes(input.kind) ||
      !num(input.default) ||
      !num(input.min) ||
      !num(input.max) ||
      Math.abs(input.min) > 1e9 ||
      Math.abs(input.max) > 1e9 ||
      input.id === "sample" ||
      MATH_OPERATIONS.has(input.id) ||
      names.has(input.id)
    )
      return null;
    names.add(input.id);
  }
  const validUpdates = (updates, bindings = names) =>
    isPlain(updates) &&
    Object.keys(updates).length > 0 &&
    Object.entries(updates).every(
      ([id, tokens]) => variables.has(id) && validExpression(tokens, bindings),
    );
  const keys = new Set();
  for (const action of value.actions) {
    if (
      !isPlain(action) ||
      !onlyKeys(action, ["label", "updates", "key", "when"]) ||
      !str(action.label, 80) ||
      ("key" in action &&
        (!value.marks.length || !PROGRAM_KEYS.has(action.key) || keys.has(action.key))) ||
      ("when" in action && !validExpression(action.when, names)) ||
      !validUpdates(action.updates)
    )
      return null;
    if (action.key) keys.add(action.key);
  }
  if (
    "pointer" in value &&
    (!value.marks.length ||
      !isPlain(value.pointer) ||
      !onlyKeys(value.pointer, ["label", "updates"]) ||
      !str(value.pointer.label, 80) ||
      !validUpdates(value.pointer.updates, new Set([...names, "$pointerX", "$pointerY"])))
  )
    return null;
  if (
    "tick" in value &&
    (!isPlain(value.tick) ||
      !onlyKeys(value.tick, ["ms", "updates"]) ||
      !Number.isInteger(value.tick.ms) ||
      value.tick.ms < 50 ||
      value.tick.ms > 5000 ||
      !validUpdates(value.tick.updates))
  )
    return null;
  const plotNames = new Set([...names, "sample"]);
  let plotCount = 0;
  for (const mark of value.marks) {
    if (!isPlain(mark)) return null;
    const fields = PROGRAM_MARK_FIELDS.get(mark.kind);
    if (
      !fields ||
      !onlyKeys(mark, ["kind", "label", "color", "when", ...fields]) ||
      !str(mark.label, 120) ||
      ("color" in mark && !isColor(mark.color)) ||
      ("when" in mark && !validExpression(mark.when, names)) ||
      !fields.every((key) => validExpression(mark[key], mark.kind === "plot" ? plotNames : names))
    )
      return null;
    if (mark.kind === "plot" && ++plotCount > 8) return null;
  }
  for (const result of value.results) {
    if (
      !isPlain(result) ||
      !onlyKeys(result, ["label", "tokens", "unit"]) ||
      !str(result.label, 120) ||
      ("unit" in result && !str(result.unit, 24)) ||
      !validExpression(result.tokens, names)
    )
      return null;
  }
  return { ...value, inputs };
}

function validateDashboard(value) {
  if (
    !onlyKeys(value, ["version", "type", "id", "title", "filter", "charts"]) ||
    !isPlain(value.filter) ||
    !onlyKeys(value.filter, ["field", "label"]) ||
    !str(value.filter.field, 120) ||
    !str(value.filter.label, 120) ||
    !Array.isArray(value.charts) ||
    value.charts.length < 2 ||
    value.charts.length > 4
  )
    return null;
  const charts = [];
  for (const chart of value.charts) {
    const parsed = parseChartSpec(JSON.stringify(chart));
    if (
      !parsed ||
      !["bar", "line", "area", "scatter", "stacked-bar", "heatmap"].includes(parsed.type) ||
      !parsed.data.every((row) => Object.hasOwn(row, value.filter.field))
    )
      return null;
    charts.push(parsed);
  }
  const choices = new Set(
    charts.flatMap((chart) => chart.data.map((row) => String(row[value.filter.field]))),
  );
  if (choices.size < 2 || choices.size > 24 || [...choices].some((item) => !str(item, 120)))
    return null;
  return { ...value, charts };
}

function validateCalendar(value) {
  if (
    !onlyKeys(value, ["version", "type", "id", "title", "date", "events"]) ||
    !isDate(value.date) ||
    !Array.isArray(value.events) ||
    value.events.length > 120
  )
    return null;
  for (const event of value.events) {
    if (
      !isPlain(event) ||
      !onlyKeys(event, ["date", "title", "detail"]) ||
      !isDate(event.date) ||
      !str(event.title, 160) ||
      ("detail" in event && !str(event.detail, 1000))
    )
      return null;
  }
  return value;
}

function validatePersonality(value) {
  if (
    !onlyKeys(value, ["version", "type", "id", "title", "profiles", "questions"]) ||
    !Array.isArray(value.profiles) ||
    value.profiles.length < 2 ||
    value.profiles.length > 8 ||
    !Array.isArray(value.questions) ||
    value.questions.length < 1 ||
    value.questions.length > 20
  )
    return null;
  const profiles = new Set();
  for (const profile of value.profiles) {
    if (
      !isPlain(profile) ||
      !onlyKeys(profile, ["id", "title", "description"]) ||
      typeof profile.id !== "string" ||
      !ID.test(profile.id) ||
      profiles.has(profile.id) ||
      !str(profile.title, 120) ||
      !str(profile.description, 600)
    )
      return null;
    profiles.add(profile.id);
  }
  for (const question of value.questions) {
    if (
      !isPlain(question) ||
      !onlyKeys(question, ["prompt", "options"]) ||
      !str(question.prompt, 400) ||
      !Array.isArray(question.options) ||
      question.options.length < 2 ||
      question.options.length > 8
    )
      return null;
    for (const option of question.options) {
      if (
        !isPlain(option) ||
        !onlyKeys(option, ["label", "profile"]) ||
        !str(option.label, 200) ||
        !profiles.has(option.profile)
      )
        return null;
    }
  }
  return value;
}

function validateGraphic(value) {
  if (
    !onlyKeys(value, [
      "version",
      "type",
      "id",
      "title",
      "description",
      "width",
      "height",
      "layers",
    ]) ||
    ("description" in value && !str(value.description, 500)) ||
    ![value.width, value.height].every((n) => Number.isInteger(n) && n >= 100 && n <= 1200) ||
    !Array.isArray(value.layers) ||
    value.layers.length < 1 ||
    value.layers.length > 12
  )
    return null;
  let size = 0;
  const coordinate = (n) => num(n) && Math.abs(n) <= 2400;
  const shared = ["kind", "label"];
  for (const layer of value.layers) {
    if (
      !isPlain(layer) ||
      !onlyKeys(layer, ["label", "color", "marks"]) ||
      !str(layer.label, 120) ||
      ("color" in layer && !isColor(layer.color)) ||
      !Array.isArray(layer.marks) ||
      !layer.marks.length
    )
      return null;
    size += layer.marks.length;
    if (size > 240) return null;
    for (const mark of layer.marks) {
      if (!isPlain(mark) || ("label" in mark && !str(mark.label, 240))) return null;
      switch (mark.kind) {
        case "path":
          if (
            !onlyKeys(mark, [...shared, "d", "fill"]) ||
            !str(mark.d, 1200) ||
            !/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9,+. \-]*$/u.test(mark.d) ||
            ("fill" in mark && typeof mark.fill !== "boolean")
          )
            return null;
          break;
        case "circle":
          if (
            !onlyKeys(mark, [...shared, "x", "y", "r"]) ||
            ![mark.x, mark.y, mark.r].every(coordinate) ||
            mark.r <= 0
          )
            return null;
          break;
        case "text":
          if (
            !onlyKeys(mark, [...shared, "x", "y", "text"]) ||
            ![mark.x, mark.y].every(coordinate) ||
            !str(mark.text, 100)
          )
            return null;
          break;
        default:
          return null;
      }
    }
  }
  return {
    ...value,
    layers: value.layers.map((layer) => ({
      ...layer,
      marks: layer.marks.map((mark) => ({ ...mark })),
    })),
  };
}

/** Returns a normalized copy, or null when anything is outside the schema. */
export function validateInteractiveBlock(value) {
  try {
    if (!isPlain(value) || value.version !== 1) return null;
    if (typeof value.id !== "string" || !ID.test(value.id) || !str(value.title, 160)) return null;
    if (value.type === "gallery") {
      const { mode, images } = value;
      if (
        !onlyKeys(value, ["version", "type", "id", "title", "mode", "images"]) ||
        !["grid", "carousel", "comparison"].includes(mode) ||
        !Array.isArray(images) ||
        images.length < 2 ||
        images.length > 12 ||
        (mode === "comparison" && images.length !== 2)
      )
        return null;
      const pictures = images.map(validatePicture);
      return pictures.every(Boolean) ? { ...value, images: pictures } : null;
    }
    if (value.type === "dashboard") return validateDashboard(value);
    if (value.type === "calendar") return validateCalendar(value);
    if (value.type === "personality") return validatePersonality(value);
    if (value.type === "program") return validateProgram(value);
    if (value.type === "graphic") return validateGraphic(value);
    if (value.type === "widget") return validateLocalWidget(value);
    if (value.type === "form") return validateForm(value);
    if (value.type === "table") return validateTable(value);
    if (value.type === "simulation") return validateSimulation(value);
    if (value.type === "diagram") return validateDiagram(value);
    if (value.type === "map") return validateResponseMap(value);
    if (value.type === "pattern") return validatePattern(value);
    if (value.type === "files") return validateFileBundle(value);
    if (value.type === "speech") return validateSpeechBlock(value);
    if (value.type === "memory-game") return validateMemoryGame(value);
    if (value.type === "quiz" || value.type === "flashcards") return validateStudyBlock(value);
    return null;
  } catch {
    return null;
  }
}

/** Initial values for a form, from defaults. */
export function initialFormValues(block) {
  const values = {};
  for (const f of block.fields) {
    if ("default" in f) values[f.id] = Array.isArray(f.default) ? [...f.default] : f.default;
    else if (f.kind === "checkbox" || f.kind === "multi-select") values[f.id] = [];
    else if (f.kind === "range") values[f.id] = [f.min, f.max];
    else if (f.kind === "toggle") values[f.id] = false;
    else if (f.kind === "color") values[f.id] = "#000000";
    else if (f.kind === "slider") values[f.id] = f.min;
    else values[f.id] = "";
  }
  return values;
}

/** Returns { fieldId: message } for every invalid field. */
export function validateFormValues(block, values) {
  const errors = {};
  for (const f of block.fields) {
    const v = values?.[f.id];
    const empty = v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (f.required && f.kind !== "toggle") errors[f.id] = `${f.label} is required.`;
      continue;
    }
    if (f.kind === "number" || f.kind === "slider") {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) errors[f.id] = `${f.label} must be a number.`;
      else if (f.min !== undefined && n < f.min)
        errors[f.id] = `${f.label} must be at least ${f.min}.`;
      else if (f.max !== undefined && n > f.max)
        errors[f.id] = `${f.label} must be at most ${f.max}.`;
    } else if (f.kind === "range") {
      if (!isNumericRange(v, f)) errors[f.id] = `Choose a valid ${f.label} range.`;
    } else if (f.kind === "color") {
      if (!isColor(v)) errors[f.id] = `${f.label} must be a valid color.`;
    } else if (f.kind === "date" || f.kind === "time") {
      if (!(f.kind === "date" ? isDate(v) : isTime(v)))
        errors[f.id] = `${f.label} must be a valid ${f.kind}.`;
      else if (f.min && v < f.min) errors[f.id] = `${f.label} must be on or after ${f.min}.`;
      else if (f.max && v > f.max) errors[f.id] = `${f.label} must be on or before ${f.max}.`;
    } else if (["radio", "select", "segmented"].includes(f.kind)) {
      if (!f.options.some((o) => o.value === v)) errors[f.id] = `Choose a valid ${f.label}.`;
    } else if (f.kind === "checkbox" || f.kind === "multi-select") {
      if (!Array.isArray(v) || !v.every((x) => f.options.some((o) => o.value === x)))
        errors[f.id] = `Choose valid ${f.label} options.`;
    } else if (f.kind === "text" || f.kind === "search" || f.kind === "textarea") {
      if (typeof v !== "string" || v.length > 4000) errors[f.id] = `${f.label} is too long.`;
    }
  }
  return errors;
}

const labelOf = (field, value) => field.options?.find((o) => o.value === value)?.label ?? value;

/** Human-readable conversation message describing a submission. */
export function formatSubmission(block, submission) {
  const lines = [block.title];
  if (block.type === "form") {
    if (submission.other?.trim()) {
      lines.push(`Selected: Other\n${submission.other.trim().slice(0, 4000)}`);
    }
    if (submission.action) {
      const action = block.actions.find((a) => a.id === submission.action);
      lines.push(`Selected: ${action ? action.label : submission.action}`);
    }
    for (const f of block.fields) {
      const v = submission.values?.[f.id];
      let shown;
      if (f.kind === "toggle") shown = v ? "Yes" : "No";
      else if (f.kind === "range" && Array.isArray(v)) shown = v.join(" to ");
      else if (Array.isArray(v)) shown = v.length ? v.map((x) => labelOf(f, x)).join(", ") : "";
      else shown = v === undefined || v === "" ? "" : String(labelOf(f, String(v)));
      if (shown) lines.push(`- ${f.label}: ${shown}`);
    }
  } else if (block.type === "table") {
    const picked = block.rows.filter((r) => submission.selected?.includes(r.id));
    lines.push(picked.length ? "Selected:" : "Selected: none");
    for (const r of picked) lines.push(`- ${r.cells.join(" · ")}`);
  }
  return lines.join("\n");
}

/** Split text into markdown and validated kova-interactive blocks. Invalid blocks stay text. */
export function splitInteractiveContent(value) {
  if (typeof value !== "string" || !value) return [];
  if (value.length > MAX_MESSAGE_CHARS || !value.includes("kova-interactive"))
    return [{ kind: "text", text: value }];
  const parts = [];
  let last = 0;
  let count = 0;
  for (const { info, start, body, end } of responseFences(value)) {
    if (count === MAX_BLOCKS) break;
    if (info !== "kova-interactive" || body.length > MAX_BLOCK_CHARS) continue;
    let block = null;
    try {
      block = validateInteractiveBlock(JSON.parse(body));
    } catch {
      block = null;
    }
    if (!block) continue;
    if (start > last) parts.push({ kind: "text", text: value.slice(last, start) });
    parts.push({ kind: "interactive", block, index: count });
    last = end;
    count += 1;
  }
  if (last < value.length) parts.push({ kind: "text", text: value.slice(last) });
  return parts;
}

const INTERACTIVE_FORM_EXAMPLES = `next steps: {"version":1,"type":"form","id":"next","title":"Next step","actions":[{"id":"plan","label":"Build my plan","style":"primary"},{"id":"compare","label":"Compare options","style":"secondary"}]}
form: {"version":1,"type":"form","id":"prefs","title":"Your preferences","fields":[{"id":"style","label":"Style","kind":"radio","required":true,"options":[{"value":"relax","label":"Relaxed"},{"value":"adventure","label":"Adventure"}]}],"submitLabel":"Build my plan"}`;
const INTERACTIVE_TABLE_EXAMPLE = `table: {"version":1,"type":"table","id":"plans","title":"Compare plans","columns":[{"id":"name","label":"Plan"},{"id":"price","label":"Price","align":"end"}],"rows":[{"id":"basic","cells":["Basic","$10"]}],"selection":"single","submitLabel":"Choose"} (selection: none, single or multiple; cells are strings or numbers; max 8 columns, 50 rows).`;

// Chat always includes exactly one interactive instruction block. Keep shared
// chart/widget presentation here instead of repeating it in every schema block.
const VISUAL_RESPONSE_PRESENTATION =
  "Put concise, useful ordinary response text before the widget by default; place it between or after when clearer. Avoid filler and widget-only replies unless explicitly requested; never reveal quiz answers before checking.";

export const COMPACT_INTERACTIVE_UI_INSTRUCTIONS = `${INTELLIGENT_INTERFACE_NAME}: ${VISUAL_RESPONSE_PRESENTATION} Act on clear requests. Infer routine details. Offer up to four relevant choices; prefer four for clarification. UI adds Other. Omit generic follow-ups and controls on complete simple answers. Use fields or tables only for needed input. Use specific titles. For quiz, practice or topic-question requests, default to one question in an action-only form with four answer choices. Other is automatic. Grade the next reply, then ask the next question. List questions only on request. Emit fenced \`\`\`kova-interactive JSON with exact version-1 shapes:
${INTERACTIVE_FORM_EXAMPLES}
field kinds: text, textarea, number, radio, checkbox, select, slider, date, toggle. radio/checkbox/select require options (max 24); slider requires min/max. Optional: required, help, placeholder, default, min, max, step. Forms may contain only actions (max 6).
${INTERACTIVE_TABLE_EXAMPLE}
IDs: letters/digits/hyphens/underscores. No HTML, markdown, URLs or code. Clicks send the next user message; they do not execute external actions, grant access, or prove success.`;

export const CUSTOM_GRAPHIC_INSTRUCTION = `For specialty two-dimensional plots without a native chart type, emit a complete kova-interactive fence with this graphic shape. graphic: {"version":1,"type":"graphic","id":"diagram","title":"Custom visualization","description":"Explain the axes and units","width":600,"height":360,"layers":[{"label":"Measurements","marks":[{"kind":"path","d":"M30 270 L150 210 L300 120","label":"Trend"},{"kind":"circle","x":300,"y":120,"r":5,"label":"300 units at t=2"},{"kind":"text","x":340,"y":115,"text":"300 units"}]}]}. Use an accurate data-to-coordinate transform for specialty two-dimensional visualizations with no native chart type. Layers can have a #RRGGBB color; paths can have fill=true. Coordinates are SVG units, marks may have an inspection label. Include axes, labels and units. This protocol accepts geometry only, with no arbitrary SVG markup, scripts or handlers.`;

export const INTERACTIVE_UI_INSTRUCTIONS = `${INTELLIGENT_INTERFACE_NAME}: ${VISUAL_RESPONSE_PRESENTATION} Act on clear requests. Infer routine details. Offer up to four relevant choices; prefer four for clarification. UI adds Other. Omit generic follow-ups and controls on complete simple answers. Use fields or tables only for needed input. Use specific titles. For quiz, practice or topic-question requests, default to one question in an action-only form with four answer choices. Other is automatic. Grade the next reply, then ask the next question. List questions only on request. Use quiz for requested self-scoring decks and flashcards for recall. Use a form for open-ended answers that need a follow-up from Kova. For quiz cards, optional kind is choice (default, one option ID), multiple (option IDs array), number (numeric answer, optional numeric tolerance), or short (array of accepted strings). For ordering cards, include options in scrambled order and answer as an array of all option IDs in correct order. For matching or classification, include items and options (each an array of value/label pairs), and answer as an array containing the correct option ID for each item in order. Set deck-level adaptive to true to offer targeted review of missed items. Quizzes can include secondsPerQuestion (5–600) for timed practice that the learner starts explicitly. Use exactly two options for true/false or yes/no. Emit fenced \`\`\`kova-interactive JSON with exact version-1 shapes:
${INTERACTIVE_FORM_EXAMPLES}
field kinds: text, search, textarea, number, radio, checkbox, select, multi-select, segmented, slider, range, date, time, color, toggle. Use HH:MM for time and #RRGGBB for color. Choice fields require options (max 24); slider and range require min/max. Range defaults are ordered numeric pairs. Optional: required, help, placeholder, default, min, max, step. Forms may contain only actions (max 6).
${INTERACTIVE_TABLE_EXAMPLE}
quiz: {"version":1,"type":"quiz","id":"practice","title":"Practice","cards":[{"front":"What is 2 + 2?","options":[{"value":"a","label":"3"},{"value":"b","label":"4"}],"answer":"b","back":"Adding two and two gives four.","hint":"Count two pairs."}]}
flashcards: {"version":1,"type":"flashcards","id":"recall","title":"Recall","cards":[{"front":"What is the term for stored energy?","back":"Potential energy."}]}
simulation: {"version":1,"type":"simulation","id":"area","title":"Explore rectangle area","model":"rectangle","inputs":{"width":{"min":1,"max":20,"step":1,"value":5},"height":{"min":1,"max":20,"step":1,"value":4}}}. Other models: linear (slope, intercept, x), quadratic (a, b, c, x), compound-interest (principal, rate as a percent, whole years), constant-acceleration (initialVelocity in m/s, acceleration in m/s², seconds), independent-events (probability in percent, whole trials), molarity (moles, liters). Include all required inputs. Use local simulations for these formulas only.
diagram: {"version":1,"type":"diagram","id":"flow","title":"Process flow","nodes":[{"id":"start","label":"Start","x":20,"y":20,"shape":"terminal"},{"id":"check","label":"Review","x":65,"y":75,"shape":"decision"}],"edges":[{"from":"start","to":"check","label":"Next"}]}. Coordinates run 0–100; leave room around nodes and edge labels. Shape is box, decision or terminal. Use for flowcharts, trees, system diagrams and concept maps.
map: {"version":1,"type":"map","id":"sites","title":"Locations","places":[{"id":"london","label":"London","latitude":51.5074,"longitude":-0.1278}],"connect":false}. Use supplied or verified coordinates. Optional connect draws a schematic line in list order, never claim it is a navigation route. The offline map does not request device location, map tiles or searches.
pattern: {"version":1,"type":"pattern","id":"palette","title":"Pattern preview","pattern":"stripes","colors":["#2f61a8","#eff4ff"]}. Pattern is stripes, dots, checks or gradient.
files: {"version":1,"type":"files","id":"notes","title":"Research notes","files":[{"name":"notes.md","content":"# Notes"}]}. Use for actual text, Markdown, CSV, TSV, JSON, YAML, TOML or notebook output; no paths or external URLs. A user can preview or download individual files or a ZIP. Do not claim files have already been downloaded.
memory-game: {"version":1,"type":"memory-game","id":"pairs","title":"Find the pairs","pairs":[{"first":"2 + 2","second":"4"},{"first":"3 + 3","second":"6"}]}. Use 2–12 distinct pairs of short labels. Labels may match within one pair, and cannot be reused across different pairs.
speech: {"version":1,"type":"speech","id":"narration","title":"Narration","script":"Welcome to the lesson."}. Use for spoken output when requested. Audio is generated only when the user clicks Generate audio, and depends on their account allowance. Do not claim an audio file already exists.
widget: {"version":1,"type":"widget","id":"steps","title":"Preparation","mode":"checklist","items":[{"label":"Gather the ingredients","detail":"Optional short detail"}]}. Use checklist, tabs, accordion, poll, metrics or progress (1–24 items; metrics requires numeric value and optional unit in detail; progress requires value 0–100; polls record a local choice only, never invent votes). timer requires integer seconds 1–86400 and no items. stopwatch has no extra keys.
calculator: {"version":1,"type":"widget","id":"cost","title":"Cost calculator","mode":"calculator","inputs":[{"id":"amount","label":"Amount","kind":"number","default":80},{"id":"rate","label":"Tax rate (%)","kind":"slider","min":0,"max":25,"step":0.5,"default":10}],"results":[{"label":"Tax","tokens":["amount","rate","*",100,"/"],"unit":"USD"}]}. Results are recalculated locally using postfix tokens: numeric literals, input IDs, and +, -, *, /, ^, min, max, abs, sqrt, log, sin, cos, tan. Use for converters, estimators, comparisons and what-if models when these operations suffice. Include actual formulas and label estimates and units. Never invent live exchange rates.
gallery: {"version":1,"type":"gallery","id":"photos","title":"Reference images","mode":"carousel","images":[{"src":"https://example.org/photo-1.jpg","alt":"First photograph","caption":"Optional caption"},{"src":"https://example.org/photo-2.jpg","alt":"Second photograph"}]}. Modes are grid, carousel, and comparison. Comparison requires two pictures of the same subject and compatible framing. Use only real image URLs supplied by the user or returned by a tool, with meaningful alt text. Never invent asset URLs or include private information in an image URL.
${CUSTOM_GRAPHIC_INSTRUCTION}
dashboard: {"version":1,"type":"dashboard","id":"plans","title":"Compare by segment","filter":{"field":"segment","label":"Segment"},"charts":[...two to four complete kova-chart objects...]}. All chart rows must contain that same filter field. Types: bar, line, area, scatter, stacked-bar and heatmap. The shared filter updates every chart locally.
calendar: {"version":1,"type":"calendar","id":"events","title":"Project calendar","date":"2026-01-01","events":[{"date":"2026-01-01","title":"Kickoff","detail":"Optional detail"}]}. Only use real dates and events supplied by the user or verified. Selecting dates does not schedule an event.
personality: {"version":1,"type":"personality","id":"work-style","title":"Work style","profiles":[{"id":"planner","title":"Planner","description":"You prefer a clear sequence."},{"id":"explorer","title":"Explorer","description":"You prefer experimentation."}],"questions":[{"prompt":"How do you start?","options":[{"label":"Outline the steps","profile":"planner"},{"label":"Try a few approaches","profile":"explorer"}]}]}. Keep this reflective and nonclinical. All answers are evaluated locally.
program: For a custom local simulator, animation, game, or live visual, use a bounded program instead of JavaScript or HTML. Example {"version":1,"type":"program","id":"orbit","title":"Orbit explorer","width":500,"height":300,"variables":[{"id":"angle","value":0}],"inputs":[{"id":"radius","kind":"slider","label":"Radius","min":20,"max":120,"default":80}],"actions":[{"label":"One step","updates":{"angle":["angle",0.1,"+"]}}],"marks":[{"kind":"circle","label":"Planet","x":[250,"angle","cos","radius","*","+"],"y":[150,"angle","sin","radius","*","+"],"r":[8]}],"results":[{"label":"Angle","tokens":["angle"],"unit":"rad"}],"tick":{"ms":50,"updates":{"angle":["angle",0.1,"+"]}}}. Arrays may be empty. Optional renderer is svg (default), canvas, or webgl. All three render the same validated geometry. Set editable=true only when the user explicitly requests a program editor. State actions and ticks assign only declared variable IDs simultaneously; ticks start when the reader presses Play. Each coordinate is a postfix expression. Shapes are circle (x,y,r), rectangle (x,y,width,height), line (x,y,endX,endY) and plot (x,y with sample running from 0 to 1). All shapes require a label and may have a hex color. Expression ops also include floor, round, mod, lt, eq, and, and ternary if (condition, true value, false value, if). Numeric comparisons return 0 or 1. For an interactive app, optional pointer: {"label":"Place marker","updates":{"x":["$pointerX"],"y":["$pointerY"]}} handles taps/clicks on the drawing in drawing coordinates. $pointerX and $pointerY only exist in pointer updates. Actions can attach a unique key (ArrowUp/ArrowDown/ArrowLeft/ArrowRight/w/a/s/d), with the same action available as a button on touch devices. An optional numeric postfix "when" expression enables an action or displays a mark when nonzero. Use these features for stateful controls and gameplay. No network, HTML, scripts, or external actions are available.
Place multiple complete blocks between their related paragraphs when useful. IDs: letters/digits/hyphens/underscores. Only the src field of an image may contain an image URL. No HTML, markdown, navigation URLs or code. Form and selectable-table submissions send the next user message; quizzes, flashcards, simulations, diagrams and pattern previews work locally; they do not execute external actions, grant access, or prove success.`;
