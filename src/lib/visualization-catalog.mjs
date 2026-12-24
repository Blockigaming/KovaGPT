/**
 * Owner's complete 340-entry visualization scope, in the original order.
 * A prepared-data renderer displays supplied measurements; it does not invent
 * indicators, diagnoses, forecasts, embeddings or geographic imagery.
 * Declarative entries require explicit, validated geometry. Catalog membership
 * alone is not a claim of individual visual or live-provider verification.
 */
const groups = [
  [
    "Basic charts",
    `Line chart|Bar chart|Column chart|Horizontal bar chart|Grouped bar chart|Stacked bar chart|100% stacked bar chart|Diverging bar chart|Floating bar chart|Area chart|Stacked area chart|Percentage area chart|Pie chart|Donut chart|Nested donut chart|Exploded pie chart|Scatter plot|Bubble chart|Dot plot|Lollipop chart|Pictogram chart|Waffle chart|Step chart|Spline chart|Combination chart`,
  ],
  [
    "Statistical and distribution charts",
    `Histogram|Box-and-whisker plot|Violin plot|Density plot|Kernel density plot|Ridgeline plot|Raincloud plot|Beeswarm plot|Strip plot|Rug plot|Stem-and-leaf plot|Frequency polygon|Cumulative frequency graph|Empirical cumulative distribution plot|Q-Q plot|P-P plot|Error bar chart|Confidence interval chart|Forest plot|Funnel plot|Residual plot|Hexbin plot|2D histogram|Correlation matrix|Scatter plot matrix|Bland–Altman plot|ROC curve|Precision-recall curve|Survival curve|Probability distribution curve`,
  ],
  [
    "Financial and business charts",
    `Candlestick chart|OHLC chart|Heikin-Ashi chart|Renko chart|Kagi chart|Point-and-figure chart|Waterfall chart|Conversion funnel|Revenue chart|Profit and loss chart|Cash flow chart|Break-even chart|Market depth chart|Trading volume chart|Volume profile chart|Moving average chart|Bollinger Bands chart|MACD chart|RSI chart|Portfolio allocation chart|Pareto chart|Bullet chart|Gauge chart|KPI sparkline|Cohort retention chart|Customer journey chart|Burnup chart|Burndown chart|Tornado chart|Risk-reward matrix`,
  ],
  [
    "Hierarchical and relationship charts",
    `Treemap|Sunburst chart|Icicle chart|Circle packing chart|Tree diagram|Dendrogram|Organizational chart|Network graph|Force-directed graph|Directed graph|Undirected graph|Knowledge graph|Sankey diagram|Alluvial diagram|Chord diagram|Arc diagram|Edge bundling graph|Dependency graph|Entity-relationship diagram|Bipartite graph|Adjacency matrix|Mind map|Concept map|Family tree|Phylogenetic tree`,
  ],
  [
    "Radial and circular charts",
    `Radar chart|Spider chart|Polar area chart|Rose chart|Coxcomb chart|Radial bar chart|Circular progress chart|Radial progress rings|Radial histogram|Radial dendrogram|Radial line chart|Spiral chart|Wind rose chart|Circular heatmap|Radial stacked bar chart`,
  ],
  [
    "Time-based charts",
    `Timeline|Gantt chart|Calendar heatmap|Time-series chart|Multi-series time chart|Streamgraph|Horizon chart|Bump chart|Slope chart|Sparkline|Event plot|Range timeline|Swimlane timeline|Project milestone chart|Seasonal subseries plot|Forecast chart|Fan chart|Rolling average chart|Cycle plot|Time-series decomposition chart`,
  ],
  [
    "Geographic and map visualizations",
    `Choropleth map|Geographic heatmap|Bubble map|Point map|Dot density map|Route map|Flow map|Cartogram|Hexbin map|Contour map|Topographic map|Satellite map|Terrain map|Interactive globe|3D geographic map|Isoline map|Isopleth map|Proportional symbol map|Animated movement map|Geographic network map`,
  ],
  [
    "Mathematical graphs",
    `Linear function graph|Quadratic graph|Cubic graph|Polynomial graph|Exponential graph|Logarithmic graph|Rational function graph|Absolute value graph|Square root graph|Reciprocal graph|Sine graph|Cosine graph|Tangent graph|Piecewise function graph|Inequality graph|Parametric graph|Polar coordinate graph|Implicit function graph|Vector field|Direction field|Phase portrait|Complex plane graph|Fractal graph|Mandelbrot visualization|Julia set visualization|Fourier series graph|Derivative graph|Integral graph|Lissajous curve|Conic section graph`,
  ],
  [
    "3D and multidimensional charts",
    `3D scatter plot|3D surface plot|3D wireframe plot|3D bar chart|3D line chart|3D bubble chart|3D vector field|3D contour plot|3D mesh plot|3D parametric surface|Volume rendering|Voxel visualization|Isosurface plot|Point cloud|4D projection|Parallel coordinates plot|Parallel sets chart|Andrews curves|Chernoff faces|Glyph plot`,
  ],
  [
    "Heatmaps and matrix charts",
    `Heatmap|Clustered heatmap|Correlation heatmap|Confusion matrix|Bubble matrix|Dot matrix|Distance matrix|Similarity matrix|Pairwise comparison matrix|Spectrogram|Density heatmap|Website click heatmap|Scroll heatmap|Eye-tracking heatmap|Recurrence plot`,
  ],
  [
    "Scientific and engineering charts",
    `Bode plot|Nyquist plot|Nichols chart|Smith chart|Stress-strain curve|Phase diagram|Psychrometric chart|Pressure-volume diagram|Temperature-entropy diagram|Control chart|Run chart|Seismogram|Electrocardiogram|Waveform|Frequency spectrum|Radiation pattern|Streamline plot|Quiver plot|Ternary plot|Volcano plot|Manhattan plot|MA plot|Chromatogram|Mass spectrum|Dose-response curve|Hertzsprung–Russell diagram|Orbital trajectory plot|Skew-T diagram|Taylor diagram|Reaction coordinate diagram`,
  ],
  [
    "Process and logic diagrams",
    `Flowchart|Decision tree|Process flow diagram|Swimlane diagram|State machine diagram|Sequence diagram|UML class diagram|UML activity diagram|UML use case diagram|Component diagram|Deployment diagram|System architecture diagram|Data flow diagram|Block diagram|Circuit diagram|Venn diagram|Euler diagram|Fishbone diagram|Fault tree|Logic gate diagram|PERT chart|Critical path diagram|Business process model|Causal loop diagram|Stock-and-flow diagram`,
  ],
  [
    "Specialized and modern visualizations",
    `Word cloud|Tag cloud|Marimekko chart|Mosaic plot|Dumbbell chart|Butterfly chart|Population pyramid|Pyramid chart|Triangle chart|Progress bar|Speedometer chart|Thermometer chart|Liquid fill gauge|Battery indicator chart|Range chart|Connected scatter plot|Packed bubble chart|Voronoi diagram|Voronoi treemap|UpSet plot|Barcode plot|Small multiples|Faceted chart|Tally chart|Unit chart|Isotype chart|Likert scale chart|Quadrant chart|Marimekko mosaic|Sankey funnel`,
  ],
  [
    "AI and machine learning visualizations",
    `Neural network diagram|Attention heatmap|Token probability chart|Embedding visualization|t-SNE plot|UMAP plot|PCA plot|Training loss curve|Model accuracy curve|Learning curve|Feature importance chart|SHAP summary plot|SHAP waterfall plot|Partial dependence plot|Individual conditional expectation plot|Model latency distribution|Benchmark comparison chart|Token usage chart|Model routing diagram|Agent workflow graph|Computational graph|Activation map|Gradient visualization|Calibration curve|Hyperparameter optimization plot`,
  ],
];

