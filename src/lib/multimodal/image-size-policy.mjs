export const IMAGE_SHAPES = Object.freeze([
  { id: "1:1", label: "Square", size: "1024x1024" },
  { id: "3:2", label: "Landscape", size: "1536x1024" },
  { id: "2:3", label: "Portrait", size: "1024x1536" },
  { id: "16:9", label: "Widescreen", size: "1536x864" },
  { id: "9:16", label: "Story", size: "864x1536" },
]);
export function validCustomImageSize(size) {
  if (typeof size !== "string" || !/^\d{3,4}x\d{3,4}$/u.test(size)) return false;
  const [width, height] = size.split("x").map(Number);
  return (
    width % 16 === 0 &&
    height % 16 === 0 &&
    width <= 3840 &&
    height <= 3840 &&
    width / height >= 1 / 3 &&
    width / height <= 3 &&
    width * height >= 655360 &&
    width * height <= 8294400
  );
}
export function supportsCustomImageSizes(model) {
  return /^gpt-image-(?:2(?:-\d{4}-\d{2}-\d{2})?|2\.5-(?:flare|sunburst)(?:-\d{4}-\d{2}-\d{2})?)$/u.test(
    model ?? "",
  );
}
export function supportsImageEdits(model) {
  return (
    supportsCustomImageSizes(model) ||
    /^(?:gpt-image-1(?:\.5|-mini)?|chatgpt-image-latest)$/u.test(model ?? "")
  );
}

export function normalizeImageRatio(value) {
  return IMAGE_SHAPES.find(({ id }) => id === value)?.id;
}

export function requestedChatImageRatio(prompt) {
  const pattern = /(?<![\d:])(16|9|3|2|1)\s*[:：]\s*(16|9|3|2|1)(?![\d:])/gu;
  const ratios = [...prompt.matchAll(pattern)].reverse();
  for (const [, width, height] of ratios) {
    const ratio = normalizeImageRatio(`${width}:${height}`);
    if (ratio) return ratio;
  }
  const named =
    /\b(square|landscape|portrait|widescreen|vertical)\s+(?:format|orientation|ratio|layout)\b/iu;
  const orientation = named.exec(prompt)?.[1].toLowerCase();
  return {
    square: "1:1",
    landscape: "3:2",
    portrait: "2:3",
    widescreen: "16:9",
    vertical: "9:16",
  }[orientation];
}

const IMAGE_RATIO_REVISION =
  /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:make|change|resize|regenerate|redo|recreate|switch|set|use)\b/iu;
const GENERATED_CHAT_IMAGE =
  /^!\[(?:generated image|Animation sprite sheet|Sticker pack sprite sheet)\]\(/u;

function isImageRatioRevision(prompt) {
  return IMAGE_RATIO_REVISION.test(prompt) && requestedChatImageRatio(prompt) !== undefined;
}

export function chatImageRevisionPrompt(messages, userIndex, prompt) {
  if (!isImageRatioRevision(prompt)) return null;
  const revisions = [];
  for (let index = userIndex; index >= 2; index -= 2) {
    const reply = messages[index - 1];
    const prior = messages[index - 2];
    if (reply?.role !== "assistant" || prior?.role !== "user") break;
    if (!GENERATED_CHAT_IMAGE.test(reply.content)) break;
    revisions.push(prior.content);
    if (!isImageRatioRevision(prior.content)) break;
  }
  if (revisions.length === 0) return null;
  return `${revisions.reverse().join("\n\nRevision: ")}\n\nLatest revision: ${prompt}`;
}

export function resolveChatImageSize(prompt, preference, model) {
  const ratio = requestedChatImageRatio(prompt) ?? normalizeImageRatio(preference) ?? "1:1";
  if ((ratio === "16:9" || ratio === "9:16") && !supportsCustomImageSizes(model)) return null;
  return IMAGE_SHAPES.find(({ id }) => id === ratio)?.size ?? "1024x1024";
}

export function compactGeneratedImageForChatHistory(content) {
  const image =
    /^!\[(generated image|Animation sprite sheet|Sticker pack sprite sheet)\]\(data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+\)/u;
  return content.replace(image, "![$1](generated-image)");
}
