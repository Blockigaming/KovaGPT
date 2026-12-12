import { lazy, useLayoutEffect, type RefObject, type SetStateAction } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import type { ResultDescriptor } from "@/components/ArtifactEditor";
import type { GenerativeWidget } from "@/lib/generative-ui.mjs";
import type { ResponseFile } from "@/lib/response-files.mjs";
import { Button } from "@/components/ui/button";

export type WorkspaceResultDescriptor = ResultDescriptor & {
  widget?: GenerativeWidget;
  canvasSourceKey?: string;
  /** A named file from a reply: shown in the Preview/Code file pane. */
  file?: ResponseFile;
  /** Markdown renderer handed over by the chat that opened the file. */
  renderMarkdown?: (text: string) => import("react").ReactNode;
};

const GenerativeCanvas = lazy(() =>
  import("@/components/generative-ui/GenerativeCanvas").then((module) => ({
    default: module.GenerativeCanvas,
  })),
);
const FilePreviewPane = lazy(() =>
  import("@/components/FilePreviewPane").then((module) => ({ default: module.FilePreviewPane })),
);
const ArtifactEditor = lazy(() =>
  import("@/components/ArtifactEditor").then((module) => ({ default: module.ArtifactEditor })),
);

type WorkspaceResultContentProps = {
  result: WorkspaceResultDescriptor;
  wideResult: boolean;
  paneRatio: number;
  setLayoutRatio: (next: number) => void;
  setPaneRatio: (next: number) => void;
  closeResult: () => void;
  storagePrincipal: string;
  activeId: string | null;
  resultScopeRef: RefObject<string | null>;
  resultPrincipalRef: RefObject<string>;
  resultDraftsRef: RefObject<Map<string, WorkspaceResultDescriptor>>;
  openResult: (next: WorkspaceResultDescriptor, trigger?: HTMLElement) => void;
  setInput: (next: SetStateAction<string>) => void;
  setResultTab: (tab: "conversation" | "result") => void;
};

/** Result content is loaded only after opening an editor or Canvas. */
export function WorkspaceResultContent({
  result,
  wideResult,
  paneRatio,
  setLayoutRatio,
  setPaneRatio,
  closeResult,
  storagePrincipal,
  activeId,
  resultScopeRef,
  resultPrincipalRef,
  resultDraftsRef,
  openResult,
  setInput,
  setResultTab,
}: WorkspaceResultContentProps) {
  const fullHeightFile = Boolean(result.file && wideResult);
  useLayoutEffect(() => {
    if (!fullHeightFile) return;
    const workspace = document.getElementById("result-pane")?.parentElement;
    const main = workspace?.parentElement;
    if (!workspace || !main) return;
    const measure = () => {
      const top = workspace.getBoundingClientRect().top - main.getBoundingClientRect().top;
      workspace.style.setProperty("--file-header-offset", `${Math.max(0, top)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    observer.observe(main);
    return () => {
      observer.disconnect();
      workspace.style.removeProperty("--file-header-offset");
    };
  }, [fullHeightFile]);
  if (result.file)
    return (
      <FilePreviewPane
        file={result.file}
        onClose={closeResult}
        renderMarkdown={result.renderMarkdown}
      />
    );
  return (
    <>
      {wideResult && (
        <div className="spec400-layout-controls">
          <button
            type="button"
            className="spec400-icon-button"
            aria-label="Narrow conversation"
            title="Narrow conversation"
            onClick={() => setLayoutRatio(paneRatio - 0.05)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="spec400-icon-button"
            aria-label="Widen conversation"
            title="Widen conversation"
            onClick={() => setLayoutRatio(paneRatio + 0.05)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
          <button
            type="button"
            className="spec400-toolbar-button"
            onClick={() => setPaneRatio(0.45)}
          >
            <RotateCcw aria-hidden="true" />
            Reset layout
          </button>
        </div>
      )}
      {result.widget ? (
        <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-semibold">{result.title}</h2>
            <Button type="button" variant="outline" onClick={closeResult}>
              Close Canvas
            </Button>
          </div>
          <GenerativeCanvas
            expanded
            widget={result.widget}
            key={`${storagePrincipal}:${activeId}:${result.canvasSourceKey ?? result.title}`}
            onDraftChange={(widget) => {
              const scope = resultScopeRef.current;
              if (scope && resultPrincipalRef.current === storagePrincipal)
                resultDraftsRef.current.set(scope, {
                  ...result,
                  widget,
                  initialContent: JSON.stringify(widget, null, 2),
                });
            }}
            onOpenEditor={(content, kind, title) =>
              openResult({
                title,
                initialContent: content,
                canvasSourceKey: `${result.canvasSourceKey}:editor`,
                kind,
                initialMode: "edit",
                chatId: null,
                messageId: null,
                projectId: null,
              })
            }
          />
        </div>
      ) : (
        <ArtifactEditor
          key={`${result.chatId ?? "session"}:${result.messageId ?? result.canvasSourceKey ?? result.title}`}
          {...result}
          open
          embedded
          onResetLayout={!wideResult ? () => setPaneRatio(0.45) : undefined}
          onDraftChange={(content) => {
            const scope = resultScopeRef.current;
            if (scope && resultPrincipalRef.current === storagePrincipal)
              resultDraftsRef.current.set(scope, { ...result, initialContent: content });
          }}
          onClose={closeResult}
          onImprove={(prompt) => {
            setInput((draft) => (draft.trim() ? `${draft}\n\n${prompt}` : prompt));
            setResultTab("conversation");
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLTextAreaElement>('textarea[aria-label="Message KovaGPT"]')
                ?.focus(),
            );
          }}
        />
      )}
    </>
  );
}

/** Keep the wide result's resize controls with its deferred editor content. */