export const CATALOG_NATIVE_TYPES = Object.freeze([
  "scene",
  "unit",
  "gauge",
  "progress-rings",
  "radial-bar",
  "polar-line",
  "network",
  "parallel-coordinates",
  "ternary",
  "beeswarm",
  "ecdf",
  "rug",
  "stem-leaf",
  "frequency-polygon",
  "hexbin",
  "percent-stacked-area",
  "heikin-ashi",
  "word-cloud",
  "donut-rings",
  "exploded-pie",
  "raincloud",
  "globe",
  "satellite-map",
  "movement-map",
  "volume-rendering",
]);

const native = new Map();
const prepared = new Map();
const assign = (map, type, ids) => ids.forEach((id) => map.set(id, type));
assign(native, "line", [1, 129, 130]);
assign(native, "bar", [2, 3]);
assign(native, "horizontal-bar", [4]);
assign(native, "grouped-bar", [5]);
assign(native, "stacked-bar", [6]);
assign(native, "percent-stacked-bar", [7]);
assign(native, "diverging-bar", [8]);
assign(native, "range", [9, 300]);
assign(native, "area", [10]);
assign(native, "stacked-area", [11]);
assign(native, "percent-stacked-area", [12]);
assign(native, "pie", [13]);
assign(native, "donut", [14]);
assign(native, "donut-rings", [15]);
assign(native, "exploded-pie", [16]);
assign(native, "scatter", [17]);
assign(native, "bubble", [18]);
assign(native, "dot", [19]);
assign(native, "lollipop", [20]);
assign(native, "unit", [21, 22, 309, 310, 311]);
assign(native, "step", [23]);
assign(native, "line", [24]);
assign(native, "combo", [25]);
assign(native, "histogram", [26]);
assign(native, "box", [27]);
assign(native, "violin", [28]);
assign(native, "density", [29, 30]);
assign(native, "ridgeline", [31]);
assign(native, "raincloud", [32]);
assign(native, "beeswarm", [33]);
assign(native, "strip", [34]);
assign(native, "rug", [35]);
assign(native, "stem-leaf", [36]);
assign(native, "frequency-polygon", [37]);
assign(native, "ecdf", [38, 39]);
assign(native, "error-bars", [42]);
assign(native, "interval", [43, 44]);
assign(native, "hexbin", [47]);
assign(native, "heatmap", [49, 106, 216, 218, 219, 222, 223, 224]);
assign(native, "candlestick", [56]);
assign(native, "ohlc", [57]);
assign(native, "heikin-ashi", [58]);
assign(native, "waterfall", [62]);
assign(native, "funnel", [63]);
assign(native, "gauge", [77, 78, 117, 295, 296, 297, 298, 299]);
assign(native, "sparkline", [79, 135]);
assign(native, "treemap", [86]);
assign(native, "sunburst", [87]);
assign(native, "icicle", [88]);
assign(
  native,
  "network",
  [
    90, 92, 93, 95, 96, 97, 103, 105, 107, 108, 109, 261, 262, 263, 265, 270, 271, 272, 273, 274,
    281, 282, 316, 334, 335, 336,
  ],
);
assign(native, "sankey", [98]);
assign(native, "alluvial", [99]);
assign(native, "chord", [100]);
assign(native, "radar", [111, 112]);
assign(native, "polar-area", [113, 114, 115]);
assign(native, "radial-bar", [116, 119]);
assign(native, "progress-rings", [118]);
assign(native, "polar-line", [121, 182]);
assign(native, "timeline", [126, 136, 139]);
assign(native, "gantt", [127, 137, 138]);
assign(native, "calendar-heatmap", [128]);
assign(native, "streamgraph", [131]);
assign(native, "bump", [133]);
assign(native, "slope", [134, 290]);
assign(native, "choropleth", [146]);
assign(native, "density-map", [147]);
assign(native, "point-map", [148, 149, 163]);
assign(native, "route-map", [151]);
assign(native, "globe", [159]);
assign(native, "satellite-map", [157]);
assign(native, "movement-map", [164]);
assign(native, "volume-rendering", [206]);
assign(native, "vector-field", [184, 185, 248]);
assign(native, "scatter-3d", [196, 209]);
assign(native, "surface", [197]);
assign(native, "mesh", [198, 204]);
assign(native, "parallel-coordinates", [211]);
assign(native, "ternary", [249]);
assign(native, "word-cloud", [286, 287]);
assign(native, "connected-scatter", [301]);
assign(native, "small-multiples", [307, 308]);

