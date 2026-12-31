import {
  createContext,
  lazy,
  Suspense,
  memo,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComponentProps, ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { ResponseImage } from "./ResponseImage";
import type { ChatImageActions } from "./ChatImage";
import type { Components, ExtraProps } from "react-markdown";
import type { Element, Root, RootContent } from "hast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkInlineMarks from "@/lib/remark-inline-marks.mjs";
import rehypeKatex from "rehype-katex";
import { Check, Copy, Download } from "lucide-react";
import type { ResponseSource } from "@/lib/response-sources";
import "katex/dist/katex.min.css";
import "./response-output-blocks.css";
import { observeTableOverflow } from "@/lib/table-overflow";
import { describeFile, type ResponseFile } from "@/lib/response-files.mjs";
import { ResponseFileCard } from "./ResponseFileCard";
import { tableModelFromHast } from "@/lib/response-table.mjs";

// Code colours, table sorting, diagrams and media load together, after the reply renders.
const ResponseEnhanced = lazy(() => import("./response-enhanced/ResponseEnhanced"));
const MEDIA_LINK = /\.(mp3|wav|ogg|oga|m4a|aac|flac|mp4|webm|mov|m4v|ogv)(?:[?#]|$)/iu;

declare module "hast" {
  interface ElementData {
    kovaTextOutput?: string;
    kovaLinkedImage?: boolean;
    kovaOutputLabel?: string;
    kovaWritingLabel?: string;
    kovaCodeFilename?: string;
    kovaCodeComplete?: boolean;
  }
}

function ResponseTable({ children }: { children?: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const cueId = useId();
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    if (!container.current || !table.current) return;
    return observeTableOverflow(container.current, table.current, (value) =>
      setOverflow(value.overflow),
    );
  }, [children]);
  return (
    <div className="kova-table-container">
      <div
        ref={container}
        className="kova-table-scroll"
        role="region"
        aria-label="Scrollable comparison table"
        aria-describedby={overflow ? cueId : undefined}
        tabIndex={0}
      >
        <table ref={table}>{children}</table>
      </div>
      {overflow && (
        <p id={cueId} className="kova-table-overflow-cue">
          More columns are available. Scroll horizontally to read the table.
        </p>
      )}
    </div>
  );
}

type CopyState = "idle" | "copying" | "copied" | "error";

export function ResponseContentBox({
  text,
  kind = "text",
  label = "Text",
  filename,
  children,
  writeClipboard = (value: string) => navigator.clipboard.writeText(value),
}: {
  text: string;
  kind?: "text" | "code";
  label?: string;
  filename?: string;
  children: ReactNode;
  writeClipboard?: (value: string) => Promise<void>;
}) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const errorId = useId();
  const contentId = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const inner = useRef<HTMLDivElement>(null);
  const expandable = text.split(/\r?\n/).length > 20 || overflow;
  const collapsed = expandable && !expanded;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempt = useRef(0);
  const pending = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setCopyState("idle");
    pending.current = false;
    return () => {
      attempt.current += 1;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [text]);
  useEffect(() => {
    const element = inner.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 24;
      const limit = lineHeight * 20;
      setOverflow(kind === "text" && element.scrollHeight > limit + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, kind]);
  const copy = async () => {
    if (pending.current) return;
    pending.current = true;
    const current = ++attempt.current;
    if (timer.current) clearTimeout(timer.current);
    setCopyState("copying");
    try {
      await writeClipboard(text);
      if (attempt.current !== current) return;
      setCopyState("copied");
      timer.current = setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      if (attempt.current === current) setCopyState("error");
    } finally {
      if (attempt.current === current) pending.current = false;
    }
  };
  const select = () => {
    if (!content.current) return;
    setExpanded(true);
    const range = document.createRange();
    range.selectNodeContents(content.current);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    content.current.focus();
  };
  const download = () => {
    if (!filename) return;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = safeOutputFilename(filename);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <section
      className="kova-response-output"
      data-output-kind={kind}
      aria-label={filename || label}
    >
      <header className="kova-response-output-header">
        <span className="kova-response-output-label">{label}</span>
        {filename && <span className="kova-response-output-language">{filename}</span>}
      </header>
      <div
        ref={content}
        id={contentId}
        className="kova-response-output-content"
        data-collapsed={collapsed || undefined}
        onFocusCapture={() => setExpanded(true)}
        tabIndex={copyState === "error" ? 0 : undefined}
      >
        <div ref={inner} className="kova-response-output-inner">
          {children}
        </div>
      </div>
      {expandable && (
        <button
          type="button"
          className="kova-response-output-toggle"
          aria-expanded={!collapsed}
          aria-controls={contentId}
          onClick={() => setExpanded((value) => !value)}
        >
          {collapsed ? "Show more" : "Show less"}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d={collapsed ? "M4 6l4 4 4-4" : "M4 10l4-4 4 4"}
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      <div className="kova-response-copy-panel">
        <button
          type="button"
          onClick={() => void copy()}
          disabled={copyState === "copying"}
          className="kova-response-copy-button"
          aria-describedby={copyState === "error" ? errorId : undefined}
          aria-label={
            copyState === "copied"
              ? "Copied"
              : copyState === "error"
                ? "Couldn’t copy. Retry"
                : `Copy ${kind}`
          }
        >
          {copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span className="kova-copy-label-stack">
            <span className="kova-copy-label-reserve" aria-hidden="true">
              Couldn’t copy
            </span>
            <span className="kova-copy-label-reserve" aria-hidden="true">
              Copying…
            </span>
            <span className="kova-copy-label-reserve" aria-hidden="true">
              Copy {kind}
            </span>
            <span>
              {copyState === "copied" ? (
                "Copied"
              ) : copyState === "copying" ? (
                "Copying…"
              ) : copyState === "error" ? (
                "Couldn’t copy"
              ) : (
                <>
                  <span className="kova-copy-desktop-label">Copy</span>
                  <span className="kova-copy-mobile-label">Copy {kind}</span>
                </>
              )}
            </span>
          </span>
        </button>
        {filename && (
          <button type="button" className="kova-response-download-button" onClick={download}>
            <Download aria-hidden="true" /> Download file
          </button>
        )}
      </div>
      <span role="status" className="sr-only">
        {copyState === "copied" ? `${kind === "code" ? "Code" : "Text"} copied.` : ""}
      </span>
      {copyState === "error" && (
        <div id={errorId} role="alert" className="kova-response-copy-error">
          Couldn’t copy. The content is still selectable.{" "}
          <button type="button" onClick={select}>
            Select content
          </button>
        </div>
      )}
    </section>
  );
}

function safeOutputFilename(value: string) {
  const name = value.split(/[\\/]/).pop() || "";
  return (
    Array.from(name)
      .filter(
        (character) =>
          character.charCodeAt(0) >= 32 &&
          character.charCodeAt(0) !== 127 &&
          !'<>:"|?*'.includes(character),
      )
      .join("")
      .replace(/^\.+/, "")
      .trim()
      .slice(0, 160) || "output.txt"
  );
}

const writingLanguages = new Set([
  "writing",
  "draft",
  "email",
  "message",
  "prompt",
  "letter",
  "document",
  "essay",
  "article",
  "prose",
  "paragraph",
  "report",
  "speech",
  "text",
  "plaintext",
  "chemical-formulas",
  "equations",
  "poem",
  "story",
  "outline",
  "checklist",
]);

function outputLabel(language: string, custom?: string) {
  const key = language.toLowerCase();
  const aliases: Record<string, string> = {
    bash: "Bash",
    sh: "Shell",
    shell: "Shell",
    js: "JavaScript",
    javascript: "JavaScript",
    ts: "TypeScript",
    typescript: "TypeScript",
    jsx: "JSX",
    tsx: "TSX",
    python: "Python",
    py: "Python",
    html: "HTML",
    css: "CSS",
    sql: "SQL",
    json: "JSON",
    yaml: "YAML",
    yml: "YAML",
    xml: "XML",
    cpp: "C++",
    csharp: "C#",
    powershell: "PowerShell",
    "chemical-formulas": "Chemical Formulas",
    plaintext: "Text",
    text: "Text",
  };
  const validLabel = /^[\p{L}\p{N}+#.-]{1,24}(?: [\p{L}\p{N}+#.-]{1,24})?$/u;
  if (custom && validLabel.test(custom)) return custom;
  if (aliases[key]) return aliases[key];
  if (!/^[a-z0-9+#.-]{1,24}$/i.test(language)) return "Code";
  return language[0].toUpperCase() + language.slice(1);
}
function MarkdownPre({ node, children, ...props }: ComponentProps<"pre"> & ExtraProps) {
  const { onOpenFile, activeFileName, fileInterrupted } = useContext(MarkdownActionsContext);
  const code = node?.children.length === 1 ? node.children[0] : undefined;
  if (
    code?.type !== "element" ||
    code.tagName !== "code" ||
    code.children.some((child) => child.type !== "text")
  ) {
    return (
      <pre {...props} tabIndex={0}>
        {children}
      </pre>
    );
  }
  const className = Array.isArray(code.properties.className)
    ? code.properties.className.join(" ")
    : String(code.properties.className || "");
  const language = /(?:^|\s)language-([^\s]+)/.exec(className)?.[1] ?? "text";
  const text = code.children
    .map((child) => (child.type === "text" ? child.value : ""))
    .join("")
    .replace(/\n$/, "");
  const officeLabel = {
    "kova-docx": "Document",
    "kova-pptx": "Presentation",
    "kova-xlsx": "Spreadsheet",
  }[language];
  const writing = Boolean(officeLabel) || writingLanguages.has(language.toLowerCase());
  const filename = node?.data?.kovaCodeFilename;
  if (language.toLowerCase() === "mermaid" && !filename)
    return (
      <Suspense
        fallback={
          <pre tabIndex={0} aria-label="Diagram source">
            <code>{text}</code>
          </pre>
        }
      >
        <ResponseEnhanced kind="diagram" source={text} />
      </Suspense>
    );
  if (filename && !officeLabel && onOpenFile) {
    const file = describeFile(filename, language.toLowerCase(), text, node?.data?.kovaCodeComplete);
    return (
      <ResponseFileCard
        file={file}
        active={activeFileName === filename}
        interrupted={fileInterrupted}
        onOpen={onOpenFile}
      />
    );
  }
  return (
    <ResponseContentBox
      text={text}
      kind={writing ? "text" : "code"}
      label={
        officeLabel ?? outputLabel(language, writing ? node?.data?.kovaWritingLabel : undefined)
      }
      filename={node?.data?.kovaCodeFilename}
    >
      {writing ? (
        <ResponseMarkdown boxLongProse={false}>{text}</ResponseMarkdown>
      ) : (
        <Suspense
          fallback={
            <pre tabIndex={0} aria-label={`${language} code block`}>
              <code className={className}>{text}</code>
            </pre>
          }
        >
          <ResponseEnhanced kind="code" language={language} text={text} />
        </Suspense>
      )}
    </ResponseContentBox>
  );
}

function isImageOnlyOutput(node: RootContent): boolean {
  if (node.type !== "element") return false;
  if (node.tagName === "img") return true;
  const content = node.children.filter((child) => child.type !== "text" || child.value.trim());
  return content.length > 0 && content.every(isImageOnlyOutput);
}

function markLinkedImages() {
  return (tree: Root) => {
    const visit = (node: Root | Element, linked: boolean) => {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        if (linked && child.tagName === "img")
          child.data = { ...child.data, kovaLinkedImage: true };
        visit(child, linked || child.tagName === "a");
      }
    };
    visit(tree, false);
  };
}

/**
 * A citation renders as a button, and a button is an inline box the browser may wrap
 * before or after. Keep an opening bracket and closing punctuation on the citation's line.
 */
function keepCitationPunctuation() {
  const OPEN = /[([{\u201C"']$/u;
  const CLOSE = /^[)\]}\u201D"'.,;:!?]/u;
  return (tree: Root) => {
    const visit = (node: Root | Element) => {
      for (let index = 0; index < node.children.length; index += 1) {
        const child = node.children[index];
        if (child.type !== "element") continue;
        if (child.tagName !== "a") {
          visit(child);
          continue;
        }
        const before = node.children[index - 1];
        const after = node.children[index + 1];
        const opens = before?.type === "text" && OPEN.test(before.value);
        const closes = after?.type === "text" && CLOSE.test(after.value);
        if (!opens && !closes) continue;
        const group: Element = {
          type: "element",
          tagName: "span",
          properties: { className: ["kova-citation-group"] },
          children: [],
        };
        if (opens && before?.type === "text") {
          group.children.push({ type: "text", value: before.value.slice(-1) });
          before.value = before.value.slice(0, -1);
        }
        group.children.push(child);
        if (closes && after?.type === "text") {
          group.children.push({ type: "text", value: after.value.slice(0, 1) });
          after.value = after.value.slice(1);
        }
        node.children[index] = group;
      }
    };
    visit(tree);
  };
}

/** Source positions, rather than rendered DOM text, keep Copy exact and exclude controls. */
function separateTextOutputs(options: { boxLongProse: boolean } = { boxLongProse: true }) {
  return (tree: Root, file: { value: unknown }) => {
    const source = String(file.value);
    const visit = (node: Root | Element) => {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        if (child.tagName === "pre") {
          const start = child.position?.start.offset;
          const firstLine = start === undefined ? "" : source.slice(start).split("\n")[0];
          const labelPattern = /^ {0,3}(?:`{3,}|~{3,})writing\s+label="([^"\r\n]{1,49})"\s*$/i;
          const label = labelPattern.exec(firstLine)?.[1];
          if (label) child.data = { ...child.data, kovaWritingLabel: label };
          const filename = /\b(?:filename|file)=(["'])(.*?)\1|\b(?:filename|file)=([^\s]+)/.exec(
            firstLine,
          );
          if (filename) {
            const end = child.position?.end.offset;
            const raw = start === undefined || end === undefined ? "" : source.slice(start, end);
            const fence = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
            const lastLine = raw.trimEnd().split("\n").pop() ?? "";
            child.data = {
              ...child.data,
              kovaCodeFilename: safeOutputFilename(filename[2] || filename[3]),
              // An unclosed fence is a file still being written by a streaming reply.
              kovaCodeComplete: Boolean(
                fence &&
                raw.trimEnd().includes("\n") &&
                new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`).test(
                  lastLine,
                ),
              ),
            };
          }
        }
        visit(child);
      }
    };
    visit(tree);
    if (!options.boxLongProse) return;
    for (const node of tree.children) {
      if (node.type !== "element" || node.tagName !== "blockquote") continue;
      if (isImageOnlyOutput(node)) continue;
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) {
        node.data = {
          ...node.data,
          kovaTextOutput: source.slice(start, end).replace(/^ {0,3}>[ \t]?/gm, ""),
          kovaOutputLabel: "Text",
        };
      }
    }
  };
}

type MarkdownActions = {
  /** Named files (```html filename="game.html") render as cards that open this preview. */
  onOpenFile?: (file: ResponseFile, trigger: HTMLButtonElement) => void;
  activeFileName?: string;
  fileInterrupted?: boolean;
  sources?: ResponseSource[];
  onSourceClick?: (sourceId: string, trigger: HTMLButtonElement) => void;
  onSaveImage?: (src: string, title: string) => Promise<void>;
  imageActions?: ChatImageActions;
};

function labelTaskCheckboxes() {
  const taskText = (node: RootContent): string => {
    if (node.type === "text") return node.value;
    if (node.type !== "element" || node.tagName === "ul" || node.tagName === "ol") return "";
    return node.children.map(taskText).join("");
  };

  return (tree: Root) => {
    const visit = (node: Root | Element) => {
      if (node.type === "element" && node.tagName === "li") {
        const paragraph = node.children.find(
          (child) => child.type === "element" && child.tagName === "p",
        );
        const content = paragraph?.type === "element" ? paragraph.children : node.children;
        const checkbox = content.find(
          (child) =>
            child.type === "element" &&
            child.tagName === "input" &&
            child.properties.type === "checkbox",
        );
        if (checkbox?.type === "element") {
          checkbox.properties.ariaLabel = content.map(taskText).join("").trim() || "Checklist item";
        }
      }
      for (const child of node.children) {
        if (child.type === "element") visit(child);
      }
    };
    visit(tree);
  };
}

const MarkdownActionsContext = createContext<MarkdownActions>({});

function MarkdownLink({ node: _node, children, href, ...props }: ComponentProps<"a"> & ExtraProps) {
  const { sources, onSourceClick } = useContext(MarkdownActionsContext);
  const source = sources?.find((item) => item.url === href || item.id === href?.replace(/^#/, ""));
  if (!source && href && /^https:\/\//iu.test(href) && MEDIA_LINK.test(href)) {
    const media = /\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/iu.test(href) ? "video" : "audio";
    const label = typeof children === "string" ? children : `${media} file`;
    return (
      <Suspense
        fallback={
          <a {...props} href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        }
      >
        <ResponseEnhanced
          kind="media"
          src={href}
          media={media}
          label={label}
          title={typeof props.title === "string" ? props.title : undefined}
        />
      </Suspense>
    );
  }
  // Footnote references and back-links stay on this page.
  if (!source && href?.startsWith("#"))
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  return source && /^https?:\/\//iu.test(source.url) ? (
    <span className="kova-inline-reference">
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        title={source.title}
        aria-label={`Open article: ${source.title} (opens in a new tab)`}
      >
        <span aria-hidden="true">↗</span>
        <span>{source.domain || children}</span>
      </a>
      {onSourceClick && (
        <button
          type="button"
          className="kova-citation-link"
          onClick={(event) => onSourceClick(source.id, event.currentTarget)}
          aria-label={`View source: ${source.title}`}
        >
          <span aria-hidden="true">ⓘ</span>
        </button>
      )}
    </span>
  ) : (
    <a {...props} href={href} target="_blank" rel="noreferrer noopener">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * Model output is untrusted, and loading an image sends its URL to that host. A
 * prompt can place connector or chat data in the URL, so only inline data, blob
 * URLs and this site's own images may load without the reader choosing to.
 */
function loadsWithoutLeaving(src: string) {
  if (/^(?:data:image\/|blob:)/i.test(src)) return true;
  const origin = typeof window === "undefined" ? undefined : window.location?.origin;
  const base = origin && origin !== "null" ? origin : "https://kova.invalid";
  try {
    // URL parsing also catches protocol-relative and backslash forms.
    return new URL(src, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

function MarkdownImage({ node, src, alt }: ComponentProps<"img"> & ExtraProps) {
  const { onSaveImage, imageActions } = useContext(MarkdownActionsContext);
  if (typeof src === "string" && src && !loadsWithoutLeaving(src)) {
    const host = /^(?:https?:)?[\\/]{2}([^\\/?#]+)/i.exec(src)?.[1]?.split("@").pop();
    const label = `${alt || "External image"}${host ? ` (${host})` : ""}`;
    // An image that is already inside a link must not add a second link.
    return node?.data?.kovaLinkedImage ? (
      <span>{label}</span>
    ) : (
      <a href={src} target="_blank" rel="noreferrer noopener">
        {label}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return typeof src === "string" && src ? (
    <ResponseImage
      key={src}
      src={src}
      alt={alt || "Generated image"}
      onSave={onSaveImage}
      imageActions={imageActions}
    />
  ) : (
    <span>Image unavailable</span>
  );
}

function MarkdownSpan({
  node: _node,
  className,
  children,
  ...props
}: ComponentProps<"span"> & ExtraProps) {
  if (className?.split(/\s+/).includes("katex-display")) {
    return (
      <span
        className="katex-display kova-response-math"
        role="group"
        aria-label="Equation"
        tabIndex={0}
      >
        {children}
      </span>
    );
  }
  return (
    <span {...props} className={className}>
      {children}
    </span>
  );
}

// React treats these functions as component types. Keep every type stable when
// callbacks or source metadata refresh so image viewers, errors and focus survive.
const markdownComponents: Components = {
  pre: MarkdownPre,
  div: ({ node, children, ...props }) =>
    typeof node?.data?.kovaTextOutput === "string" ? (
      <ResponseContentBox text={node.data.kovaTextOutput} label={node.data.kovaOutputLabel}>
        {children}
      </ResponseContentBox>
    ) : (
      <div {...props}>{children}</div>
    ),
  blockquote: ({ node, children, ...props }) =>
    typeof node?.data?.kovaTextOutput === "string" ? (
      <ResponseContentBox text={node.data.kovaTextOutput} label={node.data.kovaOutputLabel}>
        {children}
      </ResponseContentBox>
    ) : (
      <blockquote {...props}>{children}</blockquote>
    ),
  table: ({ node, children }) => (
    <Suspense fallback={<ResponseTable>{children}</ResponseTable>}>
      <ResponseEnhanced kind="table" model={tableModelFromHast(node)}>
        {children}
      </ResponseEnhanced>
    </Suspense>
  ),
  strong: ({ children }) => <strong className="kova-response-emphasis">{children}</strong>,
  a: MarkdownLink,
  img: MarkdownImage,
  span: MarkdownSpan,
};

export const ResponseMarkdown = memo(function ResponseMarkdown({
  children,
  boxLongProse = true,
  sources,
  onSourceClick,
  onSaveImage,
  imageActions,
  onOpenFile,
  activeFileName,
  fileInterrupted,
}: MarkdownActions & {
  children: string;
  boxLongProse?: boolean;
}) {
  const actions = useMemo(
    () => ({
      sources,
      onSourceClick,
      onSaveImage,
      imageActions,
      onOpenFile,
      activeFileName,
      fileInterrupted,
    }),
    [
      sources,
      onSourceClick,
      onSaveImage,
      imageActions,
      onOpenFile,
      activeFileName,
      fileInterrupted,
    ],
  );
  return (
    <MarkdownActionsContext.Provider value={actions}>
      <ReactMarkdown
        urlTransform={(url, key) =>
          key === "src" && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url)
            ? url
            : defaultUrlTransform(url)
        }
        remarkPlugins={[
          [remarkGfm, { singleTilde: false }],
          [remarkMath, { singleDollarTextMath: false }],
          remarkInlineMarks,
        ]}
        rehypePlugins={[
          markLinkedImages,
          keepCitationPunctuation,
          labelTaskCheckboxes,
          [separateTextOutputs, { boxLongProse }],
          [rehypeKatex, { trust: false, maxExpand: 300, maxSize: 20, strict: "ignore" }],
        ]}
        components={markdownComponents}
      >
        {children}
      </ReactMarkdown>
    </MarkdownActionsContext.Provider>
  );
});
