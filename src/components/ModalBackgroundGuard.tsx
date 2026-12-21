import { useEffect } from "react";

// A modal dialog hides the rest of the page from screen readers once, as it
// opens: Radix marks the body's other children aria-hidden. The app renders
// its pages straight into the body, so a part of the page that appears while
// the dialog is open, like a chat that finishes loading behind Settings,
// would stay reachable. This hides those late parts too, and shows them again
// once no modal is hiding the page.
const MARK = "data-kova-modal-hidden";
// Layers that open on top of the page, which the dialog and its own menus
// need, and parts the browser never reads.
const LAYER =
  "[role=dialog], [role=alertdialog], [data-radix-popper-content-wrapper], [data-slot=dialog-overlay], [data-radix-focus-guard], [data-sonner-toaster], script, style, template";

export function ModalBackgroundGuard() {
  useEffect(() => {
    const body = document.body;
    // Radix's hiding marks each node it hides with data-aria-hidden.
    const hiding = () =>
      Array.from(body.children).some((node) => node.hasAttribute("data-aria-hidden"));
    const release = () => {
      for (const node of body.querySelectorAll(`:scope > [${MARK}]`)) {
        node.removeAttribute(MARK);
        node.removeAttribute("aria-hidden");
      }
    };
    const arrivals = new MutationObserver((records) => {
      if (!hiding()) {
        release();
        return;
      }
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || node.parentElement !== body) continue;
          if (node.matches(LAYER) || node.querySelector(LAYER) || node.hasAttribute("aria-hidden"))
            continue;
          node.setAttribute(MARK, "");
          node.setAttribute("aria-hidden", "true");
        }
    });
    // Radix takes its marks off as the dialog closes; then the page shows again.
    const closing = new MutationObserver(() => {
      if (!hiding()) release();
    });
    arrivals.observe(body, { childList: true });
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