// The geometry is the same, but the caller supplies the correctly computed
// scientific/business quantity. These mappings do not calculate those quantities.
assign(
  prepared,
  "scatter",
  [
    40, 41, 45, 46, 51, 85, 181, 187, 220, 221, 250, 251, 252, 256, 313, 319, 320, 321, 322, 338,
    340,
  ],
);
assign(
  prepared,
  "line",
  [
    52, 53, 55, 60, 64, 65, 66, 67, 71, 74, 82, 83, 143, 166, 167, 168, 169, 170, 171, 172, 173,
    174, 175, 176, 177, 178, 179, 191, 192, 193, 213, 235, 238, 239, 240, 241, 242, 243, 244, 245,
    253, 255, 260, 323, 324, 325, 329, 330, 333, 339,
  ],
);
assign(prepared, "step", [54, 68]);
assign(prepared, "bar", [69, 318, 326, 332]);
assign(prepared, "horizontal-bar", [70]);
assign(prepared, "confidence-band", [72, 141, 142]);
assign(prepared, "combo", [73, 76]);
assign(prepared, "pie", [75]);
assign(prepared, "heatmap", [48, 80, 217, 225, 226, 227, 228, 229, 230, 317, 337]);
assign(prepared, "diverging-bar", [84, 291, 292, 312]);
assign(prepared, "network", [91, 94, 110]);
assign(prepared, "polar-area", [123]);
assign(prepared, "small-multiples", [140, 144, 145, 231]);
assign(prepared, "point-map", [150]);
assign(prepared, "contour", [155, 156, 161, 162, 183]);
assign(prepared, "surface", [158, 160, 205]);
assign(prepared, "connected-scatter", [186, 194, 195, 232, 233, 247, 257]);
assign(prepared, "scatter-3d", [210]);
assign(prepared, "alluvial", [212, 315]);
assign(prepared, "polar-line", [246]);
assign(prepared, "lollipop", [254]);
assign(prepared, "waterfall", [328]);
assign(prepared, "histogram", [331]);
assign(
  prepared,
  "function",
  [
    55, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 191, 192, 193, 213,
    235, 238, 239, 243, 244, 245, 253, 255, 260,
  ],
);
assign(prepared, "connected-scatter", [181]);
assign(prepared, "bubble", [220]);
prepared.delete(313);

