import { createServer, request } from "node:http";
import { loopbackPreviewHeaders } from "./loopback-preview-headers.mjs";

// SafariDriver cannot intercept the document like Playwright. Apply the same
// loopback-only headers while forwarding to the isolated Node preview.
const origin = "http://127.0.0.1:4189";
createServer((req, res) => {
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
