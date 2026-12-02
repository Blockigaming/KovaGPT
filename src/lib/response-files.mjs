/**
 * Files in a response are fenced code blocks whose opening line names a file:
 *   ```html filename="game.html"
 * They render as a file card and open in the side preview pane.
 */

const FILENAME = /\b(?:filename|file)=(["'])(.*?)\1|\b(?:filename|file)=([^\s`]+)/u;

/** Same rules as the visible download name: no paths, control or reserved characters. */
export function safeResponseFilename(value) {
  const name = String(value ?? "")
    .split(/[\\/]/)
    .pop();
  const cleaned = Array.from(name ?? "")
    .filter(
      (character) =>
        character.charCodeAt(0) >= 32 &&
        character.charCodeAt(0) !== 127 &&
        !'<>:"|?*'.includes(character),
    )
    .join("")
    .trim()
    .replace(/^\.{2,}/u, "")
    .replace(/[. ]+$/u, "");
  if (!cleaned) return "output.txt";
  // Keep conventional dotfiles and the suffix of long names.
  if (cleaned.length <= 160) return cleaned;
  const suffix = /\.[a-z0-9]{1,24}$/iu.exec(cleaned)?.[0] ?? "";
  return cleaned.slice(0, 160 - suffix.length).trimEnd() + suffix;
}

/** Filename named on a fence's opening line, if any. */
export function fenceFilename(infoLine) {
  const match = FILENAME.exec(String(infoLine ?? ""));
  return match ? safeResponseFilename(match[2] || match[3]) : null;
}

/** Every named file in a Markdown response, in order. Unclosed fences are still streaming. */
export function extractResponseFiles(markdown, request = "") {
  const files = [];
  const describe = (file, complete) =>
    describeFile(file.name, file.language, file.lines.join("\n"), complete, request);
  let open = null;
  const lines = String(markdown ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open && marker) {
      const info = marker[2].trim();
      const language = (info.split(/\s+/)[0] || "").replace(/[{}]/g, "").toLowerCase();
      open = {
        fence: marker[1],
        language,
        name: language.startsWith("kova-") ? null : fenceFilename(info),
        lines: [],
      };
    } else if (
      open &&
      marker &&
      marker[1][0] === open.fence[0] &&
      marker[1].length >= open.fence.length &&
      !marker[2].trim()
    ) {
      if (open.name) files.push(describe(open, true));
      open = null;
    } else if (open) open.lines.push(line);
  }
  if (open?.name) files.push(describe(open, false));
  return files;
}

const BASENAME_LANGUAGE = {
  Dockerfile: "dockerfile",
  Containerfile: "dockerfile",
  Makefile: "makefile",
  GNUmakefile: "makefile",
  CMakeLists: "cmake",
  Gemfile: "ruby",
  Rakefile: "ruby",
  Jenkinsfile: "groovy",
  Vagrantfile: "ruby",
  Procfile: "text",
  ".gitignore": "gitignore",
  ".gitattributes": "gitattributes",
  ".env": "dotenv",
  ".editorconfig": "ini",
};

const EXTENSION_LANGUAGE = {
  html: "html",
  htm: "html",
  svg: "svg",
  md: "markdown",
  markdown: "markdown",
  css: "css",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  json: "json",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cs: "csharp",
  php: "php",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  sql: "sql",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  csv: "csv",
  tsv: "tsv",
  txt: "text",
  pdf: "pdf",
  docx: "docx",
  pptx: "pptx",
  xlsx: "xlsx",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  csx: "csharp",
  fs: "fsharp",
  fsx: "fsharp",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  gleam: "gleam",
  hs: "haskell",
  lhs: "haskell",
  ml: "ocaml",
  mli: "ocaml",
  clj: "clojure",
  cljs: "clojure",
  lisp: "lisp",
  scm: "scheme",
  rkt: "racket",
  r: "r",
  jl: "julia",
  lua: "lua",
  dart: "dart",
  zig: "zig",
  nim: "nim",
  v: "verilog",
  sv: "systemverilog",
  vhd: "vhdl",
  asm: "assembly",
  s: "assembly",
  cob: "cobol",
  cbl: "cobol",
  f90: "fortran",
  sol: "solidity",
  move: "move",
  scala: "scala",
  groovy: "groovy",
  ps1: "powershell",
  bat: "batch",
  cmd: "batch",
  fish: "fish",
  svelte: "svelte",
  vue: "vue",
  astro: "astro",
  proto: "protobuf",
  graphql: "graphql",
  tf: "hcl",
  nix: "nix",
};

const LANGUAGE_LABEL = {
  html: "HTML",
  svg: "SVG",
  markdown: "Markdown",
  css: "CSS",
  javascript: "JavaScript",
  jsx: "JSX",
  typescript: "TypeScript",
  tsx: "TSX",
  json: "JSON",
  python: "Python",
  ruby: "Ruby",
  go: "Go",
  rust: "Rust",
  java: "Java",
  kotlin: "Kotlin",
  swift: "Swift",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  php: "PHP",
  shell: "Shell",
  sql: "SQL",
  yaml: "YAML",
  toml: "TOML",
  xml: "XML",
  csv: "CSV",
  tsv: "TSV",
  text: "Text",
  pdf: "PDF",
  docx: "Word",
  pptx: "PowerPoint",
  xlsx: "Excel",
  fsharp: "F#",
  dockerfile: "Dockerfile",
  makefile: "Makefile",
  cmake: "CMake",
  powershell: "PowerShell",
  graphql: "GraphQL",
  ocaml: "OCaml",
  cobol: "COBOL",
  verilog: "Verilog",
  systemverilog: "SystemVerilog",
  vhdl: "VHDL",
};

const MIME = {
  html: "text/html",
  svg: "image/svg+xml",
  markdown: "text/markdown",
  css: "text/css",
  javascript: "text/javascript",
  json: "application/json",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  xml: "application/xml",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Language, labels and preview support for a named file. */
export function describeFile(name, fenceLanguage, content, complete = true, request = "") {
  const generic =
    /^(?:untitled|artifact|output|file|generated[-_ ]?file|snippet)(\.[a-z0-9]+)$/iu.exec(name);
  if (generic) {
    const explicitName = request.match(
      /\b(?:named|called|filename\s*[:=])\s*["'`]?(\b[\w.-]+\.[a-z0-9]+)\b/iu,
    )?.[1];
    const heading =
      /<title[^>]*>([^<]+)<\/title>/iu.exec(content)?.[1] ??
      /^#{1,3}\s+([^\n]+)/mu.exec(content)?.[1];
    const subject = (heading ?? request.slice(0, 240))
      .replace(
        /^(?:(?:please|can|could|you|make|me|write|build|create|generate|a|an|the)\s+)+/iu,
        "",
      )
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 7)
      .join("-")
      .toLowerCase();
    if (explicitName) name = safeResponseFilename(explicitName);
    else if (subject) name = safeResponseFilename(subject.slice(0, 90) + generic[1]);
  }
  const extension = /\.([a-z0-9]+)$/iu.exec(name)?.[1]?.toLowerCase() ?? "";
  const basename = /^\.?[^.]+/u.exec(name)?.[0] ?? name;
  const language =
    (Object.hasOwn(BASENAME_LANGUAGE, basename) ? BASENAME_LANGUAGE[basename] : undefined) ??
    (Object.hasOwn(EXTENSION_LANGUAGE, extension) ? EXTENSION_LANGUAGE[extension] : undefined) ??
    (Object.hasOwn(EXTENSION_LANGUAGE, fenceLanguage)
      ? EXTENSION_LANGUAGE[fenceLanguage]
      : undefined) ??
    (fenceLanguage &&
    !["text", "plaintext", "txt"].includes(fenceLanguage) &&
    /^[a-z0-9+#.-]{1,24}$/u.test(fenceLanguage)
      ? fenceLanguage
      : extension || "text");
  const languageLabel =
    (Object.hasOwn(LANGUAGE_LABEL, language) ? LANGUAGE_LABEL[language] : undefined) ??
    (fenceLanguage ? language.toUpperCase() : extension.toUpperCase() || "Text");
  const writing = ["markdown", "text", "pdf", "docx", "pptx", "xlsx"].includes(language);
  const preview =
    language === "pdf" ||
    (Boolean(content.trim()) &&
      ["html", "svg", "markdown", "docx", "pptx", "xlsx", "csv", "tsv"].includes(language));
  const stem =
    name
      .replace(/\.[^.]+$/u, "")
      .replace(/[-_]+/gu, " ")
      .trim() || name;
  return {
    name,
    title: stem.charAt(0).toUpperCase() + stem.slice(1),
    language,
    languageLabel,
    category: writing ? "Document" : "Code",
    preview,
    mime:
      language === "pdf"
        ? "application/pdf"
        : (Object.hasOwn(MIME, language) ? MIME[language] : "text/plain") + ";charset=utf-8",
    content,
    complete,
    lines: content ? content.split("\n").length : 0,
  };
}

/** One-line summary for the activity row above a response that created files. */
export function summarizeCreatedFiles(files) {
  const names = [
    ...new Set(
      files
        .filter((file) => file.complete && (file.content.trim() || file.language === "pdf"))
        .map((file) => file.name),
    ),
  ];
  if (!names.length) return null;
  return names.length === 1 ? "Created a file" : `Created ${names.length} files`;
}

const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * A preview document for a sandboxed iframe (sandbox="allow-scripts", never
 * allow-same-origin): an opaque origin with no cookies, storage, network, forms,
 * popups or top-level navigation. The policy is injected first so it applies before
 * any of the file's own markup.
 */
export function buildFilePreviewDocument(file) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  if (file.language === "svg") {
    return `<!doctype html><html><head><meta charset="utf-8">${meta.replace("script-src 'unsafe-inline'", "script-src 'none'")}<style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100vh}</style></head><body>${file.content.replace(/<script\b[\s\S]*?<\/script>/giu, "")}</body></html>`;
  }
  // The policy always comes first, even if the file's markup tries to hide its own <head>
  // in a comment; the parser then merges the file's <html>/<head> into this document.
  const source = file.content.replace(/^\s*<!doctype[^>]*>/iu, "");
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${meta}${source}`;
}
