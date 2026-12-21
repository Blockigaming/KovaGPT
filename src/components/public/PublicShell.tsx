import "./public-foundation.css";
import "./public-language-fonts.css";
import "./spec400-public.css";
import "./public-size-normalization.css";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { NovaLogo } from "@/components/NovaLogo";
import { PublicFooter } from "@/components/PublicFooter";
import { Button } from "@/components/ui/button";
import { requestDrawerNavigationFocus } from "@/lib/drawer-navigation-focus";
import { useIOSApp } from "@/hooks/use-ios-app";

const navigation = [
  { label: "About", to: "/about" },
  { label: "Features", to: "/features" },
  { label: "Learn", to: "/use-cases" },
  { label: "Business", to: "/business" },
  { label: "Pricing", to: "/pricing" },
  { label: "Download", to: "/download" },
  { label: "Review", to: "/review" },
] as const;

// Advertising pages retain the approved borderless desktop treatment.
// All public routes share the same edge-aligned navigation geometry.
const marketingHeaderRoutes = new Set<string>([
  ...navigation.map(({ to }) => to),
  "/downloads",
  "/overview",
]);

function isCurrentPath(pathname: string, to: string) {
  return pathname === to || (to !== "/" && pathname.startsWith(`${to}/`));
}

function PublicNavigationLink({
  label,
  to,
  pathname,
  mobile = false,
  onNavigate,
}: {
  label: string;
  to: string;
  pathname: string;
  mobile?: boolean;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const currentPage = pathname === to;
  const currentSection = isCurrentPath(pathname, to);

  return (
    <Link
      to={to as never}
      aria-current={currentPage ? "page" : undefined}
      data-current-section={currentSection ? "true" : undefined}
      onClick={onNavigate}
      className={
        mobile
          ? `flex min-h-11 min-w-0 max-w-full items-center rounded-xl px-3 py-2.5 text-[0.9375rem] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
              currentSection
                ? "bg-muted text-foreground hover:bg-muted"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`
          : `inline-flex min-h-11 min-w-0 max-w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
              currentSection
                ? "bg-muted text-foreground hover:bg-muted"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`
      }
    >
      {label}
    </Link>
  );
}

export function PublicHeader({ fullWidth = false }: { fullWidth?: boolean } = {}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const closeAfterMobileNavigation = (
    event: MouseEvent<HTMLAnchorElement>,
    destination: string,
  ) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (event.currentTarget.target && event.currentTarget.target !== "_self") ||
      event.currentTarget.hasAttribute("download")
    )
      return;
    // Root ownership survives this page's header unmount and waits for the
    // destination render; later navigation or interaction cancels the intent.
    requestDrawerNavigationFocus({
      destination,
      source: event.currentTarget.closest<HTMLElement>("#public-mobile-navigation"),
    });
    setOpen(false);
  };

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      // The toggle stays mounted. Deferring focus can steal the user's next Tab.
      menuButtonRef.current?.focus();
    };
    const handleOutside = (event: PointerEvent | FocusEvent) => {
      const header = headerRef.current;
      if (header && event.target instanceof Node && !header.contains(event.target)) setOpen(false);
    };

    // Match lg:hidden. CSS alone leaves a hidden drawer listening for Escape
    // and reopens it when the viewport narrows again.
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    if (desktop.matches) setOpen(false);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("focusin", handleOutside);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("focusin", handleOutside);
    };
  }, [open]);

  return (
    <header
      ref={headerRef}
      data-ui-reference="grok-public-navigation"
      data-marketing-header={marketingHeaderRoutes.has(pathname) ? "true" : undefined}
      data-public-header-layout="edge"
      data-compact-launch="true"
      className="kova-public-header sticky top-0 z-40 flex max-h-screen min-w-0 flex-col border-b border-border bg-background pt-[env(safe-area-inset-top)] [overflow-wrap:anywhere] supports-[height:100dvh]:max-h-dvh"
    >
      <nav
        className={`mx-auto flex min-h-16 w-full min-w-0 shrink-0 flex-wrap items-center gap-2 sm:gap-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] ${fullWidth ? "max-w-none" : "max-w-7xl"}`}
        aria-label="Public navigation"
      >
        <Link
          to="/"
          className="flex min-h-11 min-w-0 max-w-full shrink-0 items-center gap-2 rounded-lg pr-2 font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <NovaLogo decorative className="h-6 w-6" />
          <span className="min-w-0">KovaGPT</span>
        </Link>

        <div className="kova-public-desktop-links ml-auto hidden min-w-0 flex-1 flex-wrap items-center justify-center gap-1 lg:flex">
          {navigation.map((item) => (
            <PublicNavigationLink key={item.to} {...item} pathname={pathname} />
          ))}
        </div>

        <Button
          asChild
          className="kova-public-launch ml-1 hidden h-auto min-h-9 min-w-0 max-w-full whitespace-normal text-center lg:inline-flex"
        >
          <Link to="/">
            <span className="kova-public-launch-desktop">Open KovaGPT</span>
            <span className="kova-public-launch-phone">Open app</span>
          </Link>
        </Button>

        <Button
          ref={menuButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto lg:hidden"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-controls="public-mobile-navigation"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </Button>
      </nav>

      {open ? (
        <nav
          id="public-mobile-navigation"
          tabIndex={-1}
          className="min-h-0 overflow-y-auto overscroll-contain border-t border-border bg-background pb-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-3 lg:hidden"
          aria-label="Mobile public navigation"
        >
          <div className="mx-auto grid max-w-7xl gap-1">
            {navigation.map((item) => (
              <PublicNavigationLink
                key={item.to}
                {...item}
                pathname={pathname}
                mobile
                onNavigate={(event) => closeAfterMobileNavigation(event, item.to)}
              />
            ))}
            <Button
              asChild
              className="kova-public-launch-menu mt-2 h-auto min-h-9 min-w-0 max-w-full whitespace-normal text-center"
            >
              <Link to="/" onClick={(event) => closeAfterMobileNavigation(event, "/")}>
                Open KovaGPT
              </Link>
            </Button>
          </div>
        </nav>
      ) : null}
    </header>
  );
}

