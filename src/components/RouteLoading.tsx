import { useRouterState } from "@tanstack/react-router";
import { HomeChatStartup } from "@/components/HomeChatStartup";
import { ContactSupportLoading } from "@/components/public/ContactSupportLoading";

export function RouteLoading({ pathname: requestedPath }: { pathname?: string }) {
  const routerPath = useRouterState({ select: (state) => state.location.pathname });
  const pathname = requestedPath ?? routerPath;
  if (pathname === "/") {
    return (
      <main id="main-content" aria-busy="true" data-kova-home-route-loading>
        <p role="status" className="sr-only">
          Loading KovaGPT…
        </p>
        <HomeChatStartup />
      </main>
    );
  }
  if (pathname === "/contact-support") return <ContactSupportLoading />;
  const section = pathname.split("/")[1];
  const cards = ["library", "projects", "images", "apps", "connect", "discovery"].includes(section);
  const chat = /^\/(?:projects\/[^/]+\/chat|share)\/[^/]+$/.test(pathname);
  const showCards = cards && !chat;
  const layout = showCards ? "kova-route-placeholder-grid" : "kova-route-placeholder-list";
  const count = showCards ? 6 : 4;
  return (
    <main id="main-content" className="kova-route-loading" aria-busy="true">
      <aside className="kova-loading-sidebar" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <span key={index} className="kova-loading-bar" />
        ))}
      </aside>
      <section className="kova-route-loading-content">
        <p role="status" className="sr-only">
          Loading page…
        </p>
        <div aria-hidden="true" className={layout}>
          {Array.from({ length: count }, (_, index) => (
            <span key={index} className="kova-loading-bar" />
          ))}
        </div>
      </section>
    </main>
  );
}
