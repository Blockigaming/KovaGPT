import { createServer, request } from "node:http";
import { driveStatus } from "./connection-accounts.mjs";
import { loopbackPreviewHeaders } from "./loopback-preview-headers.mjs";

// SafariDriver cannot intercept the document like Playwright. Apply the same
// loopback-only headers while forwarding to the isolated Node preview.
const origin = "http://127.0.0.1:4189";
createServer(async (req, res) => {
  // Establish the preview origin for theme storage without starting an app
  // navigation that could be interrupted during hydration.
  if (req.url === "/__safari_setup") {
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
    res.end("<!doctype html><title>Safari preview setup</title>");
    return;
  }
  // SafariDriver has no Playwright routing. Serve the isolated React route,
  // with the same mocked account APIs as the browser runtime tests, on loopback.
  if (
    req.url === "/__safari_connections?plugin=google-drive" ||
    req.url === "/__safari_connections.js"
  ) {
    const { script, fixtureStyles } = await import("./connection-fixture.mjs");
    if (req.url.endsWith(".js")) {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
      res.end(script);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(`<!doctype html><title>Connection preview</title>
      <style>${fixtureStyles}
        :root.dark { --background:#101010; --foreground:#eee; --muted:#292929; --muted-foreground:#bbb; --border:#555; }
      </style>
      <div id="root"></div><script>
        document.documentElement.classList.toggle("dark", localStorage.getItem("kova-theme-mode") === "dark");
        Object.assign(window, {
          testOwner:"test-owner", testTier:"plus", operations:[], toasts:[],
          googleStatus:${JSON.stringify(driveStatus)},
          otherStatus:{configuredProviders:[],accounts:[]},
          githubData:{configured:true,accounts:[],installations:[],repositories:[],health:"healthy"}
        });
      </script><script src="/__safari_connections.js"></script>`);
    return;
  }
  const upstream = request(
    origin,
    { path: req.url, method: req.method, headers: { ...req.headers, host: "127.0.0.1:4189" } },
    (response) => {
      res.writeHead(response.statusCode, loopbackPreviewHeaders(origin, response.headers));
      response.pipe(res);
    },
  );
  upstream.on("error", () => res.writeHead(502).end());
  req.pipe(upstream);
}).listen(4197, "127.0.0.1");
