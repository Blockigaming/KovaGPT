// Saved memory titles are cut at 120 characters, sometimes mid-word. Show the cut on a word with an ellipsis.
const MEMORY_TITLE_LIMIT = 120;

export function memoryHeading(title: string) {
  const text = title.trim();
  if (text.length < MEMORY_TITLE_LIMIT) return text;
  const cut = text.slice(0, MEMORY_TITLE_LIMIT);
  const space = cut.lastIndexOf(" ");
  return `${(space > MEMORY_TITLE_LIMIT / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}
