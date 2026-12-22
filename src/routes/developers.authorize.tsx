import { createFileRoute, Link } from "@tanstack/react-router";
import { DeveloperMcpAccessPage } from "@/components/DeveloperMcpAccess";
export const Route = createFileRoute("/developers/authorize")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    request_id: typeof search.request_id === "string" ? search.request_id.slice(0, 36) : "",
  }),
  component: DeveloperAuthorizeRoute,
  head: () => ({
    meta: [
      { title: "Authorize developer MCP | KovaGPT" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
});

function DeveloperAuthorizeRoute() {
  const { request_id } = Route.useSearch();
  return request_id ? (
    <DeveloperMcpAccessPage requestId={request_id} />
  ) : (
    // A link with no request used to show one bare line with no heading and no way back.
    <main
      id="main-content"
      tabIndex={-1}
      data-ui-reference="chatgpt-settings-form"
      className="mx-auto w-full max-w-3xl space-y-6 p-5"
    >
      <Link to="/developers/console" className="text-sm underline">
        Developer console
      </Link>
      <h1 className="text-2xl font-semibold">Connect an MCP client</h1>
      <p role="alert">Invalid authorization request. Restart from your client.</p>
    </main>
  );
}
