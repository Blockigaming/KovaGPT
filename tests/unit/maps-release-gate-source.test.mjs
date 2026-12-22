import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const expectedSidebarCallers = [
  "src/components/AppShell.tsx",
  "src/components/ImageWorkspace.tsx",
  "src/routes/index.tsx",
];

test("MAN-09 keeps the release gate closed", () => {
  const gate = readFileSync("src/lib/maps-release-gate.ts", "utf8");

  assert.match(gate, /export const MAPS_RELEASE_APPROVED = false;/u);
});

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.isFile() && /\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

test("every Sidebar caller supplies the Maps release decision", () => {
  const callers = sourceFiles("src")
    .filter((path) => /<Sidebar(?:\s|\/?>)/u.test(readFileSync(path, "utf8")))
    .sort();

  assert.deepEqual(callers, expectedSidebarCallers);
  for (const path of callers) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /import \{ MAPS_RELEASE_APPROVED \} from "@\/lib\/maps-release-gate";/u);
    assert.match(
      source,
      /<Sidebar[\s\S]*?mapsReleaseApproved=\{MAPS_RELEASE_APPROVED\}[\s\S]*?\/>/u,
    );
  }
});

test("Sidebar exposes and applies the Maps release decision", () => {
  const sidebar = readFileSync("src/components/Sidebar.tsx", "utf8");

  assert.match(sidebar, /mapsReleaseApproved = false/u);
  const expression = sidebar.match(/const availableShortcuts = ([\s\S]*?);\n/u)?.[1];
  assert.ok(expression, "Collapsed navigation must use the approved shortcut filter");
  const filter = new Function("SIDEBAR_ITEMS", "mapsReleaseApproved", `return ${expression}`);
  const shortcuts = [
    { id: "maps", to: "/maps" },
    { id: "projects", to: "/projects" },
  ];
  assert.deepEqual(
    filter(shortcuts, false).map((item) => item.id),
    ["projects"],
  );
  assert.deepEqual(
    filter(shortcuts, true).map((item) => item.id),
    ["maps", "projects"],
  );
  assert.match(
    sidebar,
    /railShortcuts\.map\([\s\S]*?availableShortcuts\.find\([\s\S]*?if \(!shortcut\) return null;[\s\S]*?railLink\(shortcut\.to/,
  );
  assert.doesNotMatch(sidebar, /<Link to="\/maps"/u);
  assert.match(
    sidebar,
    /mapsReleaseApproved && railShortcuts\.includes\("maps"\)\s*\?\s*navLink\("\/maps", "Maps", Map\)\s*:\s*null/u,
  );
});

test("Maps route metadata does not advertise an unapproved provider experience", () => {
  const route = readFileSync("src/routes/maps.tsx", "utf8");

  assert.match(
    route,
    /Maps is unavailable while provider, legal, privacy, capacity, and cost approval is pending\./u,
  );
  assert.doesNotMatch(route, /Explore real places/u);
});
