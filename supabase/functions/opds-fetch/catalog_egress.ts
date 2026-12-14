import {
  OutboundResponseError,
  validateOutboundUrl,
  type ValidatedFetchOptions,
} from "./security.ts";

import { fetchPinnedCatalog } from "./catalog_pinned_fetch.ts";

export const RENDER_HEADER_TIMEOUT_MS = 2_500;

type CatalogResponseKind = "feed" | "book";

export function catalogEgressOptions(
  baseUrl: string | undefined,
  token: string | undefined,
  kind: CatalogResponseKind,
  fetcher: typeof fetch = fetch,
  fallback = fetchPinnedCatalog,
): Pick<ValidatedFetchOptions, "pinnedFetcher"> {
  if (baseUrl === undefined) return {};

  const fetchWithFallback = (destination: URL, init: RequestInit) => {
    init.signal?.throwIfAborted();
    console.info("[opds-fetch] Render unavailable; using pinned catalog fallback", { kind });
    return fallback(destination, init);
  };

  return {
    pinnedFetcher: async (destination, init) => {
      const address = validateOutboundUrl(baseUrl);
      if (
        !address.ok || address.url.pathname !== "/" || address.url.search || address.url.hash ||
        !token || !/^[A-Za-z0-9_-]{43,128}$/.test(token)
      ) {
        throw new Error("Catalog egress is misconfigured.");
      }
      const deadline = new AbortController();
      const timeout = setTimeout(() => deadline.abort(), RENDER_HEADER_TIMEOUT_MS);
      const signal = init.signal ? AbortSignal.any([init.signal, deadline.signal]) : deadline.signal;
      let relay: Response;
      try {
        relay = await fetcher(new URL("/v1/fetch", address.url), {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ url: destination.href, kind }),
          redirect: "error",
          signal,
        });
      } catch {
        return fetchWithFallback(destination, init);
      } finally {
        clearTimeout(timeout);
      }
      if (relay.status !== 200) {
        await relay.body?.cancel().catch(() => undefined);
        const platformUnavailable = [502, 503, 504].includes(relay.status) &&
          relay.headers.get("X-Catalog-Relay") !== "1";
        if (platformUnavailable || relay.status === 503) {
          return fetchWithFallback(destination, init);
        }
        if (relay.status === 413) throw new OutboundResponseError("too_large");
        if (relay.status === 504) throw new OutboundResponseError("timeout");
        throw new Error("Catalog egress could not complete the request.");
      }

      const upstreamStatus = relay.headers.get("X-Catalog-Upstream-Status");
      if (!upstreamStatus || !/^[2-5]\d{2}$/.test(upstreamStatus)) {
        await relay.body?.cancel();
        throw new Error("Catalog egress returned an invalid response.");
      }
      const status = Number(upstreamStatus);
      const headers = new Headers();
      const relayHeaders = {
        "X-Catalog-Upstream-Location": "Location",
        "X-Catalog-Upstream-Length": "Content-Length",
        "X-Catalog-Upstream-Type": "Content-Type",
      };
      for (const [from, to] of Object.entries(relayHeaders)) {
        const value = relay.headers.get(from);
        if (value !== null) headers.set(to, value);
      }
      if (status >= 300 || status === 204 || status === 205) {
        await relay.body?.cancel();
        return new Response(null, { status, headers });
      }
      return new Response(relay.body, { status, headers });
    },
  };
}