const requirements = {
  line: "Ordered rows with xKey labels or numeric coordinates and numeric series in keys. For prepared variants supply the named quantity and units; split discontinuities into separate series.",
  function:
    "Numeric xKey and numeric series in keys containing computed function samples. Preserve units; use separate series for discontinuous branches so asymptotes are not connected. The renderer does not evaluate arbitrary code.",
  bar: "Categories in xKey and finite numeric values in keys; preserve signed quantities.",
  "horizontal-bar": "Category labels plus numeric magnitudes; xKey identifies categories.",
  "grouped-bar": "Category labels and two or more comparable numeric series.",
  "stacked-bar": "Categories and numeric components sharing units.",
  "percent-stacked-bar": "Categories and nonnegative components with a nonzero total in each row.",
  "diverging-bar": "Categories with signed values positioned relative to zero.",
  range: "Each row has a label, low and high; high must be at least low.",
  area: "Ordered labels or numeric x coordinates and numeric series.",
  "stacked-area": "Ordered x values and numeric components sharing units.",
  "percent-stacked-area":
    "Ordered x values and nonnegative components with a nonzero total in each row; normalized to 100%.",
  pie: "Category labels and nonnegative shares in the first key; total must be positive.",
  donut: "Category labels and nonnegative shares in the first key; total must be positive.",
  "donut-rings":
    "Category labels with multiple nonnegative series; each series becomes an independently normalized ring.",
  "exploded-pie":
    "Category labels and positive total shares; slices are offset radially while retaining their correct angles.",
  scatter:
    "Numeric xKey and numeric first series key. Prepared variants require supplied coordinates for the named analysis.",
  bubble: "Numeric xKey, numeric y key and nonnegative sizeKey; marker area represents size.",
  dot: "Labels and numeric series values.",
  lollipop: "Labels and numeric magnitudes; each stem starts at zero.",
  unit: "Category labels and nonnegative integer counts in the first key; at most 500 units total.",
  step: "Ordered x values and numeric observations; changes occur at each supplied x.",
  combo:
    "Category or time xKey; first series is bars and remaining series are lines with compatible units.",
  histogram: "Individual numeric observations in a key; bins are computed from the observations.",
  box: "At least two raw numeric observations per displayed column; quartiles are calculated from them.",
  violin:
    "At least two raw numeric observations per displayed column; density is estimated from them.",
  density: "At least two raw numeric observations in each selected series.",
  ridgeline: "At least two raw numeric observations in each selected series.",
  raincloud:
    "At least two raw numeric observations per selected series; density, quartiles and raw points share a scale.",
  beeswarm:
    "Raw observations in numeric columns; points are displaced horizontally to avoid collisions.",
  strip: "Raw observations in numeric columns with per-observation marks.",
  rug: "Raw observations in numeric columns; one tick per observation along a shared scale.",
  "stem-leaf":
    "Finite nonnegative integers up to 999999 in one numeric series; stem is tens and leaf is units.",
  "frequency-polygon":
    "Raw numeric observations; equal-width bins become connected bin-center frequency points.",
  ecdf: "Raw numeric observations; sorted observations become cumulative counts or empirical probabilities.",
  "error-bars": "Numeric estimate in first key and nonnegative numeric error in each row.",
  interval:
    "Labeled low/high intervals; high must be at least low. Supply estimate as value when available.",
  hexbin: "Numeric xKey and numeric first y key; each point contributes once to a hexagonal bin.",
  heatmap:
    "Rows labeled by xKey and numeric matrix columns in keys. Prepared matrices must supply their actual computed cells.",
  candlestick: "Ordered open/high/low/close values with low <= open,close <= high.",
  ohlc: "Ordered open/high/low/close values with valid ranges.",
  "heikin-ashi":
    "Ordered valid raw OHLC candles; smoothed OHLC values are calculated from prior candles.",
  waterfall: "Ordered signed changes in the first key; cumulative totals are calculated.",
  funnel: "Ordered stages with nonnegative counts in the first key.",
  gauge:
    "A value, min (default 0), max (required), and optional target for each labeled row; value/target must lie within the range.",
  sparkline: "Ordered observations in numeric columns.",
  treemap: "Category labels and strictly positive category sizes.",
  sunburst: "Slash-separated hierarchical paths in xKey and positive leaf values.",
  icicle: "Slash-separated hierarchical paths in xKey and positive leaf values.",
  network:
    "Each row has source and target labels and optional positive value. Optional sourceX/sourceY/targetX/targetY provide explicit layout coordinates; otherwise a bounded native layout is used. Semantic edge labels are optional.",
  sankey:
    "Source/target labels and positive flow value for each link; no directed cycles or duplicate links.",
  alluvial: "Source/target labels and positive flow value for each link; no directed cycles.",
  chord: "Source/target labels and nonnegative relationship weights.",
  radar: "Named dimensions in xKey and numeric series on a shared scale.",
  "polar-area": "Named angular sectors with nonnegative values; area is proportional to value.",
  "radial-bar":
    "Named angular sectors with nonnegative values; radial length is proportional to value.",
  "progress-rings": "Labeled value and positive max per ring; value lies between 0 and max.",
  "polar-line":
    "angle in degrees and radius >= 0 in each ordered row; optional series label separates paths.",
  timeline: "Rows with date (number or real YYYY-MM-DD) and a descriptive label.",
  gantt: "Rows with descriptive label and ordered start/end (numbers or real YYYY-MM-DD dates).",
  "calendar-heatmap": "Real YYYY-MM-DD dates in xKey and finite numeric daily values.",
  streamgraph: "Ordered x values and nonnegative series magnitudes.",
  bump: "Ordered categories or time and numeric scores to rank.",
  slope: "Labeled entities with two numeric endpoint series in keys.",
  choropleth: "Country or US state names in xKey and actual region-level values in first key.",
  "density-map":
    "Latitude and longitude point observations. Overlapping translucent marks display point concentration, not a calibrated statistical density surface.",
  "point-map": "lat in [-90,90] and lon in [-180,180]; optional nonnegative magnitude.",
  "route-map": "Ordered lat/lon points forming the requested route.",
  globe:
    "lat/lon points with labels; native orthographic globe can be rotated. It does not fetch satellite imagery.",
  "vector-field": "x, y positions and dx, dy vector components.",
  "scatter-3d":
    "Finite x, y, z coordinates; projections require the caller to supply the projected coordinates.",
  surface: "Complete rectangular x/y grid with z values; no missing cells.",
  mesh: "Complete rectangular x/y grid with z values; no missing cells.",
  "parallel-coordinates":
    "At least two numeric series in keys for each labeled observation; each axis is labeled with its own min/max.",
  ternary: "Nonnegative a, b, c proportions with a positive total; normalized to sum to 1.",
  "word-cloud": "Words in xKey and positive weights in first key; font size encodes weight.",
  "connected-scatter": "Numeric xKey and first y key, in the intended path order.",
  "small-multiples": "Ordered x values and numeric series for separately labeled small charts.",
  "confidence-band":
    "Ordered x values, numeric low/high bounds and optional value estimate. Caller supplies valid uncertainty estimates; no forecasts are invented.",
  contour: "Complete rectangular x/y grid with z values; contour levels are computed.",
  scene:
    "Explicit geometry in data rows: mark is line, rect, circle, ellipse, polygon, polyline, text, or arc; x/y and dimensions use a 1000 by 600 scene. Include labels/units and a description. Numeric point lists only; no HTML, SVG path markup, URLs, event handlers or executable code. Geometry must represent this named visualization, not an unrelated example.",
};

