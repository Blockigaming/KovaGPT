import { DEFAULT_CONSUMER_MODEL } from "../../src/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "../../src/lib/kova-foundation-models.mjs";

const allowedStylesheets = new Set([
  "src/styles/assistant-overlays.css",
  "src/styles/composer-core.css",
  "src/styles/mobile-web-fixes.css",
  "src/styles/phone-equivalence.css",
  "src/styles/settings-reference.css",
  "src/styles/sidebar-core.css",
]);

const maxScreenshotBytes = 2_000_000;
const maxEditBytes = 4_000;
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");

export async function proposeUiRepair({ enabled = false, evidence, authorize, requestModel }) {
  if (!enabled) return { status: "disabled" };
  const { sourceSha, test, project, path, source, screenshot } = evidence ?? {};
  if (
    !/^[0-9a-f]{40}$/.test(sourceSha ?? "") ||
    !allowedStylesheets.has(path) ||
    typeof source !== "string" ||
    !source.length ||
    Buffer.byteLength(source) > 48_000 ||
    typeof test !== "string" ||
    !test.length ||
    test.length > 240 ||
    typeof project !== "string" ||
    !/^[a-z0-9-]{1,60}$/.test(project) ||
    !Buffer.isBuffer(screenshot) ||
    !screenshot.subarray(0, 8).equals(pngSignature) ||
    screenshot.length > maxScreenshotBytes
  ) {
    return { status: "invalid-evidence" };
  }

  const model = HOSTED_MODEL_MAP[DEFAULT_CONSUMER_MODEL];
  const maxOutputTokens = 1_500;
  const approved = await authorize({
    sourceSha,
    test,
    project,
    model,
    maxOutputTokens,
    inputBytes: Buffer.byteLength(source) + screenshot.length,
  });
  if (approved !== true) return { status: "not-authorized" };

  const edit = await requestModel({
    model,
    maxOutputTokens,
    test,
    project,
    path,
    source,
    screenshot,
  });
  if (edit === null) return { status: "no-proposal" };
  if (
    !edit ||
    typeof edit.reason !== "string" ||
    !edit.reason.trim() ||
    edit.reason.length > 1_000 ||
    typeof edit.before !== "string" ||
    !edit.before.trim() ||
    typeof edit.after !== "string" ||
    edit.before === edit.after ||
    Buffer.byteLength(edit.before) > maxEditBytes ||
    Buffer.byteLength(edit.after) > maxEditBytes ||
    /(?:@import\b|url\s*\(|image-set\s*\()/i.test(edit.after)
  ) {
    return { status: "invalid-proposal" };
  }

  const offset = source.indexOf(edit.before);
  if (offset < 0 || offset !== source.lastIndexOf(edit.before)) {
    return { status: "ambiguous-edit" };
  }

  return {
    status: "proposed",
    sourceSha,
    test,
    project,
    path,
    reason: edit.reason,
    before: edit.before,
    after: edit.after,
  };
}
