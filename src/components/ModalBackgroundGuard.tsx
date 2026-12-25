import { useEffect } from "react";

// A modal dialog hides the rest of the page from screen readers once, as it
// opens: Radix marks the parts around it aria-hidden. It keeps every part that
// holds a live region readable, so status messages still speak, and the app's
// page holds some, so Radix only hides parts inside it. A part drawn later,
// like a chat that loads or draws again behind Settings, or a page put
// straight into the body, would stay reachable. This hides those late parts
// too, and shows them again once no modal is hiding the page.
const MARK = "data-kova-modal-hidden";
// Layers that open on top of the page, which the dialog and its own menus
// need.
const LAYER =
  "[role=dialog], [role=alertdialog], [data-radix-popper-content-wrapper], [data-slot=dialog-overlay], [data-radix-focus-guard], [data-sonner-toaster]";
// Parts the browser never reads.
const SILENT = "script, style, template";

export function ModalBackgroundGuard() {
  useEffect(() => {
    const body = document.body;
    const marked = new Set<HTMLElement>();
    // Radix's hiding marks each node it hides with data-aria-hidden, which can
    // be inside the page rather than the body's own children.
    const hiding = () => body.querySelector("[data-aria-hidden]") !== null;
    const release = () => {
      for (const node of marked) {
        node.removeAttribute(MARK);
        node.removeAttribute("aria-hidden");
      }
      marked.clear();
    };
    // Hides a late part as Radix would: all of it, or, when it holds a layer
    // or a live region, the parts beside those.
    const hide = (node: HTMLElement) => {
      if (node.matches(`${LAYER}, ${SILENT}, [aria-live]`)) return;
      if (node.querySelector(`${LAYER}, [aria-live]`)) {
        for (const child of node.children) if (child instanceof HTMLElement) hide(child);
        return;
      }
      node.setAttribute(MARK, "");
      node.setAttribute("aria-hidden", "true");
      marked.add(node);
    };
    const arrivals = new MutationObserver((records) => {
      if (!hiding()) {
        release();
        return;
      }
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.isConnected) continue;
          // Already hidden with what holds it, or part of a layer.
          if (node.closest(`[aria-hidden='true'], [inert], ${LAYER}`)) continue;
          hide(node);
        }
    });
    // Radix takes its marks off as the dialog closes; then the page shows again.
    const closing = new MutationObserver(() => {
      if (!hiding()) release();
    });
    arrivals.observe(body, { childList: true, subtree: true });
    closing.observe(body, {
      attributes: true,
      attributeFilter: ["data-aria-hidden"],
      subtree: true,
    });
    return () => {
      arrivals.disconnect();
      closing.disconnect();
      release();
    };
  }, []);
  return null;
}
