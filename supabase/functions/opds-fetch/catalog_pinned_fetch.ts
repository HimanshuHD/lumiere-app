import { Readable } from "node:stream";
import { connect } from "node:tls";
import { resolvePublicOutboundUrl, type DnsResolver } from "./security.ts";

const publisherUserAgent = "Lumiere/1.0 (+https://github.com/HimanshuHD/lumiere-app)";

export async function pinnedCatalogRequestOptions(
  destination: URL,
  init: RequestInit,
  resolver?: DnsResolver,
) {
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
    hostname: ip,
    port: 443,
    servername: url.hostname,
    rejectUnauthorized: true,
    path: url.pathname + url.search,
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
  const { Client } = await import("npm:undici@7.30.1");
  init.signal?.throwIfAborted();

  const client = new Client(destination.origin, {
    pipelining: 0,
    connect: (_target, callback) => {
      // Hosted Supabase's node:https adapter validates against the URL host.
      // Dial explicitly so the address and the TLS hostname remain independent.
      const socket = connect({
        host: options.hostname,
        port: options.port,
        servername: options.servername,
        rejectUnauthorized: options.rejectUnauthorized,
        ALPNProtocols: ["http/1.1"],
        signal: init.signal ?? undefined,
      });
      const onError = (error: Error) => callback(error, null);
      socket.once("error", onError);
      socket.once("secureConnect", () => {
        socket.removeListener("error", onError);
        callback(null, socket);
      });
    },
  });

  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    void client.destroy().catch(() => undefined);
  };
  try {
    const upstream = await client.request({
      path: options.path,
      method: "GET",
      headers: options.headers,
      signal: init.signal ?? undefined,
    });
    return catalogPublisherResponse(upstream, close);
  } catch (error) {
    close();
    throw error;
  }
}

interface PublisherResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Readable;
}

export function catalogPublisherResponse(upstream: PublisherResponse, close: () => void): Response {
  // Undici can emit an abort error when we intentionally discard a body.
  // The Web stream still receives read errors from its own listener.
  upstream.body.on("error", close);
  upstream.body.once("close", close);
  const status = upstream.statusCode;
  const headers = new Headers();
  const location = upstream.headers.location;
  if (typeof location === "string") headers.set("Location", location);

  if (status >= 300 || status === 204 || status === 205) {
    upstream.body.destroy();
    return new Response(null, { status, headers });
  }

  const encoding = upstream.headers["content-encoding"];
  if (encoding && (typeof encoding !== "string" || encoding.trim().toLowerCase() !== "identity")) {
    throw new Error("Unsupported publisher encoding.");
  }
  for (const name of ["content-type", "content-length"]) {
    const value = upstream.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }
  const body = Readable.toWeb(upstream.body, {
    strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
  }) as ReadableStream<Uint8Array>;
  return new Response(body, { status, headers });
}
