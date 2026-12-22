import assert from "node:assert/strict";
import test from "node:test";
import {
  FILE_PREVIEW_LIMITS,
  filePreviewKind,
  filePreviewText,
  parseExtractedWorkbook,
  parseFilePreviewDrawing,
  parseFilePreviewTable,
  previewDelimiter,
} from "../../src/lib/file-preview.mjs";

test("CSV preview preserves quoted commas, multiline cells, escaped quotes, CRLF and inert formulas", () => {
  const value = parseFilePreviewTable(
    '\uFEFFName,Notes,Formula\r\nAda,"Hello, world\nsecond line",=SUM(A1:A2)\r\nBob,"He said ""yes""",<img src=x onerror=alert(1)>\r\n',
  );
  assert.deepEqual(value.headers, ["Name", "Notes", "Formula"]);
  assert.deepEqual(value.rows, [
    ["Ada", "Hello, world\nsecond line", "=SUM(A1:A2)"],
    ["Bob", 'He said "yes"', "<img src=x onerror=alert(1)>"],
  ]);
  assert.equal(value.malformed, false);
  assert.equal(value.truncated, false);
});

test("TSV/semicolon selection ignores quoted delimiters and preserves empty cells", () => {
  const source = { name: "export.csv", text: '"Name, extra";Count;Empty\nAlice;10;\n' };
  assert.equal(previewDelimiter(source), ";");
  assert.deepEqual(parseFilePreviewTable(source.text, previewDelimiter(source)).rows, [
    ["Alice", "10", ""],
  ]);
  assert.equal(previewDelimiter({ name: "export.tsv", text: "a\tb" }), "\t");
  assert.equal(filePreviewKind({ name: "not-a-table.log", text: "name,count\nAda,7" }), "text");
  assert.equal(filePreviewKind({ name: "data.bin", mimeType: "text/csv", text: "a,b" }), "table");
});

test("malformed and bounded tables retain visible values and report their exact limitations", () => {
  assert.equal(parseFilePreviewTable('a,b\n"unfinished').malformed, true);
  assert.equal(parseFilePreviewTable("a,b\nonly one").malformed, true);
  const limits = { ...FILE_PREVIEW_LIMITS, rows: 2, columns: 2, cellCharacters: 3 };
  const value = parseFilePreviewTable(
    "name,count,hidden\nabcdef,10,secret\nBob,20,z\nSam,30,q",
    ",",
    limits,
  );
  assert.equal(value.rows.length, 2);
  assert.deepEqual(value.headers, ["nam", "cou"]);
  assert.deepEqual(value.rows[0], ["abc", "10"]);
  assert.equal(value.truncated, true);
  const exact = parseFilePreviewTable("a\nx\ny", ",", { ...FILE_PREVIEW_LIMITS, rows: 2 });
  assert.equal(exact.truncated, false);
  assert.equal(
    parseFilePreviewTable("a\nx\ny\nz", ",", { ...FILE_PREVIEW_LIMITS, rows: 2 }).truncated,
    true,
  );
});

test("workbook preview requires explicit extractor sheet and cell addresses, preserving sparse coordinates", () => {
  const value = parseExtractedWorkbook(
    "[Sheet: Revenue]\nA1: Name\tC1: Total\nA3: Ada\tC3: 20 [cached formula value]\n[Sheet: Empty]\n",
  );
  assert.equal(value.length, 2);
  assert.deepEqual(value[0].headers, ["A", "C"]);
  assert.deepEqual(value[0].rowNumbers, [1, 3]);
  assert.deepEqual(value[0].rows, [
    ["Name", "Total"],
    ["Ada", "20 [cached formula value]"],
  ]);
  assert.equal(value[1].rows.length, 0);
  assert.equal(
    filePreviewKind({ name: "finance.xlsx.extracted.txt", text: "[Sheet: Revenue]" }),
    "workbook",
  );
  for (const input of [
    "ordinary extracted text",
    "[Sheet: X]\nmissing address",
    "[Sheet: X]\nA1: text\twith an ambiguous tab",
    "[Sheet: X]\nA1: one\tB2: different row",
    "[Sheet: X]\nA1: one\tA1: duplicate",
    "[Sheet: X]\nXFE1: outside Excel",
  ])
    assert.equal(parseExtractedWorkbook(input), null, input);
});

test("bounded text lines remain text; a huge file cannot produce unbounded DOM rows", () => {
  const input = "<script>not executed</script>\r\n" + "line\n".repeat(12_000);
  const value = filePreviewText(input);
  assert.equal(value.lines.length, FILE_PREVIEW_LIMITS.textLines);
  assert.equal(value.lines[0], "<script>not executed</script>");
  assert.equal(value.truncated, true);
});

test("Excalidraw preview admits only finite native geometry and fits large/off-origin rotated shapes", () => {
  const scene = {
    type: "excalidraw",
    version: 2,
    files: { malicious: { dataURL: "javascript:alert(1)" } },
    elements: [
      {
        type: "rectangle",
        x: 900_000,
        y: -500_000,
        width: 100,
        height: 50,
        angle: Math.PI / 2,
        strokeColor: "url(https://tracker.invalid/x)",
        backgroundColor: "#abcdef",
        link: "javascript:alert(1)",
      },
      {
        type: "freedraw",
        x: -10,
        y: 20,
        points: [
          [0, 0],
          [5, 10],
          [20, 30],
        ],
        strokeColor: "#000",
      },
      { type: "text", x: 10, y: 10, text: "<script>alert(1)</script>", fontSize: 18 },
      { type: "image", x: 0, y: 0, fileId: "malicious" },
      { type: "embeddable", x: 0, y: 0, link: "https://tracker.invalid" },
      {
        type: "line",
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [2_000_000, 0],
        ],
      },
    ],
  };
  const value = parseFilePreviewDrawing(JSON.stringify(scene));
  assert.equal(value.elements.length, 3);
  assert.equal(value.omitted, 3);
  assert.equal(value.elements[0].stroke, "#666666");
  assert.equal(value.elements[2].text, "<script>alert(1)</script>");
  assert.ok(value.viewBox[0] <= -10 && value.viewBox[1] < -500_000);
  assert.ok(value.viewBox[0] + value.viewBox[2] > 900_000);
  assert.ok(value.viewBox.every(Number.isFinite));
  assert.doesNotMatch(JSON.stringify(value), /javascript:|tracker.invalid|dataURL|fileId/);
  assert.equal(parseFilePreviewDrawing('{"type":"excalidraw","version":1,"elements":[]}'), null);
  assert.equal(parseFilePreviewDrawing("<svg onload=alert(1)>"), null);
  assert.equal(
    parseFilePreviewDrawing(JSON.stringify({ kind: "Excalidraw diagram", elements: [] })),
    null,
  );
});
