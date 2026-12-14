import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { probeFeed } from "./transport.mjs";
import { relayCatalogRequest } from "./relay.mjs";

const probeSource = "https://standardebooks.org/feeds/atom/new-releases";
const maxConcurrentProbes = 2;
const maxConcurrentFetches = 12;

function digest(value) {
  return createHash("sha256").update(value).digest();
}

function send(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Catalog-Relay": "1",
  });
  response.end(JSON.stringify(body));
}

export function createProbeServer(token, runProbe = probeFeed, fetchUpstream) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(token ?? "")) {
    throw new Error("CATALOG_EGRESS_TOKEN must be a random base64url token of 43 to 128 characters");
  }

  const expected = digest(`Bearer ${token}`);
  let activeProbes = 0;
  let activeFetches = 0;
  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (request, response) => {
    if (request.url === "/healthz" && request.method === "GET") {
      return send(response, 200, { status: "ok" });
    }
    const isProbe = request.url === "/v1/probe";
    if (!isProbe && request.url !== "/v1/fetch") return send(response, 404, { error: "not_found" });
    if (request.method !== (isProbe ? "GET" : "POST")) {
      return send(response, 405, { error: "method_not_allowed" });
    }
    if (!timingSafeEqual(expected, digest(request.headers.authorization ?? ""))) {
      return send(response, 401, { error: "unauthorized" });
    }
    if (isProbe ? activeProbes >= maxConcurrentProbes : activeFetches >= maxConcurrentFetches) {
      return send(response, 503, { error: "egress_busy" });
    }

    if (isProbe) activeProbes += 1;
    else activeFetches += 1;
    const disconnected = new AbortController();
    response.once("close", () => disconnected.abort());
    const deadline = AbortSignal.timeout(isProbe ? 15_000 : 30_000);
    const signal = AbortSignal.any([disconnected.signal, deadline]);
    try {
      if (isProbe) {
        const result = await runProbe(probeSource, { signal });
        return send(response, 200, { source: "standard-ebooks", ...result });
      }
      await relayCatalogRequest(request, response, signal, fetchUpstream);
    } catch {
      if (response.destroyed) return;
      if (response.headersSent) return response.destroy();
      return send(response, deadline.aborted ? 504 : 502, {
        error: isProbe ? "catalog_probe_failed" : "catalog_fetch_failed",
      });
    } finally {
      if (isProbe) activeProbes -= 1;
      else activeFetches -= 1;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createProbeServer(process.env.CATALOG_EGRESS_TOKEN);
  server.listen(Number(process.env.PORT ?? 10000), "0.0.0.0");
}