export function PublicShell({
  children,
  fullWidthHeader = false,
  // Advertising pages may explicitly opt in after their design review.
  decorativeMotion = false,
}: {
  children: ReactNode;
  fullWidthHeader?: boolean;
  decorativeMotion?: boolean;
}) {
  const isIOSApp = useIOSApp();
  const shellRef = useRef<HTMLDivElement>(null);
  // Public pages load the language settings on demand so the first page stays small.
  useEffect(() => {
    void import("@/lib/localization").then((module) => module.startLocalization());
  }, []);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    const root = shellRef.current;
    if (
      isIOSApp ||
      !root ||
      !decorativeMotion ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let frame = 0;
    const renderProgress = () => {
      frame = 0;
      const total = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / total));
      root.style.setProperty("--kova-page-progress", String(progress));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(renderProgress);
    };
    const animated = Array.from(
      root.querySelectorAll<HTMLElement>(
        "main > section, main > article, main article > section, main section article, .public-article-body section, .public-directory-links > a, .spec400-review-card, .public-use-case, .public-plan-card, .public-section-heading, .public-workflow-example, .kova-public-interactive",
      ),
    ).slice(0, 100);
    const observer =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            (entries, current) => {
              for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                (entry.target as HTMLElement).setAttribute("data-kova-revealed", "true");
                current.unobserve(entry.target);
              }
            },
            { threshold: 0.07, rootMargin: "0px 0px -20px 0px" },
          )
        : null;
    for (const [index, item] of animated.entries()) {
      item.style.setProperty("--kova-reveal-delay", `${(index % 4) * 45}ms`);
      if (observer) observer.observe(item);
      else item.setAttribute("data-kova-revealed", "true");
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(
        ".public-use-case, .public-plan-card, .public-workflow-example, .kova-public-interactive",
      );
      if (!target || !root.contains(target)) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--kova-pointer-x", event.clientX - rect.left + "px");
      target.style.setProperty("--kova-pointer-y", event.clientY - rect.top + "px");
    };
    renderProgress();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    root.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      if (observer) observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      root.removeEventListener("pointermove", onPointerMove);
      root.style.removeProperty("--kova-page-progress");
    };
  }, [isIOSApp, pathname, decorativeMotion]);
  useEffect(() => {
    const shell = shellRef.current;
    const header = shell?.querySelector("header");
    if (!shell || !header) return;
    // Pinch zoom and the on-screen keyboard can shrink the visible area
    // without resizing the layout viewport. Leave room to reach controls.
    const viewport = window.visualViewport;
    const update = () => {
      const height = header.getBoundingClientRect().height;
      const available = viewport?.height || window.innerHeight;
      const scrolls = height * 3 > available;
      header.toggleAttribute("data-scroll-with-page", scrolls);
      shell.style.setProperty("--kova-public-header-height", scrolls ? "0px" : `${height}px`);
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (observer) observer.observe(header);
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      if (observer) observer.disconnect();
      viewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, [isIOSApp]);
  if (isIOSApp) {
    return (
      <div className="flex min-h-dvh min-w-0 flex-col bg-background text-foreground">
        <header className="sticky top-0 z-40 border-b bg-background p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 px-2 font-medium">
            <NovaLogo decorative className="h-6 w-6" />
            Back to KovaGPT
          </Link>
        </header>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    );
  }
  return (
    <div
      ref={shellRef}
      data-public-shell
      data-public-motion={decorativeMotion ? undefined : "none"}
      data-ui-reference="grok-public-shell"
      data-ui="modern"
      className="flex min-h-[100dvh] min-w-0 flex-col bg-background text-foreground"
    >
      <PublicHeader fullWidth={fullWidthHeader} />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      <PublicFooter />
    </div>
  );
}
