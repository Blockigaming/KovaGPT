import "./contact-support.css";
import "./help-center.css";
import { GuidedHelp } from "@/components/GuidedHelp";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, Search, X } from "lucide-react";
import { PublicShell } from "@/components/public/PublicShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUser } from "@/components/auth/ClerkSafe";
import { HelpExperienceRating } from "@/components/HelpExperienceRating";
import {
  noticeIsDismissed,
  rememberNoticeDismissal,
} from "@/lib/notification-dismissal-policy.mjs";
import { safeBrowserStorage } from "@/lib/principal-browser-storage.mjs";
import { HelpSupportForm as SupportForm } from "@/components/HelpSupportForm";
import { HELP_CATEGORIES, HELP_FAQS, type HelpFaq } from "@/lib/help-center-data";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Help Center | KovaGPT" },
      {
        name: "description",
        content:
          "Search KovaGPT help for answers about chat, plans, projects, apps, privacy, billing, and troubleshooting.",
      },
      { property: "og:title", content: "Help Center | KovaGPT" },
      { property: "og:description", content: "Search answers or contact KovaGPT Support." },
      { name: "robots", content: "index,follow" },
    ],
    links: [
      { rel: "canonical", href: "https://kovagpt.com/help" },
      {
        rel: "preload",
        href: "/fonts/dm-sans-variable.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
  }),
  component: HelpPage,
});

const VISIBLE_CATEGORIES = HELP_CATEGORIES.filter((category) => category !== "Local places");
const VISIBLE_FAQS = HELP_FAQS.filter((faq) => faq.category !== "Local places");
const PAGE_SIZE = 24;

