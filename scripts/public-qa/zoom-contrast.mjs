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
