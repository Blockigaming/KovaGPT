// Native details can be toggled before the article hydrates. Read its live state
// at attachment, since the user may tap after the client module loads.
export function createOutlineRef(doc: Document | null) {
  const initial = doc?.querySelector<HTMLDetailsElement>("details.public-phone-outline");
  let previous = initial ? { node: initial, path: initial.ownerDocument.location.pathname } : null;

  return (node: HTMLDetailsElement | null) => {
    if (!node) return;
    const path = node.ownerDocument.location.pathname;
    if (previous?.path === path && previous.node !== node && previous.node.open) {
      node.open = true;
    }
    previous = null;

    // React can also replace an already attached outline within one commit.
    // Discard the handoff before a later visit, even to the same article.
    return () => {
      const detached = { node, path };
      previous = detached;
      queueMicrotask(() => {
        if (previous === detached) previous = null;
      });
    };
  };
}