const specific = {
  50: "Supply aligned pairwise scatter panels with actual x/y coordinates, panel labels and consistent within-variable scales.",
  59: "Supply precomputed Renko brick geometry, brick size, price labels and direction in a declarative scene.",
  61: "Supply X/O price-box columns, box size, reversal rule and price labels in a declarative scene.",
  81: "Supply journey stages, actors, actions and actual touchpoints in a labeled declarative scene.",
  88: requirements.icicle,
  89: "Supply hierarchical circle centers and radii with containment; circle area must encode leaf value.",
  91: "Supply hierarchy links with sourceX/sourceY/targetX/targetY positions preserving the actual merge distances; label the distance scale.",
  94: "Provide force-layout sourceX/sourceY/targetX/targetY coordinates computed from the graph; the renderer preserves them. Automatic force optimization is not implied.",
  101: "Supply ordered node positions, arc geometry and edge labels/weights in a declarative scene.",
  102: "Supply bundled edge polylines plus their node labels and hierarchy in a declarative scene.",
  104: "Supply entities with attribute text and cardinality-labeled relationships in a declarative scene.",
  110: "Supply tree links with sourceX/sourceY/targetX/targetY positions preserving branch lengths/topology and labeled taxa.",
  120: "Supply radial hierarchy node coordinates and connecting edges with leaf labels.",
  122: "Supply chronological spiral coordinates, marks and labeled time/radius scales.",
  124: "Supply annular sectors for each labeled row/column cell and a quantitative color legend.",
  125: "Supply stacked annular sector geometry and labels with the correct cumulative radii.",
  132: "Supply signed folded area bands, zero reference and labeled value/color scale.",
  152: "Supply geographic routes projected consistently onto the same coordinate system, with flow widths and geographic labels.",
  153: "Supply area- or distance-adjusted region polygons plus a legend explaining the distortion.",
  154: "Supply geographically projected hexagonal cells, aggregate values and color legend.",
  157: "Exactly one row with date (real YYYY-MM-DD since 2000-02-24), west/south/east/north geographic bounds and optional layer terra or aqua. Loads actual attributed NASA MODIS true-color imagery through the fixed GIBS WMS endpoint. Availability must be checked at runtime.",
  164: "At least two observations per track with finite nonnegative time, lat in [-90,90], lon in [-180,180], and optional track label. Times must be unique within each track. Native play/pause and scrub controls interpolate between observations, including the antimeridian.",
  165: "Supply consistently projected geographic node positions and relationship edges.",
  180: "Supply boundary curves/lines and shaded solution regions, identifying strict versus inclusive boundaries.",
  188: "Supply finite bounded fractal geometry with the generating rule and iteration depth described.",
  189: "Supply computed Mandelbrot escape-time cells and complex-plane axis labels; label the iteration limit.",
  190: "Supply computed Julia escape-time cells, the complex parameter and iteration limit.",
  199: "Supply projected bar polygons with depth ordering and labeled x/y/z scales; true orbit controls require a 3D bar renderer.",
  200: "Supply projected connected x/y/z line geometry and axes; a static projection does not imply 3D rotation.",
  201: "Supply projected x/y/z points with correctly area-scaled bubbles, depth ordering and axes.",
  202: "Supply projected vector origins/endpoints, arrowheads and x/y/z axes.",
  203: "Supply projected level curves, level values and x/y/z axis labels.",
  206: "Complete rectangular x/y/z scalar grid, with 2–16 unique coordinates on each axis and value normalized to [0,1]. Native direct volume rendering uses back-to-front splats and a scalar-to-opacity transfer function, with rotation, tilt and opacity controls.",
  207: "Supply projected voxel faces with depth ordering and color/value legend.",
  208: "Supply projected triangulated isosurface faces and the isovalue; extraction is a separate computation.",
  214: "Supply labeled facial glyphs and an explicit feature-to-variable legend.",
  215: "Supply glyph geometry and an explicit attribute-to-variable legend.",
  234: "Supply the Smith-chart impedance/admittance grid and computed reflection-coefficient trajectory; label normalization impedance.",
  231: "Supply gain/phase series against an explicitly logarithmic frequency coordinate (e.g. log10 Hz), with labeled units in the panels. No transfer-function calculation is implied.",
  236: "Supply actual phase boundaries and labels for the chosen substances/conditions; do not infer missing measurements.",
  237: "Supply psychrometric curve geometry for the stated pressure with temperature/humidity/enthalpy axes and units.",
  258: "Supply logarithmic pressure/skewed temperature grid, measured profile and labeled units.",
  259: "Supply standard-deviation radial coordinates, correlation angles and centered-RMS contours with labels.",
  264: "Supply lane labels, process steps and cross-lane connectors with consistent event order.",
  266: "Supply participant lifelines, ordered messages and activation spans; label request/response directions.",
  267: "Supply class compartments, names, attributes, methods and typed relationship arrows.",
  268: "Supply activity nodes, branches, joins and explicitly labeled guards.",
  269: "Supply actors, use-case ovals and labeled include/extend associations.",
  275: "Supply correct circuit symbols, nets, pin labels and component values.",
  276: "Supply set regions and correctly positioned intersections/labels; sizes need not encode cardinality unless stated.",
  277: "Supply only actual set relationships with containment/intersections and labels.",
  278: "Supply effect label, cause categories and branch connectors.",
  279: "Supply fault events and correct AND/OR gate geometry with labels.",
  280: "Supply correct logic gate symbols, signal names and directed wires.",
  283: "Supply BPMN event/task/gateway/pool shapes and meaningful flows.",
  284: "Supply variables and signed causal links with reinforcing/balancing loop labels.",
  285: "Supply stocks, flows, valves and auxiliary dependencies with units.",
  288: "Supply category-width and within-category-height rectangles encoding the actual joint values.",
  289: "Supply nested rectangles proportional to joint counts plus category labels.",
  293: "Supply ordered trapezoid/pyramid layers whose area or width encoding is explicitly stated.",
  294: "Supply triangle subdivisions and labels explaining the chosen encoding; use ternary for three-part proportions.",
  302: "Supply nonoverlapping circle positions and radii proportional to square root of value.",
  303: "Supply actual Voronoi cell polygons from supplied seed points.",
  304: "Supply hierarchical Voronoi polygons with area proportional to leaf values.",
  305: "Supply intersection membership rows and accurately aligned intersection-size bars.",
  306: "Supply value-positioned short marks and scale labels.",
  314: "Supply proportional mosaic rectangles with marginal and joint labels.",
  313: "Supply points with two labeled quantitative axes, explicit vertical/horizontal thresholds and four quadrant labels.",
  327: "Supply computed SHAP contributions and feature values with a zero axis and feature/color legend; contributions are not inferred by the renderer.",
};

