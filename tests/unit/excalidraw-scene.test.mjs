import assert from "node:assert/strict";
import test from "node:test";
import {
  prepareExcalidrawAttachment,
  serializeExcalidrawDrawing,
  summarizeExcalidrawScene,
} from "../../src/lib/excalidraw-scene.mjs";
import { FILE_PREVIEW_LIMITS, parseFilePreviewDrawing } from "../../src/lib/file-preview.mjs";

test("Excalidraw scene attachments contain bounded text and layout without links or embedded files", () => {
  const payload = {
    type: "excalidraw",
    version: 2,
    elements: [
      { type: "text", text: "Decision", x: 10, y: 20, link: "private-link" },
      { type: "text", text: "deleted text", isDeleted: true },
      { type: "arrow", x: 29.2, y: 21.8 },
      { type: "script", text: "unexpected" },
    ],
    appState: { private: "private-state" },
    files: { first: { dataURL: "private-media" } },
  };
  const summary = summarizeExcalidrawScene(JSON.stringify(payload));
  assert.deepEqual(JSON.parse(summary).elements, [
    { type: "text", text: "Decision", position: [10, 20] },
    { type: "arrow", position: [29, 22] },
  ]);
  assert.doesNotMatch(summary, /private|deleted text|unexpected/);
  assert.throws(() => summarizeExcalidrawScene('{"type":"excalidraw","version":1}'), /version 2/);
});

test("Kova strokes export as editable Excalidraw freedraw elements", () => {
  const raw = serializeExcalidrawDrawing(
    [
      {
        color: "#ffffff",
        width: 5,
        points: [
          [30, 40],
          [12, 55],
        ],
      },
    ],
    "#202020",
  );
  const scene = JSON.parse(raw);
  assert.equal(scene.type, "excalidraw");
  assert.equal(scene.version, 2);
  assert.equal(scene.appState.viewBackgroundColor, "#202020");
  assert.deepEqual(scene.elements[0].points, [
    [0, 0],
    [-18, 15],
  ]);
  assert.equal(scene.elements[0].type, "freedraw");
  assert.equal(scene.elements[0].strokeWidth, 5);
  assert.deepEqual(JSON.parse(summarizeExcalidrawScene(raw)).elements, [
    { type: "freedraw", position: [30, 40] },
  ]);
});

test("sanitized attachments preserve supported geometry, text, rotation and colors without external fields", () => {
  const source = JSON.stringify({
    type: "excalidraw",
    version: 2,
    appState: {
      collaborators: { email: "private@example.invalid" },
      viewBackgroundColor: "url(https://tracker.invalid)",
    },
    files: { image: { dataURL: "private-media" } },
    elements: [
      {
        id: "private-id",
        type: "rectangle",
        x: -120,
        y: 90,
        width: 240,
        height: 60,
        angle: 0.5,
        strokeColor: "#123456",
        backgroundColor: "#abcdef",
        strokeWidth: 3,
        opacity: 75,
        link: "https://tracker.invalid",
        customData: { apiKey: "private-key" },
      },
      {
        type: "arrow",
        x: 20,
        y: 40,
        width: 100,
        height: 60,
        points: [
          [0, 0],
          [20, 60],
          [100, 30],
        ],
        strokeColor: "#222222",
        startBinding: { elementId: "private-id" },
      },
      {
        type: "text",
        x: 30,
        y: 70,
        width: 120,
        height: 40,
        text: "Decision\nNext step",
        fontSize: 18,
        strokeColor: "#444444",
      },
      { type: "image", x: 0, y: 0, fileId: "image" },
      { type: "embeddable", x: 0, y: 0, link: "https://tracker.invalid" },
    ],
  });
  const before = parseFilePreviewDrawing(source);
  const prepared = prepareExcalidrawAttachment(source);
  const scene = JSON.parse(prepared.text);
  assert.equal(prepared.sanitized, true);
  assert.equal(prepared.omitted, 2);
  assert.match(prepared.note, /Sanitized Excalidraw scene/);
  assert.match(prepared.note, /2 unsupported or over-limit elements were omitted/);
  assert.equal(scene.type, "excalidraw");
  assert.equal(scene.version, 2);
  assert.equal(scene.elements.length, 3);
  assert.equal(scene.elements[0].x, -120);
  assert.equal(scene.elements[0].width, 240);
  assert.equal(scene.elements[0].angle, 0.5);
  assert.equal(scene.elements[0].strokeColor, "#123456");
  assert.equal(scene.elements[0].opacity, 75);
  assert.deepEqual(scene.elements[1].points, [
    [0, 0],
    [20, 60],
    [100, 30],
  ]);
  assert.equal(scene.elements[2].text, "Decision\nNext step");
  assert.deepEqual(scene.files, {});
  assert.deepEqual(scene.appState, { viewBackgroundColor: "#ffffff" });
  assert.ok(scene.elements.every((element) => element.link === null));
  assert.doesNotMatch(prepared.text, /tracker|private-|apiKey|collaborators|dataURL|fileId/);
  const reopened = parseFilePreviewDrawing(prepared.text);
  assert.equal(reopened.sanitized, true);
  assert.equal(reopened.omitted, 2);
  assert.deepEqual(reopened.elements, before.elements);
  assert.deepEqual(reopened.viewBox, before.viewBox);
  const dark = prepareExcalidrawAttachment(
    serializeExcalidrawDrawing(
      [
        {
          color: "#ffffff",
          width: 3,
          points: [
            [0, 0],
            [20, 30],
          ],
        },
      ],
      "#202020",
    ),
  );
  assert.equal(parseFilePreviewDrawing(dark.text).background, "#202020");
  assert.equal(parseFilePreviewDrawing(dark.text).elements[0].stroke, "#ffffff");
});

test("sanitized scene stays bounded and rejects invalid version or enormous input", () => {
  const source = JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: Array.from({ length: 250 }, (_, index) => ({
      type: "rectangle",
      x: index * 10,
      y: 20,
      width: 10,
      height: 10,
    })),
  });
  const result = prepareExcalidrawAttachment(source);
  assert.equal(JSON.parse(result.text).elements.length, FILE_PREVIEW_LIMITS.drawingElements);
  assert.equal(result.omitted, 50);
  assert.ok(result.text.length <= FILE_PREVIEW_LIMITS.characters);
  assert.ok(parseFilePreviewDrawing(result.text));
  assert.throws(
    () => prepareExcalidrawAttachment("x".repeat(FILE_PREVIEW_LIMITS.characters + 1)),
    /500,000/,
  );
  assert.throws(
    () => prepareExcalidrawAttachment('{"type":"excalidraw","version":1,"elements":[]}'),
    /version 2/,
  );
});
