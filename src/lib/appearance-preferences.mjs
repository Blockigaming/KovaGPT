// Appearance is a bounded slice of principal-scoped device preferences.
// Never use the full Settings default to reset it: that would clear responses.
export const APPEARANCE_DEFAULTS = Object.freeze({
  interfaceSize: 100,
  settingsNavigationWidth: 280,
  interfaceAccent: "",
  interfaceAccentSecondary: "",
  interfaceColors: {},
  interfaceFont: "system",
  mode: "dark",
  readingSize: 16,
  readingWidth: 760,
  density: "comfortable",
  motion: "full",
  contrast: "system",
});

export function resetAppearance(settings) {
  return { ...settings, ...APPEARANCE_DEFAULTS };
}

export function appearanceValues(settings) {
  return {
    interfaceFont: ["system", "serif", "mono"].includes(settings.interfaceFont)
      ? settings.interfaceFont
      : "system",
    interfaceColors: Object.fromEntries(
      [
        "background",
        "foreground",
        "card",
        "border",
        "sidebar",
        "muted",
        "muted-foreground",
        "accent",
      ].flatMap((key) =>
        /^#[0-9a-f]{6}$/i.test(settings.interfaceColors?.[key] ?? "")
          ? [[key, settings.interfaceColors[key]]]
          : [],
      ),
    ),
    interfaceSize: Number.isFinite(settings.interfaceSize)
      ? Math.min(125, Math.max(85, settings.interfaceSize))
      : 100,
    settingsNavigationWidth: Number.isFinite(settings.settingsNavigationWidth)
      ? Math.min(440, Math.max(200, settings.settingsNavigationWidth))
      : APPEARANCE_DEFAULTS.settingsNavigationWidth,
    interfaceAccent: /^#[0-9a-f]{6}$/i.test(settings.interfaceAccent ?? "")
      ? settings.interfaceAccent
      : "",
    interfaceAccentSecondary: /^#[0-9a-f]{6}$/i.test(settings.interfaceAccentSecondary ?? "")
      ? settings.interfaceAccentSecondary
      : "",
    mode: ["dark", "light", "system"].includes(settings.mode) ? settings.mode : "dark",
    readingSize: [16, 18, 20].includes(settings.readingSize) ? settings.readingSize : 16,
    readingWidth: [680, 760, 900].includes(settings.readingWidth) ? settings.readingWidth : 760,
    density: settings.density === "compact" ? "compact" : "comfortable",
    motion: settings.motion === "reduced" ? "reduced" : "full",
    contrast: settings.contrast === "high" ? "high" : "system",
  };
}

