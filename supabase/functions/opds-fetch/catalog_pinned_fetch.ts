import { Agent, get, type RequestOptions } from "node:https";
import { Readable } from "node:stream";
import { resolvePublicOutboundUrl, type DnsResolver } from "./security.ts";

const agent = new Agent({ keepAlive: false, maxCachedSessions: 0 });
const publisherUserAgent = "Lumiere/1.0 (+https://github.com/HimanshuHD/lumiere-app)";

export async function pinnedCatalogRequestOptions(
  destination: URL,
  init: RequestInit,
  resolver?: DnsResolver,
): Promise<RequestOptions> {
  init.signal?.throwIfAborted();
  const pending = resolvePublicOutboundUrl(destination, resolver);
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    if (!init.signal) return;
    onAbort = () => reject(init.signal?.reason);
    init.signal.addEventListener("abort", onAbort, { once: true });
  });
  const resolved = await Promise.race([pending, aborted]).finally(() => {
    if (onAbort) init.signal?.removeEventListener("abort", onAbort);
  });
  init.signal?.throwIfAborted();
  if (!resolved.ok) throw new Error(resolved.error);

  const { url, addresses } = resolved;
  const ip = addresses.find((address) => !address.includes(":")) ?? addresses[0];
  return {
    // Pass the verified numeric address to the socket, preserving the publisher's TLS name.
    agent,
    hostname: ip,
    port: 443,
    servername: url.hostname,
    rejectUnauthorized: true,
    path: url.pathname + url.search,
    signal: init.signal ?? undefined,
    headers: {
      Host: url.host,
      Accept: new Headers(init.headers).get("Accept") ?? "*/*",
      "Accept-Encoding": "identity",
      "User-Agent": publisherUserAgent,
    },
  };
}

export async function fetchPinnedCatalog(destination: URL, init: RequestInit): Promise<Response> {
  const options = await pinnedCatalogRequestOptions(destination, init);
  return await new Promise((resolve, reject) => {
    const request = get(options, (upstream) => {
      try {
        const status = upstream.statusCode ?? 502;
        const headers = new Headers();
        const location = upstream.headers.location;
        if (location) headers.set("Location", location);

        if (status >= 300 || status === 204 || status === 205) {
          resolve(new Response(null, { status, headers }));
          upstream.destroy();
          return;
        }
        const encoding = upstream.headers["content-encoding"]?.trim().toLowerCase();
        if (encoding && encoding !== "identity") throw new Error("Unsupported publisher encoding.");
        for (const name of ["content-type", "content-length"]) {
          const value = upstream.headers[name];
          if (typeof value === "string") headers.set(name, value);
        }
        const body = Readable.toWeb(upstream, {
          strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
        }) as ReadableStream<Uint8Array>;
        resolve(new Response(body, { status, headers }));
      } catch (error) {
        upstream.destroy();
        reject(error);
      }
    });
    request.once("error", reject);
  });
}
