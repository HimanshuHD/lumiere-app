import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { probeFeed } from "./transport.mjs";

const probeSource = "https://standardebooks.org/feeds/atom/new-releases";
const maxConcurrentProbes = 2;

function digest(value) {
  return createHash("sha256").update(value).digest();
}

function send(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

export function createProbeServer(token, runProbe = probeFeed) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(token ?? "")) {
    throw new Error("CATALOG_EGRESS_TOKEN must be a random base64url token of 43 to 128 characters");
  }

  const expected = digest(`Bearer ${token}`);
  let active = 0;
  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (request, response) => {
    if (request.method !== "GET") return send(response, 405, { error: "method_not_allowed" });
    if (request.url === "/healthz") return send(response, 200, { status: "ok" });
    if (request.url !== "/v1/probe") return send(response, 404, { error: "not_found" });
    if (!timingSafeEqual(expected, digest(request.headers.authorization ?? ""))) {
      return send(response, 401, { error: "unauthorized" });
    }
    if (active >= maxConcurrentProbes) return send(response, 503, { error: "probe_busy" });

    active += 1;
    const disconnected = new AbortController();
    response.once("close", () => disconnected.abort());
    const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(15_000)]);
    try {
      const result = await runProbe(probeSource, { signal });
      send(response, 200, { source: "standard-ebooks", ...result });
    } catch {
      if (!response.destroyed) send(response, 502, { error: "catalog_probe_failed" });
    } finally {
      active -= 1;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createProbeServer(process.env.CATALOG_EGRESS_TOKEN);
  server.listen(Number(process.env.PORT ?? 10000), "0.0.0.0");
}
