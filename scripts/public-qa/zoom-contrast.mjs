// Preserve inconclusive targets for review. A completed scan with no
// applicable text is different from a passing contrast measurement.
export async function checkContrast(page, state, scope) {
  if (!(await page.evaluate(() => window.axe?.version === "4.10.3"))) {
    await page.addScriptTag({ path: process.env.KOVA_AXE_PATH });
  }
  const result = await page.evaluate(async (selector) => {
    if (window.axe?.version !== "4.10.3") throw Error("Unexpected contrast engine");
    const root =
      typeof selector === "string" ? document.querySelector(selector) : (selector ?? document);
    if (!root?.isConnected) throw Error("Missing contrast target " + selector);
    const run = (context) =>
      window.axe.run(context, {
        elementRef: true,
        runOnly: { type: "rule", values: ["color-contrast"] },
      });
    const audit = await run(root);
    const nodes = (rules) => rules.flatMap((rule) => rule.nodes);
    const violations = (report) =>
      nodes(report.violations).map((node) => [node.target, node.failureSummary]);
    const pending = nodes(audit.incomplete);
    const result = {
      passes: audit.passes.reduce((n, rule) => n + rule.nodes.length, 0),
      manual: pending.map((node) => node.target),
      violations: violations(audit),
    };
    if (!pending.length || result.violations.length) return result;

    // Keep the original selectors. Re-querying a selector after a layout
    // change can measure a different element, especially inside a menu.
    const current = (el) => el?.isConnected && root.contains(el);
    const original = new Map(
      pending
        .filter((n) => current(n.element))
        .map(({ element }) => [element, element.textContent]),
    );
    const stable = (el) => current(el) && original.has(el) && original.get(el) === el.textContent;
    if (original.size) await new Promise((resolve) => requestAnimationFrame(resolve));
    // Batch the live targets in one additional pass per state. Never give
    // axe an empty include list, which would scan the entire document.
    const live = new Set([...original.keys()].filter(stable));
    const second = live.size
      ? await run({ include: [...live] })
      : { passes: [], incomplete: [], violations: [] };
    result.violations.push(...violations(second));
    const failed = new Set(nodes(second.violations).map((n) => n.element));
    const passed = new Set(nodes(second.passes).map((n) => n.element));
    const incomplete = nodes(second.incomplete);
    const unknown = new Set(incomplete.map((n) => n.element));
    // Sampling gives reviewers evidence of possible overlap without scrolling,
    // moving focus, or claiming that hit tests establish color contrast.
    const sample = (el) => {
      let points = 0,
        hits = 0;
      const range = document.createRange();
      for (const child of el.childNodes) {
        if (child.nodeType !== 3 || !child.textContent.trim()) continue;
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) {
          if (rect.width <= 0 || rect.height <= 0) continue;
          const y = rect.top + rect.height / 2;
          if (y < 0 || y >= innerHeight) continue;
          for (let i = 0; i < 9; i++) {
            const x = rect.left + (rect.width * (i + 0.5)) / 9;
            if (x < 0 || x >= innerWidth) continue;
            points++;
            if (document.elementFromPoint(x, y) === el) hits++;
          }
        }
      }
      return { points, hits };
    };
    result.followUp = {
      nodes: pending.map(({ element, target }) => {
        if (element && failed.has(element)) return { target, status: "violation" };
        if (!live.has(element) || !stable(element)) return { target, status: "unavailable" };
        const status = unknown.has(element)
          ? "incomplete"
          : passed.has(element)
            ? "pass"
            : "unmeasured";
        return { target, status, ...sample(element) };
      }),
      additional: incomplete.filter((n) => !original.has(n.element)).map((n) => n.target),
    };
    return result;
  }, scope);
  if (result.violations.length) throw Error(state + " contrast " + JSON.stringify(result));
  const { passes, manual, followUp } = result;
  return { state, passes, manual, ...(followUp ? { followUp } : {}) };
}

// Capture the same live node in its interaction state with increased
// contrast, then restore the original media preferences before activation.
export async function interactionContrast(page, state, scope) {
  const scan = await checkContrast(page, state, scope);
  const read = (target) => {
    const node = typeof target === "string" ? document.querySelector(target) : target;
    if (!node?.isConnected) throw Error("Detached interaction target");
    return {
      more: matchMedia("(prefers-contrast: more)").matches,
      forced: matchMedia("(forced-colors: active)").matches,
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      focused: node === document.activeElement,
      hovered: node.matches(":hover"),
      selection: [...node.querySelectorAll("[aria-pressed]")].map((e) =>
        e.getAttribute("aria-pressed"),
      ),
    };
  };
  const before = await page.evaluate(read, scope);
  const verify = async (more) => {
    const actual = await page.evaluate(read, scope);
    if (
      actual.more !== more ||
      actual.forced !== before.forced ||
      actual.dark !== before.dark ||
      actual.reduced !== before.reduced ||
      (state === "focus" && !actual.focused) ||
      (state === "hover" && !actual.hovered) ||
      (state === "selection" &&
        JSON.stringify(before.selection) !== JSON.stringify(actual.selection))
    )
      throw Error("Lost " + state + " during contrast check " + JSON.stringify({ before, actual }));
  };
  try {
    await page.emulateMedia({ contrast: "more" });
    await verify(true);
    scan.more = await checkContrast(page, state + " more", scope);
    await verify(true);
  } finally {
    await page.emulateMedia({ contrast: before.more ? "more" : null });
  }
  await verify(before.more);
  return scan;
}
