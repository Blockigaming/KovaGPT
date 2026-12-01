# UI repair evidence

The Application Interface Fit workflow uses synthetic data, not customer screenshots. It
runs the existing browser matrix without an OpenAI credential.

- The artifact contains the full browser report, exact source SHA, and available screenshots.
- Each new screenshot from the 390px and 1440px projects is a candidate, not an approved baseline.
  Review it before committing it to `tests/visual-baselines/<project>/<platform>/<filename>`.
- When a baseline exists, Playwright compares the matching browser project, viewport, theme,
  and platform. The workflow never updates snapshots. A mismatch provides the approved image,
  the current screenshot, and a diff when Playwright can produce one.
- For a proposed fix, keep the baseline unchanged and review the same view in the new run.
  A passing comparison is not a substitute for passing the functional assertions.

The reporter suggests where to look. It does not generate patches or merge or deploy changes.

The offline WebKit 390 proof uses the real Settings Appearance page, a deliberate test-only
spacing fault, and a deterministic proposal instead of a hosted model. Its three PNGs
(`repair-before.png`, `repair-diff.png`, and `repair-after.png`) are a demonstration of the
evidence flow, not a detected production bug or an approved visual baseline.