export const VISUALIZATION_CATALOG = Object.freeze(
  groups
    .flatMap(([family, names]) => names.split("|").map((name) => ({ family, name })))
    .map((entry, index) => {
      const id = index + 1;
      const renderer = native.get(id) ?? prepared.get(id) ?? "scene";
      const slug = entry.name
        .toLowerCase()
        .replaceAll("–", "-")
        .replaceAll("&", "and")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const status = native.has(id) ? "native" : prepared.has(id) ? "prepared-data" : "declarative";
      return Object.freeze({
        id,
        slug,
        ...entry,
        renderer,
        mode: renderer,
        status,
        dataRequirements: specific[id] ?? requirements[renderer],
        verification: "not-individually-verified",
      });
    }),
);

export function getVisualization(value) {
  return (
    VISUALIZATION_CATALOG.find(
      (entry) =>
        entry.id === value ||
        entry.slug === value ||
        entry.name.toLowerCase() === String(value).toLowerCase(),
    ) ?? null
  );
}

export const VISUALIZATION_CAPABILITIES = Object.freeze(
  [
    [
      "Live streaming data",
      "requires-data-source",
      "New supplied chart specs rerender and reset local edits. Continuous updates require an authorized source and explicit refresh lifecycle; no provider subscription is implied.",
    ],
    [
      "Animated transitions",
      "implemented",
      "Opt-in chart-view fade on updates; the reduced-motion preference disables animation.",
    ],
    [
      "Hover tooltips",
      "implemented",
      "Recharts tooltips and native SVG title labels expose values.",
    ],
    [
      "Click-to-expand",
      "implemented",
      "Request fullscreen in chat and activate the native fullscreen action on supported views.",
    ],
    [
      "Zoom and pan",
      "family-specific",
      "Ordered-row window zoom and pan; bounded declarative scenes also provide geometric zoom, pan and reset controls.",
    ],
    [
      "Interactive legends",
      "family-specific",
      "Numeric-series visibility controls preserve at least one active series; structural plot fields remain intact.",
    ],
    [
      "Drill-down navigation",
      "family-specific",
      "Slash-delimited hierarchy paths support explicit selection and breadcrumb navigation.",
    ],
    [
      "Real-time updates",
      "requires-data-source",
      "New response data can rerender; autonomous provider subscriptions are not implied.",
    ],
    [
      "Time range selection",
      "family-specific",
      "Ordered date rows support an explicit local time window.",
    ],
    [
      "Dynamic filtering",
      "family-specific",
      "Local label/value search on supported row families; grids and structural link data are protected from invalid partial filtering.",
    ],
    [
      "3D rotation",
      "family-specific",
      "Native surface, mesh, scatter-3d, globe and scalar volume plots have real projection controls.",
    ],
    [
      "Adjustable sliders",
      "family-specific",
      "Bounded data ranges, named mathematical templates and spatial views have native sliders.",
    ],
    [
      "Cross-chart synchronization",
      "family-specific",
      "Opt-in range proportions synchronize within the same principal and message scope. Data values are not broadcast between charts.",
    ],
    [
      "Drag-and-drop data points",
      "family-specific",
      "Vertical local edits for the first 200 visible numeric-x line, scatter and function points, with keyboard alternatives and an edited-view label.",
    ],
    [
      "Interactive mathematical equations",
      "family-specific",
      "Five named safe function templates accept bounded coefficients. Arbitrary mathematical expressions and model-written code are never evaluated.",
    ],
    [
      "Automatic trendlines",
      "family-specific",
      "Centered least-squares linear fits on numeric or timestamp x values report R² and the observed sample count.",
    ],
    [
      "Predictive forecasting",
      "limited-model",
      "Explicit linear extrapolation uses the median observed x interval for at most 12 separately labeled estimated points. No confidence or predictive-quality claim is made.",
    ],
    [
      "Data annotations",
      "implemented",
      "Up to eight local plain-text labels and notes below the plot, included in image exports; scenes also retain supplied labels.",
    ],
    [
      "Fullscreen mode",
      "browser-dependent",
      "Native fullscreen entry and exit, with a truthful unavailable state when the browser cannot support it.",
    ],
    [
      "Image, SVG, PDF and CSV export",
      "implemented",
      "CSV, SVG, PNG and raster-backed PDF export from actual SVG or native tables. Raster sides are bounded to 4096 pixels. External NASA imagery must embed successfully through exact-origin CORS or the export fails explicitly.",
    ],
    [
      "Dark and light mode",
      "implemented",
      "Per-chart match-app, light and dark settings preserve semantic theme tokens.",
    ],
    [
      "Responsive mobile layouts",
      "implemented",
      "Responsive chart containers and bounded SVG viewBoxes.",
    ],
    [
      "Interactive data tables",
      "implemented",
      "Paginated 25-row underlying-data tables provide filtering and local numeric edits for supported families, with original data preserved.",
    ],
    [
      "Custom color palettes",
      "implemented",
      "Original, ocean, high-contrast and neutral palettes, plus a validated custom first color. No arbitrary CSS or URLs.",
    ],
    [
      "Multi-axis comparisons",
      "family-specific",
      "Basic line, step, area and bar charts support an explicit right-side numeric series axis. Its derived trend and extrapolation series retain that axis. Parallel coordinates provide independent numeric axes.",
    ],
    [
      "AI-generated chart explanations",
      "implemented",
      "An explicit explain action sends at most 30 visible rows with truncation, local-edit and estimate labels through the chat follow-up callback. Ordinary explanatory text and data-source citations remain outside chart JSON.",
    ],
  ].map(([name, status, detail], index) =>
    Object.freeze({
      id: index + 1,
      name,
      status,
      detail,
      verification: "not-individually-verified",
    }),
  ),
);

