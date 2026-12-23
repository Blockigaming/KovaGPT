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
    const audit = await window.axe.run(root, {
      runOnly: { type: "rule", values: ["color-contrast"] },
    });
    return {
      passes: audit.passes.reduce((n, rule) => n + rule.nodes.length, 0),
      manual: audit.incomplete.flatMap((rule) => rule.nodes.map((node) => node.target)),
      violations: audit.violations.flatMap((rule) =>
        rule.nodes.map((node) => [node.target, node.failureSummary]),
      ),
    };
  }, scope);
  if (result.violations.length)
    throw Error(state + " contrast " + JSON.stringify(result.violations));
  return { state, passes: result.passes, manual: result.manual };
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