function normalizeHelpSearch(value: string) {
  return value
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\b(cannot|cant)\b/g, "can not")
    .replace(/\b(login|log-in)\b/g, "sign in")
    .replace(/\bgoogle mail\b/g, "gmail")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function scoreHelpFaq(faq: HelpFaq, rawQuery: string): number {
  const query = normalizeHelpSearch(rawQuery);
  if (!query) return 0;
  const title = normalizeHelpSearch(faq.question);
  const category = normalizeHelpSearch(faq.category);
  const keywords = normalizeHelpSearch(faq.keywords.join(" "));
  const answer = normalizeHelpSearch(faq.answer);
  const terms = query.split(" ").filter(Boolean);
  let score = title === query ? 500 : title.includes(query) ? 180 : 0;
  if (category === query) score += 120;
  if (keywords.includes(query)) score += 100;
  if (answer.includes(query)) score += 45;
  for (const term of terms) {
    if (title.includes(term)) score += 24;
    if (keywords.includes(term)) score += 16;
    if (category.includes(term)) score += 12;
    if (answer.includes(term)) score += 5;
  }
  return terms.every((term) => `${title} ${category} ${keywords} ${answer}`.includes(term))
    ? score
    : 0;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const terms = Array.from(
    new Set(
      normalizeHelpSearch(query)
        .split(" ")
        .filter((term) => term.length > 1),
    ),
  );
  if (!terms.length) return <>{text}</>;
  const expression = new RegExp(
    `(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return (
    <>
      {text.split(expression).map((part, index) =>
        terms.includes(normalizeHelpSearch(part)) ? (
          <mark key={index} className="kova-help-match rounded-sm bg-primary/10 text-inherit">
            {part}
          </mark>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function CategoryFilters({
  active,
  onChange,
}: {
  active: string | null;
  onChange: (category: string | null) => void;
}) {
  return (
    <aside className="min-w-0 lg:w-full" aria-label="Help topics">
      <label className="block lg:hidden">
        <span className="kova-help-topic-label mb-2 block text-sm font-medium">
          Browse by topic
        </span>
        <span className="kova-help-mobile-category relative block">
          <select
            aria-label="Help category"
            className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-sm"
            value={active ?? ""}
            onChange={(event) => onChange(event.target.value || null)}
          >
            <option value="">All topics ({VISIBLE_FAQS.length.toLocaleString("en-US")})</option>
            {VISIBLE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category} ({VISIBLE_FAQS.filter((faq) => faq.category === category).length})
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" className="kova-help-select-chevron" />
        </span>
      </label>
      <nav aria-label="Help categories" className="hidden lg:block">
        <h2 className="mb-4 px-3 text-sm font-semibold">Browse by topic</h2>
        <div className="flex flex-col gap-1">
          {[null, ...VISIBLE_CATEGORIES].map((category) => {
            const selected = active === category;
            const count = category
              ? VISIBLE_FAQS.filter((faq) => faq.category === category).length
              : VISIBLE_FAQS.length;
            return (
              <button
                key={category ?? "all"}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(category)}
                className={`kova-help-category flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${selected ? "bg-muted font-medium text-foreground" : "text-muted-foreground"}`}
              >
                <span className="min-w-0">{category ?? "All topics"}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </aside>
  );
}

function FaqRow({
  faq,
  open,
  query,
  ratingOwner,
  onToggle,
}: {
  faq: HelpFaq;
  open: boolean;
  query: string;
  ratingOwner?: string | null;
  onToggle: () => void;
}) {
  const panelId = `answer-${faq.id}`;
  return (
    <article
      id={`faq-${faq.id}`}
      data-ui-reference="claude-help-article-row"
      className="overflow-hidden border-b border-border transition-colors last:border-b-0"
    >
      <h3>
        <button
          data-kova-button-shape="preserve"
          type="button"
          id={`question-${faq.id}`}
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="kova-help-faq-toggle flex min-h-20 w-full items-center gap-4 px-5 py-4 text-left outline-none transition-colors hover:bg-accent/35 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6"
        >
          <span className="kova-help-faq-label min-w-0">
            <span className="kova-help-faq-category block text-xs font-normal text-muted-foreground">
              <Highlight text={faq.category} query={query} />
            </span>
            <span className="kova-help-faq-question block text-[15px] font-medium leading-6 text-foreground sm:text-base">
              <Highlight text={faq.question} query={query} />
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="kova-help-faq-chevron" />
        </button>
      </h3>
      <div
        id={panelId}
        role="region"
        aria-labelledby={`question-${faq.id}`}
        hidden={!open}
        className="kova-help-faq-answer text-muted-foreground"
      >
        <p>
          <Highlight text={faq.answer} query={query} />
        </p>
        {open && ratingOwner && (
          <HelpExperienceRating
            key={ratingOwner}
            ownerId={ratingOwner}
            questionId={`question-${faq.id}`}
          />
        )}
      </div>
    </article>
  );
}

function HelpSearchFeedback({ ownerId, onLater }: { ownerId: string; onLater: () => void }) {
  const [visible, setVisible] = useState(false);
  const id = "feedback_requested";
  const group = "feedback";
  const campaignId = "help-search-v1";
  useEffect(() => {
    const storage = safeBrowserStorage("localStorage");
    setVisible(
      Boolean(
        storage && !noticeIsDismissed(storage, { accountId: ownerId, id, group, campaignId }),
      ),
    );
  }, [ownerId]);
  if (!visible) return null;
  const dismiss = () => {
    rememberNoticeDismissal(safeBrowserStorage("localStorage"), {
      accountId: ownerId,
      id,
      group,
      campaignId,
    });
    setVisible(false);
  };
  return (
    <aside
      aria-labelledby="help-search-feedback-title"
      data-kova-notice-id="feedback_requested"
      className="mt-5 rounded-2xl border border-border bg-card p-4 text-left sm:mx-auto sm:max-w-[23rem]"
    >
      <h3 id="help-search-feedback-title" className="text-sm font-semibold">
        Share your feedback
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">Tell us what you were looking for.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            dismiss();
            const message = document.getElementById("support-message");
            if (message) message.focus();
            else document.getElementById("support-form")?.scrollIntoView();
          }}
        >
          Write feedback
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            dismiss();
            onLater();
          }}
        >
          Later
        </Button>
      </div>
    </aside>
  );
}

function HelpPage() {
  const { user, isLoaded, isSignedIn } = useUser();
  const feedbackOwner = isLoaded && isSignedIn ? user?.id : null;
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const lastOpenedId = Array.from(openIds).at(-1);
  useEffect(() => {
    const openAnchor = () => {
      const faq = VISIBLE_FAQS.find((item) => `#faq-${item.id}` === window.location.hash);
      if (!faq) return;
      setQuery("");
      setActiveCategory(faq.category);
      const categoryFaqs = VISIBLE_FAQS.filter((item) => item.category === faq.category);
      const position = categoryFaqs.findIndex((item) => item.id === faq.id);
      setVisibleCount(Math.ceil((position + 1) / PAGE_SIZE) * PAGE_SIZE);
      setOpenIds((current) => new Set([...current, faq.id]));
      setPendingAnchor(`faq-${faq.id}`);
    };
    openAnchor();
    window.addEventListener("hashchange", openAnchor);
    return () => window.removeEventListener("hashchange", openAnchor);
  }, []);
  useEffect(() => {
    if (!pendingAnchor) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(pendingAnchor)?.scrollIntoView({ block: "start" });
      setPendingAnchor(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingAnchor]);
  const changeCategory = (category: string | null) => {
    setActiveCategory(category);
    setVisibleCount(PAGE_SIZE);
  };
  const changeQuery = (value: string) => {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
  };
  const results = useMemo(() => {
    const filtered = activeCategory
      ? VISIBLE_FAQS.filter((faq) => faq.category === activeCategory)
      : VISIBLE_FAQS;
    if (!query.trim()) return filtered;
    return filtered
      .map((faq) => ({ faq, score: scoreHelpFaq(faq, query) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ faq }) => faq);
  }, [activeCategory, query]);
  const toggle = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <PublicShell fullWidthHeader decorativeMotion={false}>
      <main
        data-ui-reference="claude-help-center"
        id="main-content"
        tabIndex={-1}
        className="kova-help-center mx-auto w-full max-w-6xl flex-1 px-5 pb-20 pt-6 sm:px-8 sm:pt-10"
      >
        <nav aria-label="Breadcrumb" className="flex items-center justify-between gap-4 text-sm">
          <Link
            to="/contact-support"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-muted-foreground"
          >
            <ArrowLeft aria-hidden="true" className="size-4" /> Support
          </Link>
          <a
            href="#support-form"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2"
          >
            Contact support <ArrowRight aria-hidden="true" className="size-4" />
          </a>
        </nav>
        <header className="mx-auto mb-10 mt-8 max-w-3xl text-center sm:mb-14 sm:mt-12">
          <h1 className="kova-support-heading mb-4">Help Center</h1>
          <p className="text-muted-foreground">
            Find answers, explore help topics, and get more out of KovaGPT.
          </p>
          <div className="relative mx-auto mt-8 max-w-2xl">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchRef}
              type="search"
              autoComplete="off"
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              placeholder="Search help..."
              aria-label="Search help"
              className="kova-help-search h-14 rounded-full border-border bg-muted/50 pl-14 pr-14 text-base [&::-webkit-search-cancel-button]:hidden sm:h-16"
            />
            {query && (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                onClick={() => {
                  changeQuery("");
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 size-11 -translate-y-1/2 rounded-full text-muted-foreground"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            )}
          </div>
          <div className="kova-help-popular mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>Popular:</span>
            {["cancel subscription", "sign in", "upload files"].map((term) => (
              <button
                key={term}
                type="button"
                className="rounded-full px-3 text-xs"
                onClick={() => {
                  changeCategory(null);
                  changeQuery(term);
                  searchRef.current?.focus();
                }}
              >
                {term}
              </button>
            ))}
          </div>
        </header>
        <div className="kova-help-grid grid min-w-0 gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
          <CategoryFilters active={activeCategory} onChange={changeCategory} />
          <div className="min-w-0">
            <section aria-labelledby="answers-heading" aria-live="polite">
              <div className="kova-help-answers-header mb-4 flex items-center justify-between gap-4">
                <h2 id="answers-heading" className="min-w-0 text-xl font-semibold">
                  {query.trim() ? "Search results" : (activeCategory ?? "All answers")}
                </h2>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {results.length.toLocaleString("en-US")}{" "}
                  {results.length === 1 ? "answer" : "answers"}
                </span>
              </div>
              {results.length ? (
                <div className="kova-help-answer-list overflow-hidden rounded-2xl border border-border">
                  {results.slice(0, visibleCount).map((faq) => (
                    <FaqRow
                      key={faq.id}
                      faq={faq}
                      query={query}
                      open={openIds.has(faq.id)}
                      ratingOwner={faq.id === lastOpenedId ? feedbackOwner : null}
                      onToggle={() => toggle(faq.id)}
                    />
                  ))}
                </div>
              ) : (
                <div className="kova-help-empty rounded-2xl border border-border px-5 py-12 text-center">
                  <Search aria-hidden="true" className="mx-auto size-6 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-semibold [overflow-wrap:anywhere]">
                    No matching answers
                  </h3>
                  <p className="mt-2 text-muted-foreground">
                    Try a different search or contact support below.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-5"
                    onClick={() => {
                      changeQuery("");
                      changeCategory(null);
                      searchRef.current?.focus();
                    }}
                  >
                    Clear search
                  </Button>
                  {feedbackOwner && query.trim() && (
                    <HelpSearchFeedback
                      key={feedbackOwner}
                      ownerId={feedbackOwner}
                      onLater={() => searchRef.current?.focus()}
                    />
                  )}
                </div>
              )}
              {results.length > visibleCount && (
                <Button
                  type="button"
                  variant="outline"
                  data-kova-button-shape="preserve"
                  className="kova-help-more mt-6 rounded-full"
                  onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                >
                  Show more answers
                </Button>
              )}
            </section>
          </div>
        </div>
        <div className="kova-help-guide-wrap mx-auto mt-8 w-full max-w-3xl">
          <GuidedHelp faqs={VISIBLE_FAQS} />
        </div>
        <SupportForm />
      </main>
    </PublicShell>
  );
}
