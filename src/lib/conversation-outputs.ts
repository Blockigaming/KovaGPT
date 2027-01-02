import { type ChatOutputFormat } from "./chat-output-templates";
import type { Attachment, Conversation } from "./chat-store";
import {
  detectArtifactKind,
  extractCodeBlocks,
  type ArtifactKind,
} from "../components/artifact-utils";
import { extractResponseFiles, type ResponseFile } from "./response-files.mjs";
import { safeImageUrl } from "./safe-image-url";

export type ConversationOutput = {
  id: string;
  messageId: string;
  name: string;
  label: string;
} & (
  | { kind: "text"; content: string; downloadName: string; extracted: boolean }
  | { kind: "image"; source: string | null; downloadName: string }
  | { kind: "library"; libraryItemId: string }
  | { kind: "file"; content: string; file: ResponseFile }
  | { kind: "office"; content: string; format: ChatOutputFormat }
  | { kind: "artifact"; content: string; artifactKind: ArtifactKind; downloadName: string }
);

function fileName(value: string) {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 180) || "attachment.txt";
}

function attachmentOutput(
  attachment: Attachment,
  messageId: string,
  index: number,
): ConversationOutput {
  const base = { id: `${messageId}:attachment:${index}`, messageId };
  if (attachment.kind === "image") {
    const source = safeImageUrl(attachment.dataUrl);
    return {
      ...base,
      kind: "image",
      name: `Image ${index + 1}`,
      label: "Image",
      source,
      downloadName: `image-${index + 1}.${source?.match(/^data:image\/(\w+)/)?.[1] ?? "png"}`,
    };
  }
  if (attachment.kind === "library_file")
    return {
      ...base,
      kind: "library",
      name: attachment.name,
      label: "Library file",
      libraryItemId: attachment.libraryItemId,
    };
  // Office and PDF attachments retain extracted text, never the original binary.
  const extracted =
    !/\.(?:txt|md|csv|tsv|json|ya?ml|xml|html?|css|[cm]?jsx?|tsx?|py|rb|go|rs|sh|sql|log)$/i.test(
      attachment.name,
    );
  return {
    ...base,
    kind: "text",
    name: attachment.name,
    label: "File",
    content: attachment.content,
    extracted,
    downloadName: fileName(extracted ? `${attachment.name}.txt` : attachment.name),
  };
}

/** Derive only from this conversation; never invent Library files or completed outputs. */
export function conversationOutputs(conversation: Conversation): ConversationOutput[] {
  const outputs: ConversationOutput[] = [];
  let request = "";
  for (const message of conversation.messages) {
    if (message.role === "user") request = message.content;
    message.attachments?.forEach((attachment, index) =>
      outputs.push(attachmentOutput(attachment, message.id, index)),
    );
    if (message.role !== "assistant" || message.generationStatus || message.pendingImage) continue;
    const named = extractResponseFiles(message.content, request);
    named.forEach((file, index) => {
      if (!file.complete || (!file.content.trim() && file.language !== "pdf")) return;
      outputs.push({
        id: `${message.id}:file:${index}`,
        messageId: message.id,
        kind: "file",
        name: file.name,
        label: file.languageLabel,
        content: file.content,
        file,
      });
    });
    const officeOutputs = [
      ...(message.content || "").matchAll(
        /^ {0,3}(`{3,}|~{3,})kova-(docx|pptx|xlsx)[ \t]*\r?\n([\s\S]*?)^ {0,3}\1[ \t]*\r?$/gm,
      ),
    ].filter((match) => match[3].trim());
    if (officeOutputs.length) {
      officeOutputs.forEach(([, , extension, body], index) => {
        const format = extension as ChatOutputFormat;
        const content = body.trim();
        const title = /^#{1,2}\s+(.+)$/m.exec(content)?.[1]?.slice(0, 120);
        outputs.push({
          id: `${message.id}:office:${index}`,
          messageId: message.id,
          kind: "office",
          name: title || conversation.title || "Untitled output",
          label: format.toUpperCase(),
          content,
          format,
        });
      });
      continue;
    }
    if (named.length) continue;
    const kind = detectArtifactKind(message.content || "");
    if (!kind) continue;
    const blocks = kind === "writing" ? [] : extractCodeBlocks(message.content);
    const content =
      blocks.length > 1
        ? blocks.map((block, index) => `// --- Block ${index + 1} ---\n${block}`).join("\n\n")
        : (blocks[0] ?? message.content);
    const name = `${kind === "writing" ? "Writing" : kind === "website" ? "Website" : "Code"} · ${conversation.title || "Untitled chat"}`;
    outputs.push({
      id: `${message.id}:artifact`,
      messageId: message.id,
      kind: "artifact",
      artifactKind: kind,
      content,
      name,
      label: "Artifact",
      downloadName: fileName(
        `${conversation.title || "output"}.${kind === "writing" ? "md" : "txt"}`,
      ),
    });
  }
  return outputs;
}