export const VISUALIZATION_CATALOG_INSTRUCTIONS = `The visualization catalog contains all 340 requested names. Select a real renderer using a kova-chart object with catalogId (1-340) or visualization (exact catalog name/slug) plus title, xKey, keys and bounded data. Native/prepared-data variants use their specified renderer; prepared-data plots require correctly computed source quantities, not fabricated measurements. For specialized diagrams, type="scene" uses inert geometry rows in a 1000x600 view: {mark:"line",x:10,y:20,x2:50,y2:60}, {mark:"rect",x:10,y:20,width:100,height:40}, {mark:"circle",x:20,y:20,r:10}, {mark:"text",x:20,y:20,text:"Label"}, {mark:"polygon",points:"10,20 30,40 50,20"}, or {mark:"arc",x:100,y:100,r:60,inner:30,start:0,end:90}. Optional fill/stroke must be hex colors or none. Include a plain description and accurate labels/units. Never emit SVG markup, paths, HTML, URLs, handlers or executable code. Scene geometry is a static depiction, not proof of a specialized analysis or runtime. Satellite maps use actual attributed NASA GIBS imagery with a date and bounding box; imagery availability is checked at load time. Movement maps use supplied timestamped positions with playback controls. Volume plots require a complete normalized scalar grid and use depth-composited volume splats. State missing data or unsupported interactions clearly. Prefer a useful ordinary-text introduction before visualizations and explain meaningful limitations after them. Native additions: unit uses integer counts <=500 total; gauge uses value/min/max/target; progress-rings uses value/max; radial-bar uses categories/value; polar-line uses angle in degrees and radius; network uses source/target labels plus optional sourceX/sourceY/targetX/targetY and label; parallel-coordinates uses numeric keys; ternary uses nonnegative a/b/c; beeswarm/raincloud/rug/ecdf/stem-leaf/frequency-polygon use raw numeric observations; hexbin uses numeric xKey and first y key; percent-stacked-area uses nonnegative series; heikin-ashi uses raw valid OHLC; word-cloud uses labels/positive weights; donut-rings uses multiple nonnegative series; globe uses lat/lon points. Do not silently substitute another chart when data is incompatible.`;

