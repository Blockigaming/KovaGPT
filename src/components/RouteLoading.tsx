export function RouteLoading({ pathname = "/" }: { pathname?: string }) {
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
