import { ChevronDown } from "lucide-react";
import { createOutlineRef } from "./phone-outline-state";

// Capture the server element before hydration can replace the article.
const outlineRef = createOutlineRef(typeof document === "undefined" ? null : document);

export function PhonePageOutline({ sections }: { sections: readonly { title: string }[] }) {
  if (sections.length < 2) return null;

  return (
    <details ref={outlineRef} className="public-phone-outline">
      <summary>
        On this page
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <nav aria-label="Page sections">
        <ul>
          {sections.map(({ title }, index) => (
            <li key={title}>
              <a href={`#section-${index + 1}`}>{title}</a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
