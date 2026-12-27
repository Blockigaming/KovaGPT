// Shared by the detail page and composer. Keep the composer independent of the full catalog.
type Palette = readonly [
  onLight: string,
  onDark: string,
  shadow: string,
  glow: string,
  highlight: string,
];

const palettes: Readonly<Record<string, Palette>> = {
  box: ["#1055a5", "#91c9ff", "#041c4f", "#1277cc", "#96def4"],
  calendly: ["#144eb4", "#a0c6ff", "#022565", "#2052da", "#00ced1"],
  canva: ["#046470", "#7de6e8", "#1d1766", "#7244ce", "#05d8cb"],
  etoro: ["#036035", "#8deba2", "#0d3522", "#378436", "#b6e792"],
  excalidraw: ["#5445b3", "#c4b9ff", "#2b1f60", "#5950c2", "#e3b2ec"],
  figma: ["#6333a9", "#dbb1ff", "#411366", "#f04d4e", "#34bec1"],
  gamma: ["#3d4aa7", "#bfc6ff", "#17144f", "#4371d9", "#ec93d7"],
  github: ["#493983", "#cbbcff", "#090e18", "#593c9d", "#629899"],
  gmail: ["#a52e25", "#ffb0ab", "#451624", "#b5363c", "#f6bb69"],
  "google-bigquery": ["#264ea4", "#9dc9ff", "#142152", "#4784df", "#b4beff"],
  "google-calendar": ["#2853a2", "#a4ceff", "#051e52", "#3e80e7", "#89d9a8"],
  "google-docs": ["#2053b4", "#9ecaff", "#07245a", "#316fcb", "#87cffe"],
  "google-drive": ["#006455", "#78ecd0", "#072f33", "#14725e", "#82ecc0"],
  granola: ["#386229", "#bce08f", "#18230d", "#5c6c35", "#ecd889"],
  "hyperframes-heygen": ["#006149", "#8deac9", "#053c3d", "#12ada1", "#a5ecbe"],
  "interactive-brokers": ["#9d222d", "#ffa5ab", "#370f18", "#b51932", "#a499ab"],
  linear: ["#4546a1", "#bec1fe", "#161539", "#4949a3", "#97a2ee"],
  meltwater: ["#056169", "#8adfe9", "#012d3e", "#107480", "#62aee4"],
  "ms-teams": ["#494292", "#bfc0fa", "#221c51", "#534eb1", "#a9b4ff"],
  mixpanel: ["#6435a8", "#dcb4ff", "#2d174c", "#813ede", "#d695e9"],
  notion: ["#373737", "#e5e4e2", "#191918", "#525354", "#c9c0aa"],
  onedrive: ["#07549a", "#96d7ff", "#072854", "#1962c0", "#68cefb"],
  outlook: ["#005794", "#98d5ff", "#011942", "#035bb5", "#00bdea"],
  "outlook-calendar": ["#1850a6", "#a9c4ff", "#092858", "#335cd4", "#90adb8"],
  salesforce: ["#005e88", "#96ddff", "#052754", "#1081c3", "#a0e1fd"],
  "sp-global": ["#a60031", "#ffa4c0", "#300718", "#b72149", "#d58489"],
  sharepoint: ["#006259", "#8ae2da", "#042c38", "#007a83", "#45bca2"],
  stripe: ["#4d3ec2", "#bab8ff", "#171456", "#6551e6", "#f584b6"],
  vercel: ["#303035", "#e5e5ef", "#06080c", "#384655", "#c1c5d8"],
  webull: ["#164db2", "#9bbcff", "#081752", "#154fe2", "#61d4f0"],
  wix: ["#684905", "#f2d98e", "#211d12", "#796131", "#e1a935"],
  "custom-mcp": ["#434955", "#c9d2e6", "#111424", "#455569", "#989db9"],
  tana: ["#005d91", "#a1daff", "#05354a", "#177fb9", "#6ee8c4"],
  slack: ["#802463", "#f4afdf", "#351137", "#96396a", "#5ad0cb"],
  plaid: ["#006171", "#93e0ef", "#062836", "#0c7385", "#d6ae64"],
  oura: ["#535055", "#e0d8d0", "#242325", "#625753", "#cea583"],
  "apple-health": ["#af1641", "#ffb0ca", "#510620", "#d72d53", "#ffac93"],
  "android-health-connect": ["#16643e", "#9cdeb3", "#0c3346", "#1b7f69", "#79b3f3"],
};

export function getConnectionColors(id: string) {
  const [accentLight, accentDark, shadow, glow, highlight] = Object.hasOwn(palettes, id)
    ? palettes[id]
    : palettes["custom-mcp"];
  // Drive uses overlapping paper folds. Keep the center dark behind the example text.
  if (id === "google-drive") {
    const background = [
      "linear-gradient(132deg, #ffe19b, #ec9b4f 9%, transparent 9.2%)",
      "linear-gradient(48deg, #4575cc 3%, #75cafa 15%, transparent 15.2%)",
      "linear-gradient(228deg, #55dba7 5%, #179c85 19%, transparent 19.2%)",
      "linear-gradient(312deg, #f98269 2%, #e35649 8%, transparent 8.2%)",
      `linear-gradient(132deg, ${highlight} 3%, ${glow} 22%, ${shadow} 22.2%, #10252c 70%, ${glow})`,
    ].join(", ");
    return { accentLight, accentDark, background };
  }

  const background = [
    `radial-gradient(ellipse 42% 65% at 28% 28%, ${highlight}70, transparent 85%)`,
    `radial-gradient(ellipse 40% 100% at 96% 80%, ${highlight}55, transparent 86%)`,
    `radial-gradient(ellipse 68% 56% at 55% 100%, ${glow}ab, transparent 90%)`,
    `linear-gradient(120deg, ${shadow}, ${shadow} 48%, ${glow})`,
  ].join(", ");
  return { accentLight, accentDark, background };
}
