import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { Maximize2, PanelRightOpen } from "lucide-react";
import { X } from "@/components/ui/reference-icons";
import "./browser-workspace.css";

export function BrowserWorkspace({
  title,
  description,
  actions,
  overlayHeader = false,
  children,
  onClose,
  onCloseAutoFocus,
  onEscapeKeyDown,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  overlayHeader?: boolean;
  children: ReactNode;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}) {
  const host =
    typeof document === "undefined" ? null : document.getElementById("kova-browser-workspace");
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const workspace = host?.parentElement;
    if (!workspace) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    let background: HTMLElement[] = [];
    const release = () => {
      for (const node of background) node.inert = false;
      background = [];
    };
    const synchronize = () => {
      release();
      // A docked desktop browser is nonmodal: the conversation stays usable.
      // A mobile or expanded browser occupies the whole workspace.
      if (desktop.matches && !expanded) return;
      background = Array.from(workspace.children).filter(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node !== host && !node.inert,
      );
      for (const node of background) node.inert = true;
    };
    synchronize();
    desktop.addEventListener("change", synchronize);
    return () => {
      desktop.removeEventListener("change", synchronize);
      release();
    };
  }, [host, expanded]);
  if (!host) return null;
  return (
    <Dialog.Root
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal container={host}>
        <Dialog.Content
          className="kova-browser-workspace"
          data-overlay-header={overlayHeader || undefined}
          data-expanded={expanded || undefined}
          {...(!description ? { "aria-describedby": undefined } : {})}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
        >
          <header
            className="kova-browser-workspace-header"
            data-overlay={overlayHeader || undefined}
          >
            <div className="kova-browser-workspace-title min-w-0">
              <Dialog.Title>
                <img src="/kova-logo.png" alt="" aria-hidden="true" />
                {title}
              </Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <div className="kova-browser-workspace-actions">
              {actions}
              <button
                type="button"
                className="kova-browser-workspace-close kova-browser-workspace-expand"
                aria-label={expanded ? "Restore browser panel" : "Expand browser panel"}
                aria-pressed={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? (
                  <PanelRightOpen aria-hidden="true" />
                ) : (
                  <Maximize2 aria-hidden="true" />
                )}
              </button>
              <Dialog.Close
                type="button"
                className="kova-browser-workspace-close"
                aria-label="Close browser workspace"
              >
                <X aria-hidden="true" />
              </Dialog.Close>
            </div>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
