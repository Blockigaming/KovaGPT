import { extractCharts } from "./chat-chart-utils.ts";
import { splitInteractiveContent } from "../lib/interactive-ui.mjs";
import type { GenerativeContentPart } from "../lib/generative-ui.mjs";

// Only inspect completed assistant replies. Keep prose in its authored position,
// and never modify stored content, activity offsets or interactive storage keys.
export function widgetIntro(parts: GenerativeContentPart[]): string | null {
  let intro: string | null = null;
  for (const part of parts) {
    if (part.kind === "widget") {
      intro ??= `Explore “${part.widget.title}” below.`;
      continue;
    }
    if (!part.text.trim()) continue;
    if (!/kova-(chart|interactive)/i.test(part.text)) return null;
    for (const chart of extractCharts(part.text)) {
      if (chart.kind === "chart") {
        const count = chart.spec.data.length;
        intro ??= `This chart uses ${count} ${count === 1 ? "row" : "rows"} of data.`;
        continue;
      }
      if (chart.kind !== "text") return null;
      for (const piece of splitInteractiveContent(chart.value)) {
        if (piece.kind === "text") {
          if (piece.text.trim()) return null;
          continue;
        }
        const block = piece.block;
        if (block.type === "quiz") {
          const n = block.cards.length;
          intro ??=
            n === 1
              ? "Try this question, then check your answer for an explanation."
              : `Try these ${n} questions and check each answer as you go.`;
        } else if (block.type === "flashcards") {
          intro ??= "Try recalling each answer before you reveal it.";
        } else if (block.type === "form") {
          intro ??= block.fields.length
            ? "Complete the fields below to continue."
            : "Choose a response to continue.";
        } else {
          intro ??= `Explore “${block.title}” below.`;
        }
      }
    }
  }
  return intro;
}
