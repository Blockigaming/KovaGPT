import { writeFile } from "node:fs/promises";
import {
  VISUALIZATION_CATALOG,
  VISUALIZATION_CAPABILITIES,
} from "../../src/lib/visualization-catalog.mjs";

const escape = (value) => String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
const counts = Object.fromEntries(
  Object.entries(Object.groupBy(VISUALIZATION_CATALOG, (entry) => entry.status)).map(
    ([key, entries]) => [key, entries.length],
  ),
);
const rows = VISUALIZATION_CATALOG.map(
  (entry) =>
    `| ${entry.id} | ${escape(entry.name)} | ${escape(entry.family)} | \`${entry.renderer}\` | ${entry.status} | ${escape(entry.dataRequirements)} |`,
);
const capabilities = VISUALIZATION_CAPABILITIES.map(
  (entry) => `| ${entry.id} | ${escape(entry.name)} | ${entry.status} | ${escape(entry.detail)} |`,
);
const document = `# KovaGPT visualization catalog and owner acceptance scope

Owner scope recorded December 18, 2026: preserve every one of the **340 numbered visualization names and 26 interaction capabilities** from the chart-types conversation. Names that describe variants or applications intentionally remain separate entries. This is a product acceptance inventory, not a claim that 340 unrelated rendering engines exist.

## Presentation contract

- Render native inline widgets inside a neutral rounded container with no visible outer border or heavy shadow.
- Prefer useful ordinary assistant text before the widget. Text may appear between or after widgets when that improves the answer. Explanations and source citations remain outside reserved JSON fences.
- Keep question and quiz layouts compact. Correct/Incorrect labels use green/red respectively, while explanatory text remains in the normal text color.
- Preserve readable axes, labels, legends and source values in light/dark themes and desktop/tablet/phone layouts.
- Do not render arbitrary model-supplied HTML, JavaScript, SVG markup, event handlers, CSS or external URLs.
- Never silently turn an incompatible requested chart into a bar or line chart. Reject an invalid shape and retain an honest unavailable state.

## Rendering model and evidence limits

The current registry maps **${counts.native} entries to native modes**, **${counts["prepared-data"]} entries to prepared-data modes**, and **${counts.declarative} entries to explicit declarative geometry**.

- **Native**: a bounded data schema drives the named plot or a legitimate equivalent variation. The renderer performs its documented calculations, such as ECDF sorting, histogram binning, Heikin-Ashi smoothing, ternary normalization or volume compositing.
- **Prepared-data**: the plot displays the correctly computed quantity supplied by the caller. A plot of SHAP, ROC, an embedding, a forecast or a scientific response does not itself calculate or validate the underlying scientific analysis. Units, method, uncertainty and sources belong in the surrounding explanation.
- **Declarative**: a closed SVG geometry schema renders supplied lines, rectangles, circles, ellipses, polygons, polylines, text and annular sectors. The caller must supply geometry that actually represents the named visualization. The renderer does not infer a circuit, UML relationship, Voronoi tessellation, fractal or specialized engineering grid from a title. Generic geometry fixtures only establish safe rendering, not domain correctness.

Every entry retains \`verification: not-individually-verified\` until its full per-entry acceptance review is recorded. Selected browser fixtures below establish specific evidence, not certification of every valid input or a live-provider success claim. The satellite renderer depends on actual NASA imagery availability; errors are shown explicitly. The animated-map renderer uses supplied timestamps and never invents tracked movement. Volume rendering is a direct scalar-grid splatting/compositing method, with a disclosed normalized intensity transfer function.

## Wire contract

Use a complete \`kova-chart\` JSON fence. Existing short type names remain valid. A catalog request may use \`catalogId\` or \`visualization\` (exact name or slug), with a matching renderer type when supplied. The parser refuses a mismatched identifier/type combination. It preserves \`catalogId\`, \`description\`, \`secondaryKey\` and validated data through to the native chart component.

\`\`\`json
{"catalogId":249,"type":"ternary","title":"Illustrative mixture proportions","xKey":"name","data":[{"name":"A","a":1,"b":0,"c":0},{"name":"B","a":1,"b":1,"c":1}]}
\`\`\`

General payload bounds: 64,000 characters, up to 500 rows (volume grids up to 4,096 within the same character budget), up to 24 numeric series, and only finite scalar numbers/plain strings in rows. Declarative geometry additionally rejects unsupported attributes, URLs, markup and invalid numeric point lists. Coordinates and shape extents stay within the documented 1000 × 600 scene viewport. All text is React-escaped.

Satellite maps use one date/bounds row and a fixed NASA GIBS endpoint; the model cannot supply a URL, arbitrary layer, credentials or headers. The request includes only the explicit imagery date, geographic bounds and fixed image configuration.

## Complete chart catalog

| ID | Exact owner catalog name | Family | Renderer | Mode | Required data / semantics |
|---:|---|---|---|---|---|
${rows.join("\n")}

## All 26 interaction requirements

The statuses below describe implementation reach, not individual end-to-end verification. A data-source or model dependency must not be presented as a successful live connection or prediction merely because controls are visible.

| ID | Exact capability name | Current implementation status | Scope / limitation |
|---:|---|---|---|
${capabilities.join("\n")}

## Validation files

- \`tests/unit/visualization-catalog.test.mjs\`: original numbering/family counts, all 340 bounded rendering contracts, no mismatched-type fallback, malicious scene rejection, ECDF/Heikin-Ashi/hexbin/ternary mathematics, NASA URL allowlist, antimeridian interpolation, complete volume-grid constraints and bounded targeted prompt inclusion.
- \`tests/integration/visualization-catalog-rendered.test.mjs\`: all additional native modes produce expected safe markup; volume samples retain data-dependent opacity; geometry text remains inert. These tests do not replace browser inspection.
- \`tests/browser-runtime/visualization-gallery.spec.ts\`: actual React chart components and application CSS for 13 selected fixtures across light/dark desktop/phone layouts, plus native spatial and scene interactions and unavailable-imagery behavior. Satellite availability is recorded separately from local component success. Passing these selected fixtures does not certify the remaining catalog entries.
- \`tests/fixtures/visualization-catalog-fixtures.mjs\`: explicitly illustrative fixtures. Declarative geometry fixtures are generic schema examples and must not be counted as individual specialized chart verification.
- Existing chart math, response composition and presentation tests continue to cover prior modes.

### Recorded component review, December 18, 2026

The focused Chromium gallery passed all five checks: light/dark at desktop 1440 × 1000 and phone 390 × 844, plus real keyboard slider changes, movement playback, scene zoom and unavailable imagery. Its 13 selected catalog IDs are **2, 22, 33, 39, 58, 117, 157, 159, 164, 206, 211, 249 and 276**. The Venn example contains two actual overlapping sets rather than the generic scene contract fixture. Native label sizes, finite geometry, visible Cartesian axes, borderless rounded figures, bounded volume footprints and horizontal overflow were asserted. Visual inspection corrected hidden Cartesian axes, missing native slider tracks, clipped volume footprints, tiny phone labels, absent unit legends and dark-map contrast. The focused parser/math/render/composition command passed 64 tests.

The satellite fixture uses NASA Terra true-color imagery for **2021-09-21**, with west/south/east/north bounds **−180/−90/180/90**. The exact fixed WMS request returned **HTTP 200, image/jpeg, 157,357 bytes** through Node fetch, and the actual image was visually inspected. Direct Chromium loading returned **net::ERR_EMPTY_RESPONSE** in this environment, so the browser gallery verifies the honest unavailable state and does not establish successful production browser imagery. The image and request metadata are retained with the review artifacts.

## Required final verification

1. Exercise each native mode in a real browser and inspect labels, bounds, hover/touch values, relevant controls and error states.
2. For each specialized declarative entry, supply a domain-correct example with expected quantities/relationships and verify it visually. Generic boxes/lines do not satisfy this step.
3. Verify all 26 capabilities on appropriate supported families, including keyboard access, reduced motion, sensible disabled states and truthful source/model dependencies.
4. Verify all 27 listed connections from the owner's final list with actual authorized read evidence; readiness/configuration alone is insufficient. Connection details remain in the separate release verification record.
5. Verify destination-specific loading shells for every sidebar route and public/advertising page. Compare cold/loading/loaded frames, themes and device widths. No app sidebar may flash on a public route that does not contain it.
6. Verify the real operation activity feed appears during work and remains collapsible above the final answer, without exposing private reasoning or fabricating provider actions.

## Primary technical reference

NASA's [GIBS Python/WMS examples](https://nasa-gibs.github.io/gibs-api-docs/python-usage/) document static MODIS true-color imagery through the EPSG:4326 WMS endpoint, with a date, bounding box and image dimensions. NASA's [access basics](https://nasa-gibs.github.io/gibs-api-docs/access-basics/) describe the WMS/WMTS request formats. The implementation uses WMS for a single bounded image and displays NASA EOSDIS GIBS attribution.

Regenerate this document with \`node scripts/interface/write-visualization-catalog.mjs\` after registry changes.
`;
await writeFile(new URL("../../docs/visualization-catalog.md", import.meta.url), document);
console.log(
  `Wrote visualization catalog: ${VISUALIZATION_CATALOG.length} entries, ${VISUALIZATION_CAPABILITIES.length} capabilities.`,
);
