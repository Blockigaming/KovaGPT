import "./contact-support.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  CreditCard,
  FolderOpen,
  Image,
  Mail,
  MessageCircle,
  Plug,
  Search,
  ShieldCheck,
  UserRound,
  Settings,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useUser } from "@/components/auth/ClerkSafe";
import { PublicShell } from "@/components/public/PublicShell";
import { HELP_FAQS, type HelpCategory, type HelpFaq } from "@/lib/help-center-data";

export const Route = createFileRoute("/contact-support")({
  head: () => ({
    meta: [
      { title: "KovaGPT Support" },
      {
        name: "description",
        content: "Search for answers, browse support topics, and contact KovaGPT Support.",
      },
      { property: "og:title", content: "KovaGPT Support" },
      {
        property: "og:description",
        content: "Search for answers, browse support topics, and contact KovaGPT Support.",
      },
      { property: "og:url", content: "https://kovagpt.com/contact-support" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/contact-support" }],
  }),
  component: ContactSupportPage,
});

const topics: {
  title: string;
  description: string;
  categories: HelpCategory[];
  icon: typeof BookOpen;
}[] = [
  {
    title: "Getting started",
    description: "Learn the basics and start your first conversation.",
    categories: ["Getting started"],
    icon: BookOpen,
  },
  {
    title: "Account & sign-in",
    description: "Manage your account, login, and account access.",
    categories: ["Account & sign-in"],
    icon: UserRound,
  },
  {
    title: "Billing & plans",
    description: "Subscriptions, payments, limits, and cancellations.",
    categories: ["Billing & plans"],
    icon: CreditCard,
  },
  {
    title: "Chat & research",
    description: "Conversations, models, reasoning, and web search.",
    categories: ["Chat & modes", "Search & research"],
    icon: MessageCircle,
  },
  {
    title: "Files & images",
    description: "Upload files, analyze content, and create images.",
    categories: ["Files & images"],
    icon: Image,
  },
  {
    title: "Projects & Library",
    description: "Organize, save, and share your work and tasks.",
    categories: ["Projects", "Library & sharing", "Scheduled tasks"],
    icon: FolderOpen,
  },
  {
    title: "Apps & integrations",
    description: "Find help connecting and using supported apps.",
    categories: ["Apps & integrations"],
    icon: Plug,
  },
  {
    title: "Privacy & security",
    description: "Data controls, personalization, and account safety.",
    categories: ["Privacy & security", "Settings & memory"],
    icon: ShieldCheck,
  },
  {
    title: "Troubleshooting",
    description: "Resolve common errors or get additional help.",
    categories: ["Troubleshooting", "Contact & support"],
    icon: Settings,
  },
];

const supportFaqs = HELP_FAQS.filter((faq) => faq.category !== "Local places");
const popularQuestions = [
  "What is KovaGPT?",
  "How do I start a new chat?",
  "How do I contact support?",
];

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\b(cant|cannot)\b/g, "can not")
    .replace(/\b(login|log-in)\b/g, "sign in")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function searchScore(faq: HelpFaq, query: string) {
  const title = normalize(faq.question);
  const haystack = normalize([faq.question, faq.category, faq.answer, ...faq.keywords].join(" "));
  const terms = query.split(" ").filter(Boolean);
  if (!terms.every((term) => haystack.includes(term))) return 0;
  return (
    (title === query ? 500 : title.includes(query) ? 100 : 0) +
    terms.reduce((score, term) => score + (title.includes(term) ? 10 : 1), 0)
  );
}

// Resolving a returning user's session can remount the public route. Only
// hand off the active search during that commit, never across navigations,
// sign-out or an account switch.
const initialSearch = new WeakMap<Document, string>();

function ContactSupportPage() {
  const { isLoaded } = useUser();
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<number | null>(null);
  const [limit, setLimit] = useState(12);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const input = searchRef.current;
    if (!input) return;
    const pending = initialSearch.get(document);
    if (pending !== undefined) {
      initialSearch.delete(document);
      setQuery(pending);
      input.focus({ preventScroll: true });
    }
    if (isLoaded) return;
    return () => {
      if (document.activeElement !== input) return;
      initialSearch.set(document, input.value);
      queueMicrotask(() => initialSearch.delete(document));
    };
  }, [isLoaded]);
  useEffect(() => {
    if (topic === null) return;
    if (window.matchMedia("(min-width: 1024px)").matches) {
      headingRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    } else {
      headingRef.current?.focus();
    }
  }, [topic]);
  const normalizedQuery = normalize(query);
  const selected = topic === null ? null : topics[topic];
  const browsing = Boolean(normalizedQuery || selected);

  const results = useMemo(() => {
    const candidates = selected
      ? supportFaqs.filter((faq) => selected.categories.includes(faq.category))
      : supportFaqs;
    if (!normalizedQuery) return candidates;
    return candidates
      .map((faq) => ({ faq, score: searchScore(faq, normalizedQuery) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ faq }) => faq);
  }, [normalizedQuery, selected]);

  const updateQuery = (value: string) => {
    setQuery(value);
    setTopic(null);
    setLimit(12);
  };
  // WebKit can keep the input focused while a tap scrolls a reset button
  // into view. Restore the field after React replaces the results list.
  const revealSearch = () => {
    requestAnimationFrame(() => {
      const field = searchRef.current;
      if (!field || document.activeElement !== field) return;
      const rect = field.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      if (rect.top < top + 4 || rect.bottom > bottom - 4)
        field.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    });
  };
  const focusSearch = () => {
    if (document.activeElement === searchRef.current) revealSearch();
    else searchRef.current?.focus({ preventScroll: true });
  };
  const reset = () => {
    updateQuery("");
    focusSearch();
  };

  return (
    <PublicShell fullWidthHeader decorativeMotion={false}>
      <main
        id="main-content"
        tabIndex={-1}
        data-ui-reference="chatgpt-support-collections"
        data-support-browsing={browsing ? "true" : undefined}
        data-support-empty={browsing && results.length === 0 ? "true" : undefined}
        className="mx-auto w-full max-w-5xl flex-1 px-5 pb-20 pt-10 sm:px-8 sm:pt-16"
      >
        <header className="mx-auto max-w-3xl text-center">
          <div className="mb-5 flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted-foreground">
            <Link
              to="/contact-support"
              className="inline-flex items-center gap-2 font-medium text-foreground"
            >
              KovaGPT Support
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/status" className="hover:underline">
              System status <ArrowUpRight aria-hidden="true" className="inline size-3" />
            </Link>
          </div>
          <h1 className="kova-support-heading mb-4">How can we help?</h1>
          <p className="text-muted-foreground">Search for answers or explore help with KovaGPT.</p>
          <div className="kova-support-search-field relative mx-auto mt-8 max-w-2xl rounded-full">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              ref={searchRef}
              onFocus={revealSearch}
              type="search"
              aria-label="Search support"
              autoComplete="off"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="Search for answers..."
              className="kova-support-search h-14 w-full appearance-none rounded-full border border-border bg-muted/50 pl-14 pr-14 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden sm:h-16"
            />
            {query && (
              <button
                type="button"
                onClick={reset}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
          {!browsing && (
            <div className="kova-support-popular mx-auto mt-4 flex max-w-3xl flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <span className="text-xs text-muted-foreground">Popular:</span>
              {popularQuestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => {
                    updateQuery(question);
                    focusSearch();
                  }}
                  className="inline-flex items-center rounded-full px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {question}
                </button>
              ))}
            </div>
          )}
        </header>

        <section
          aria-labelledby="support-topics-heading"
          className="kova-support-results mt-12 sm:mt-16"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 id="support-topics-heading" ref={headingRef} tabIndex={-1}>
              {selected ? selected.title : browsing ? "Search results" : "Browse by topic"}
            </h2>
            {browsing ? (
              <button
                type="button"
                onClick={reset}
                className="rounded-full px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                All topics
              </button>
            ) : (
              <Link to="/help" className="inline-flex items-center gap-2 text-sm hover:underline">
                Help Center <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </div>

          {!browsing ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {topics.map(({ title, description, categories, icon: Icon }, index) => {
                const count = supportFaqs.filter((faq) => categories.includes(faq.category)).length;
                return (
                  <button
                    key={title}
                    type="button"
                    onClick={() => {
                      setTopic(index);
                      setLimit(12);
                    }}
                    className="group kova-support-topic flex min-w-0 flex-col rounded-2xl border border-border p-5 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring sm:p-6"
                  >
                    <div className="mb-4 flex w-full items-center justify-between">
                      <Icon aria-hidden="true" strokeWidth={1.7} className="size-6" />
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none"
                      />
                    </div>
                    <span className="text-base font-semibold">{title}</span>
                    <span className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">
                      {description}
                    </span>
                    <span className="mt-4 text-xs text-muted-foreground">
                      {count} {count === 1 ? "answer" : "answers"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div role="status" className="mb-3 text-sm text-muted-foreground">
                {results.length} {results.length === 1 ? "answer" : "answers"}
              </div>
              {results.length ? (
                <div className="kova-support-answers">
                  {results.slice(0, limit).map((faq) => (
                    <details
                      key={faq.id + normalizedQuery}
                      open={normalize(faq.question) === normalizedQuery}
                      className="group kova-support-answer"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0">
                          <span className="block text-xs text-muted-foreground">
                            {faq.category}
                          </span>
                          <span className="mt-1 block text-sm font-medium">{faq.question}</span>
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
                        />
                      </summary>
                      <p className="px-5 pb-5 leading-relaxed text-muted-foreground">
                        {faq.answer}
                      </p>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="kova-support-empty rounded-2xl border border-border px-6 py-7 text-center sm:py-8">
                  <h3>No matching answers</h3>
                  <p className="mt-2 text-muted-foreground">
                    Try a different search or contact support below.
                  </p>
                  <button
                    type="button"
                    onClick={reset}
                    className="mt-4 rounded-full border border-border px-5 text-sm hover:bg-muted"
                  >
                    Browse all topics
                  </button>
                </div>
              )}
              {results.length > limit && (
                <button
                  type="button"
                  onClick={() => setLimit((value) => value + 12)}
                  className="mt-5 inline-flex items-center gap-2 rounded-full border border-border px-5 text-sm hover:bg-muted"
                >
                  Show more answers <ArrowDown aria-hidden="true" className="size-4" />
                </button>
              )}
            </>
          )}
        </section>

        <section
          aria-labelledby="contact-heading"
          className="kova-support-contact mt-12 flex flex-col items-start gap-6 rounded-2xl border border-border p-6 sm:mt-16 sm:flex-row sm:items-center sm:justify-between sm:p-8"
        >
          <div className="max-w-lg">
            <Mail aria-hidden="true" strokeWidth={1.7} className="mb-3 size-6" />
            <h2 id="contact-heading">Still need help?</h2>
            <p className="mt-2 text-muted-foreground">
              Send a message to KovaGPT Support if you cannot find the answer you need.
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto">
            <a
              href="/help#support-form"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-foreground px-6 py-3 text-sm font-medium text-background hover:opacity-90"
            >
              Contact support <ArrowRight aria-hidden="true" className="ml-2 size-4" />
            </a>
            <a
              href="mailto:support@kovagpt.com"
              className="inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Email us
            </a>
          </div>
        </section>
        <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-muted-foreground">
          <Link to="/status" className="hover:underline">
            System status
          </Link>
          <Link to="/privacy" className="hover:underline">
            Privacy Policy
          </Link>
          <Link to="/refund" className="hover:underline">
            Refund policy
          </Link>
          <Link to="/" className="hover:underline">
            Back to KovaGPT
          </Link>
        </div>
      </main>
    </PublicShell>
  );
}