/** Turns an rgb()/rgba() or hex color string into #rrggbb, or "" when it can't. */
export function colorToHex(color) {
  const value = String(color ?? "").trim();
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const digits =
      hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join("") : hex[1];
    return `#${digits.toLowerCase()}`;
  }
  const rgb = value.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*\.?\d+%?))?\s*\)$/i,
  );
  if (!rgb) return "";
  if (rgb[4] !== undefined && parseFloat(rgb[4]) === 0) return "";
  return `#${rgb
    .slice(1, 4)
    .map((part) =>
      Math.max(0, Math.min(255, Math.round(Number(part))))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * Reads the color a theme token shows right now, as #rrggbb, so the color
 * pickers in Appearance start from the real color instead of a placeholder.
 */
export function currentThemeColor(root, token) {
  const view = root?.ownerDocument?.defaultView;
  if (!view) return "";
  const probe = root.ownerDocument.createElement("span");
  probe.style.color = `var(--${token})`;
  probe.style.display = "none";
  root.appendChild(probe);
  const computed = view.getComputedStyle(probe).color;
  probe.remove();
  const direct = colorToHex(computed);
  if (direct) return direct;
  const canvas = root.ownerDocument.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext?.("2d", { willReadFrequently: true });
  if (!context || !view.CSS?.supports?.("color", computed)) return "";
  context.fillStyle = computed;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return alpha === 0 ? "" : colorToHex(`rgb(${red}, ${green}, ${blue})`);
}

function luminance(color) {
  const channels = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(background, foreground) {
  const surface = luminance(background) + 0.05;
  const text = luminance(foreground) + 0.05;
  return Math.max(surface, text) / Math.min(surface, text);
}

function readableAccent(background, accent) {
  if (contrastRatio(background, accent) >= 4.5) return accent;
  const target = readableTextColor(background, "#ffffff") === "#ffffff" ? 255 : 0;
  const channels = [1, 3, 5].map((offset) => parseInt(accent.slice(offset, offset + 2), 16));
  for (let step = 1; step <= 20; step++) {
    const color =
      "#" +
      channels
        .map((value) =>
          Math.round(value + ((target - value) * step) / 20)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    if (contrastRatio(background, color) >= 4.5) return color;
  }
  return target ? "#ffffff" : "#000000";
}

export function readableTextColor(background, foreground) {
  if (!/^#[0-9a-f]{6}$/i.test(background) || !/^#[0-9a-f]{6}$/i.test(foreground)) return foreground;
  if (contrastRatio(background, foreground) >= 4.5) return foreground;
  const surface = luminance(background) + 0.05;
  return surface / 0.05 >= 1.05 / surface ? "#000000" : "#ffffff";
}

function contrast(first, second) {
  const a = luminance(first) + 0.05;
  const b = luminance(second) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

function mix(color, target, amount) {
  return `#${[1, 3, 5]
    .map((offset) => {
      const from = parseInt(color.slice(offset, offset + 2), 16);
      const to = parseInt(target.slice(offset, offset + 2), 16);
      return Math.round(from + (to - from) * amount)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/**
 * Keeps an accent's hue but darkens it on a light page (or lightens it on a
 * dark one) until text in that color reads at 4.5:1, so a yellow accent does
 * not leave highlighted words yellow on white.
 */
export function readableAccentText(accent, background) {
  if (!/^#[0-9a-f]{6}$/i.test(accent) || !/^#[0-9a-f]{6}$/i.test(background)) return accent;
  const target = luminance(background) > 0.18 ? "#000000" : "#ffffff";
  for (let step = 0; step <= 20; step += 1) {
    const color = mix(accent.toLowerCase(), target, step / 20);
    if (contrast(color, background) >= 4.5) return color;
  }
  return target;
}

// Gray rows and cards that accent-colored text and links sit on in each mode.
const LIGHT_TEXT_SURFACES = ["#ffffff", "#e8e8e8"];
const DARK_TEXT_SURFACES = ["#191919", "#303030", "#3d3d3d"];

/**
 * The accent as text (links, a selected chip) on every surface it appears on,
 * including a chip tinted 15% with the accent itself, at 4.5:1 on all of them.
 */
function readableAccentOnSurfaces(accent, surfaces) {
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return accent;
  const color = accent.toLowerCase();
  const all = surfaces.flatMap((surface) => [surface, mix(surface, color, 0.15)]);
  const target = luminance(surfaces[0]) > 0.18 ? "#000000" : "#ffffff";
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mix(color, target, step / 20);
    if (all.every((surface) => contrast(candidate, surface) >= 4.5)) return candidate;
  }
  return target;
}

const textSurfaces = [
  ["background", "foreground"],
  ["background", "muted-foreground"],
  ["card", "card-foreground"],
  ["popover", "popover-foreground"],
  ["sidebar", "sidebar-foreground"],
  ["accent", "accent-foreground"],
  ["secondary", "secondary-foreground"],
  ["primary", "primary-foreground"],
];

function applyReadableColors(root, values) {
  const computed = root.ownerDocument?.defaultView?.getComputedStyle(root);
  for (const token of new Set(textSurfaces.map(([, foreground]) => foreground))) {
    if (values.interfaceColors[token])
      root.style.setProperty(`--${token}`, values.interfaceColors[token]);
    else root.style.removeProperty(`--${token}`);
  }
  if (values.interfaceAccent) {
    // The accent is the button color in light and dark mode alike, so its text
    // color comes from the accent itself. Reading the current theme's text
    // color kept white text on a yellow accent after a switch to light mode.
    root.style.setProperty(
      "--primary-foreground",
      readableTextColor(values.interfaceAccent, "#ffffff"),
    );
  }
  if (!computed || !(Object.keys(values.interfaceColors).length || values.interfaceAccent)) return;

  for (const [surface, foreground] of textSurfaces) {
    if (
      !values.interfaceColors[surface] &&
      !values.interfaceColors.foreground &&
      !values.interfaceColors[foreground] &&
      !(surface === "primary" && values.interfaceAccent)
    )
      continue;
    if (surface === "primary" && values.interfaceAccent) continue;
    const background = computed.getPropertyValue(`--${surface}`).trim();
    const color = computed.getPropertyValue(`--${foreground}`).trim();
    const readable = readableTextColor(background, color);
    if (readable !== color) root.style.setProperty(`--${foreground}`, readable);
  }
}

export function applyReadingPreferences(root, settings) {
  const values = appearanceValues(settings);
  const fonts = {
    system: "ui-sans-serif, system-ui, sans-serif",
    serif: "Georgia, serif",
    mono: "ui-monospace, monospace",
  };
  root.style.setProperty("--font-ui", fonts[values.interfaceFont]);
  for (const key of [
    "background",
    "foreground",
    "card",
    "border",
    "sidebar",
    "muted",
    "muted-foreground",
    "accent",
  ]) {
    if (values.interfaceColors[key])
      root.style.setProperty(`--${key}`, values.interfaceColors[key]);
    else root.style.removeProperty(`--${key}`);
  }
  if (values.interfaceColors.sidebar)
    root.style.setProperty("--kova-sidebar-custom-background", values.interfaceColors.sidebar);
  else root.style.removeProperty("--kova-sidebar-custom-background");
  if (values.interfaceAccentSecondary)
    root.style.setProperty("--kova-message-accent-secondary", values.interfaceAccentSecondary);
  else root.style.removeProperty("--kova-message-accent-secondary");
  root.style.setProperty("--kova-interface-scale", String(values.interfaceSize / 100));
  root.style.setProperty("--kova-settings-navigation-width", `${values.settingsNavigationWidth}px`);
  for (const token of ["--primary", "--ring", "--kova-message-accent"]) {
    if (values.interfaceAccent) root.style.setProperty(token, values.interfaceAccent);
    else root.style.removeProperty(token);
  }
  for (const [mode, surface] of [
    ["light", "#ffffff"],
    ["dark", "#191919"],
    ["phone-dark", "#111111"],
  ]) {
    const token = `--kova-reading-accent-${mode}`;
    if (values.interfaceAccent || values.interfaceColors.background) {
      root.style.setProperty(
        token,
        readableAccent(
          values.interfaceColors.background ?? surface,
          values.interfaceAccent || (mode === "light" ? "#245eaf" : "#7cc4ff"),
        ),
      );
    } else root.style.removeProperty(token);
  }
  if (values.interfaceAccent) {
    root.style.setProperty(
      "--kova-message-accent-text",
      readableTextColor(values.interfaceAccent, "#ffffff"),
    );
    const custom = values.interfaceColors.background;
    const surfaces = ["card", "secondary", "muted", "accent"]
      .map((key) => values.interfaceColors[key])
      .filter((color) => /^#[0-9a-f]{6}$/i.test(color ?? ""));
    // Highlighted words and accent-colored text sit on the page, gray cards
    // (the appearance preview) and accent-tinted chips alike.
    const light = readableAccentOnSurfaces(
      values.interfaceAccent,
      custom ? [custom, ...surfaces] : [...LIGHT_TEXT_SURFACES, ...surfaces],
    );
    const dark = readableAccentOnSurfaces(
      values.interfaceAccent,
      custom ? [custom, ...surfaces] : [...DARK_TEXT_SURFACES, ...surfaces],
    );
    root.style.setProperty("--kova-reading-accent-light", light);
    root.style.setProperty("--kova-reading-accent-dark", dark);
    root.style.setProperty("--kova-primary-text-light", light);
    root.style.setProperty("--kova-primary-text-dark", dark);
    root.dataset.kovaAccent = "custom";
  } else {
    root.style.removeProperty("--kova-primary-text-light");
    root.style.removeProperty("--kova-primary-text-dark");
    delete root.dataset.kovaAccent;
    root.style.removeProperty("--kova-message-accent-text");
    root.style.removeProperty("--kova-reading-accent-light");
    root.style.removeProperty("--kova-reading-accent-dark");
  }
  applyReadableColors(root, values);
  root.style.setProperty("--kova-reading-size", `${values.readingSize}px`);
  // One shared column token preserves the saved 680/760/900 preferences.
  root.style.setProperty("--kova-reading-width", `${values.readingWidth}px`);
  root.dataset.kovaDensity = values.density;
  root.dataset.kovaMotion = values.motion;
  root.dataset.kovaContrast = values.contrast;
}
