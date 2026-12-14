import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownRight } from "@/components/ui/product-icons";
import type { Conversation } from "@/lib/chat-store";
import { homePromptSuggestions } from "@/lib/home-prompt-autocomplete.mjs";
import { useComposerPluginConnections } from "./ComposerPluginList";
import { composerPluginConnection } from "@/lib/composer-plugin-usage.mjs";
import { CONNECTION_FLOWS, canReadConnection } from "@/integrations/connection-flows.mjs";
import { MEMORY_SOURCES_CHANGED_EVENT } from "@/lib/memory-sources.mjs";

export default function HomePromptAutocomplete({
  owner,
  draft,
  conversations,
  onPick,
}: {
  owner: string | null;
  draft: string;
  conversations: Conversation[];
  onPick: (draft: string) => void;
}) {
  const [desktop, setDesktop] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState(0);
  const [dismissedDraft, setDismissedDraft] = useState<string | null>(null);
  const listId = useId();
  type MemoryTitles = { owner: string; titles: { title: string }[] };
  const [memory, setMemory] = useState<MemoryTitles | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const { accounts, snapshot } = useComposerPluginConnections(desktop ? owner : null, desktop);
  useEffect(() => {
    if (!desktop || !owner) return;
    const abort = new AbortController();
    let request = 0;
    const refresh = async () => {
      const ticket = ++request;
      setMemory(null);
      try {
        const { fetchForPrincipal } = await import("@/lib/chat-summary-snapshot.mjs");
        const response = await fetchForPrincipal(owner, "/api/memory", {
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok) return;
        const body = await response.json();
        if (abort.signal.aborted || ticket !== request || !Array.isArray(body.memories)) return;
        const titles = body.memories
          .slice(0, 80)
          .filter((item: { title?: unknown }) => typeof item?.title === "string")
          .map((item: { title: string }) => ({ title: item.title }));
        setMemory({ owner, titles });
      } catch {
        // Optional context must never prevent local suggestions or typing.
      }
    };
    void refresh();
    window.addEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
    return () => {
      abort.abort();
      window.removeEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
    };
  }, [desktop, owner]);
  const connectedIds = useMemo(() => {
    if (!owner || !desktop) return [];
    const ids = ["github", "gmail", "google-calendar", "google-drive"].filter(
      (id) => composerPluginConnection(id, { userId: owner, authLoaded: true, snapshot }).connected,
    );
    if (!accounts.loading && !accounts.error && accounts.data) {
      const { configuredProviders, accounts: rows } = accounts.data;
      for (const [id, flow] of Object.entries(CONNECTION_FLOWS)) {
        if (
          configuredProviders.some((provider) => provider.id === flow.provider) &&
          rows.some((account) => canReadConnection(account, id))
        )
          ids.push(id);
      }
    }
    return ids;
  }, [owner, desktop, accounts.data, accounts.loading, accounts.error, snapshot]);
  const suggestions = homePromptSuggestions(
    draft,
    owner ? conversations : [],
    memory && memory.owner === owner ? memory.titles : [],
    connectedIds,
  );
  const visible = desktop && draft.length > 0 && dismissedDraft !== draft;
  const shown = visible ? suggestions.slice(0, fit) : [];
  useEffect(() => {
    if (dismissedDraft !== null && dismissedDraft !== draft) setDismissedDraft(null);
  }, [dismissedDraft, draft]);
  useEffect(() => {
    const list = listRef.current;
    const home = list?.closest(".kova-empty-chat");
    const composer = list?.parentElement;
    if (!visible || !list || !home || !composer) return;
    const measure = () => {
      const visual = window.visualViewport;
      const viewportBottom = visual ? visual.offsetTop + visual.height : window.innerHeight;
      const bottom = Math.min(home.getBoundingClientRect().bottom, viewportBottom);
      const rowHeight = Number.parseFloat(getComputedStyle(list).getPropertyValue("--row-height"));
      setFit(Math.max(0, Math.floor((bottom - list.getBoundingClientRect().top - 8) / rowHeight)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(home);
    observer.observe(composer);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    home.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
      home.removeEventListener("scroll", measure);
    };
  }, [visible]);
  const hasRows = shown.length > 0;
  const showEmpty = visible && suggestions.length === 0 && fit > 0;
  useEffect(() => {
    const list = listRef.current;
    const input =
      list?.parentElement?.querySelector<HTMLTextAreaElement>(".spec400-composer-input");
    if (!hasRows || !input || !list) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const buttons = Array.from(list.querySelectorAll("button"));
      const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "Escape") {
        setDismissedDraft(draft);
        input.focus({ preventScroll: true });
      } else if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        (currentIndex !== -1 || !draft.includes("\n")) &&
        buttons.length
      ) {
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = currentIndex < 0 ? (step > 0 ? 0 : buttons.length - 1) : currentIndex + step;
        (buttons[next] ?? input).focus({ preventScroll: true });
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    input.setAttribute("aria-controls", listId);
    input.addEventListener("keydown", onKeyDown);
    list.addEventListener("keydown", onKeyDown);
    return () => {
      input.removeAttribute("aria-controls");
      input.removeEventListener("keydown", onKeyDown);
      list.removeEventListener("keydown", onKeyDown);
    };
  }, [draft, hasRows, listId]);
  if (!visible) return null;
  return (
    <ul
      ref={listRef}
      id={listId}
      className="kova-home-autocomplete"
      aria-label="Prompt suggestions"
      aria-hidden={(!hasRows && !showEmpty) || undefined}
      data-has-suggestions={hasRows || undefined}
    >
      {showEmpty && <li className="kova-home-autocomplete-empty">No matching continuation yet.</li>}
      {shown.map((suggestion) => (
        <li key={suggestion}>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const input =
                listRef.current?.parentElement?.querySelector<HTMLTextAreaElement>(
                  ".spec400-composer-input",
                );
              setDismissedDraft(suggestion);
              onPick(suggestion);
              input?.focus({ preventScroll: true });
            }}
          >
            <span className="kova-home-autocomplete-label">
              <span>{suggestion.slice(0, draft.length)}</span>
              {suggestion.slice(draft.length)}
            </span>
            <CornerDownRight aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
