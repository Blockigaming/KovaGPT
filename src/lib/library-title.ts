/** Plain-text Library title for a saved chat reply, without Markdown markers. */
export function libraryTitleFromResponse(content: string): string {
  const text = content.trim();
  if ((text.match(/```/g)?.length ?? 0) >= 2) return "Saved code response";
  if (text.length > 1200) return "Saved writing draft";
  const plain = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/\*\*(?=\S)(.+?)\*\*/g, "$1")
    .replace(/(?<!\w)__(?=\S)(.+?)__(?!\w)/g, "$1")
    .replace(/~~(?=\S)(.+?)~~/g, "$1")
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "$1")
    .replace(/(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1");
  const firstSentence = plain.split(/(?<=[.!?])\s+/)[0] ?? plain;
  const words = firstSentence.replace(/\s+/g, " ").trim().split(" ").slice(0, 10).join(" ");
  return words ? words.slice(0, 120) : "Saved chat response";
}

/** Older saved replies kept Markdown emphasis around the whole title; show it without the marks. */
export function displayLibraryTitle(title: string): string {
  const match = title.trim().match(/^(\*\*|__|\*|_|`)(?=\S)([\s\S]*?\S)\1$/);
  return match ? match[2] : title;
}