/** Keep routine chat/tool turns small; send only the schemas relevant to the request. */
export function visualizationInstructionsForRequest(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const query = value.slice(0, 12_000).toLowerCase().replaceAll("–", "-");
  const matches = VISUALIZATION_CATALOG.map((entry) => {
    const words = entry.name.toLowerCase().replaceAll("–", "-");
    const stem = words.replace(/ (?:chart|graph|plot|diagram|visualization|map|curve)$/, "");
    const score = query.includes(words)
      ? words.length + 20
      : stem.length >= 4 &&
          new RegExp(`(?:^|\\W)${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\W)`).test(query)
        ? stem.length
        : 0;
    return { entry, score };
  })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ entry }) => entry);
  if (
    !matches.length &&
    !/\b(?:chart|graph|plot|diagram|visuali[sz](?:e|ation)|histogram|heatmap|treemap|sankey)\b/.test(
      query,
    )
  )
    return "";
  const contract =
    'Use a complete kova-chart JSON fence for useful visualizations. Shape: {"type":"bar","title":"Title","xKey":"name","keys":["value"],"data":[{"name":"A","value":3}]}. Put ordinary text before it by default, explanations and data-source citations outside the fence. Use supplied/verified data or label illustrative data. Numeric values must be finite. Never invent analysis or silently substitute a different chart.';
  if (!matches.length) return contract;
  const details = matches
    .map(
      (entry) =>
        `${entry.name}: catalogId ${entry.id}, type "${entry.renderer}", ${entry.status}. ${entry.dataRequirements}`,
    )
    .join("\n");
  const scene = matches.some((entry) => entry.renderer === "scene")
    ? '\nScene data rows use mark line/rect/circle/ellipse/polygon/polyline/text/arc in a 1000x600 coordinate system. Example: {"mark":"rect","x":10,"y":20,"width":100,"height":50,"fill":"#3b82f6","label":"Meaning"}; text uses x/y/text; polygon/polyline use a numeric "x,y x,y" points string; arc uses x/y/r/inner/start/end (degrees). Include description. Only inert geometry is accepted; no markup, URLs, handlers or code.'
    : "";
  return `${contract}\nRelevant catalog contracts:\n${details}${scene}`;
}
