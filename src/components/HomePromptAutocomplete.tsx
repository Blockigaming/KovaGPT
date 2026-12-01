import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownRight } from "@/components/ui/product-icons";
import type { Conversation } from "@/lib/chat-store";
import { homePromptSuggestions } from "@/lib/home-prompt-autocomplete.mjs";
import { useComposerPluginConnections } from "./ComposerPluginList";
import { composerPluginConnection } from "@/lib/composer-plugin-usage.mjs";
import { CONNECTION_FLOWS, canReadConnection } from "@/integrations/connection-flows.mjs";
import { MEMORY_SOURCES_CHANGED_EVENT } from "@/lib/memory-sources.mjs";
import "./home-prompt-autocomplete.css";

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
  type MemoryTitles = { owner: string; titles: { title: string }[] };
  const [memory, setMemory] = useState<MemoryTitles | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px) and (hover: hover) and (pointer: fine)");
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
          .slice(0, 40)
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
  const visible = desktop && suggestions.length > 0;
  useEffect(() => {
    const list = listRef.current;
    const home = list?.closest(".kova-empty-chat");
    const column = list?.parentElement;
    if (!visible || !list || !home || !column) return;
    const measure = () => {
      const bottom = Math.min(home.getBoundingClientRect().bottom, window.innerHeight);
      const rowHeight = Number.parseFloat(getComputedStyle(list).getPropertyValue("--row-height"));
      setFit(Math.max(0, Math.floor((bottom - list.getBoundingClientRect().top - 8) / rowHeight)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(home);
    observer.observe(column);
    window.addEventListener("resize", measure);
    home.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      home.removeEventListener("scroll", measure);
    };
  }, [visible]);
  if (!visible) return null;
  return (
    <ul ref={listRef} className="kova-home-autocomplete" aria-label="Prompt suggestions">
      {suggestions.slice(0, fit).map((suggestion) => (
        <li key={suggestion}>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onPick(suggestion);
              requestAnimationFrame(() => {
                const composer = document.querySelector<HTMLTextAreaElement>(
                  '.kova-empty-chat textarea[aria-label="Message KovaGPT"]',
                );
                composer?.focus();
              });
            }}
          >
            <span className="kova-home-autocomplete-label">
              <span>{suggestion.slice(0, draft.trimEnd().length)}</span>
              {suggestion.slice(draft.trimEnd().length)}
            </span>
            <CornerDownRight aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
