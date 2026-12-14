import { pipeline } from "node:stream/promises";
import {
  MAX_BOOK_DOWNLOAD_BYTES,
  MAX_FEED_RESPONSE_BYTES,
  validateOutboundUrl,
} from "../../supabase/functions/opds-fetch/security.ts";
import { feedAccept, fetchPinned } from "./transport.mjs";

const maxRequestBytes = 8192;
const classes = {
  feed: { accept: feedAccept, limit: MAX_FEED_RESPONSE_BYTES },
  book: { accept: "application/epub+zip, application/pdf, application/octet-stream, */*", limit: MAX_BOOK_DOWNLOAD_BYTES },
};

async function readRequest(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxRequestBytes) {
      request.resume();
      return null;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

async function* boundedBody(source, limit) {
  // A single extra byte lets a caller detect an oversized chunked response.
  let remaining = limit + 1;
  for await (const chunk of source) {
    yield chunk.subarray(0, remaining);
    remaining -= chunk.length;
    if (remaining <= 0) return;
  }
}

function errorResponse(response, status, error) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    "X-Catalog-Relay": "1",
  });
  response.end(JSON.stringify({ error }));
}

export async function relayCatalogRequest(request, response, signal, fetchUpstream = fetchPinned) {
  const input = await readRequest(request);
  const policy = input?.kind === "feed" ? classes.feed : input?.kind === "book" ? classes.book : null;
  const destination = typeof input?.url === "string" ? validateOutboundUrl(input.url) : null;
  if (!policy || !destination?.ok) return errorResponse(response, 400, "invalid_catalog_request");

  const upstream = await fetchUpstream(destination.url, policy.accept, { signal });
  try {
    const { statusCode, headers } = upstream;
    const relayHeaders = {
      "Cache-Control": "no-store",
      "X-Catalog-Upstream-Status": String(statusCode),
    };
    if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode > 599) {
      return errorResponse(response, 502, "invalid_upstream_status");
    }
    console.info("[catalog-egress] publisher response", { kind: input.kind, status: statusCode });
    if (statusCode >= 300 || statusCode === 204 || statusCode === 205) {
      if (statusCode < 400 && headers.location) relayHeaders["X-Catalog-Upstream-Location"] = headers.location;
      response.writeHead(200, relayHeaders);
      return response.end();
    }

    const encoding = headers["content-encoding"]?.trim().toLowerCase();
    if (encoding && encoding !== "identity") return errorResponse(response, 502, "unsupported_upstream_encoding");
    const length = headers["content-length"];
    if (length !== undefined) {
      if (!/^\d+$/.test(length)) return errorResponse(response, 502, "invalid_upstream_length");
      if (Number(length) > policy.limit) return errorResponse(response, 413, "upstream_too_large");
      relayHeaders["X-Catalog-Upstream-Length"] = length;
    }
    if (headers["content-type"]) relayHeaders["X-Catalog-Upstream-Type"] = headers["content-type"];

    response.writeHead(200, relayHeaders);
    await pipeline(boundedBody(upstream, policy.limit), response, { signal });
  } finally {
    upstream.destroy();
  }
}
