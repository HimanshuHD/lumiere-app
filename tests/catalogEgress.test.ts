import assert from "node:assert/strict";
import test from "node:test";
import { catalogEgressOptions } from "../supabase/functions/opds-fetch/catalog_egress.ts";
import { fetchCatalogDownload } from "../supabase/functions/opds-fetch/catalog_download.ts";
import {
  fetchWithValidatedRedirects,
  OutboundResponseError,
  readResponseText,
} from "../supabase/functions/opds-fetch/security.ts";

const endpoint = "https://catalog-egress.example.org";
const source = "https://standardebooks.org/feeds/atom/new-releases";
const token = "a".repeat(64);

test("the pinned client rechecks catalog policy at each redirect and preserves the feed", async () => {
  const destinations: string[] = [];
  const options = catalogEgressOptions(endpoint, token, "feed", async (url, request) => {
    assert.equal(String(url), `${endpoint}/v1/fetch`);
    assert.equal(request?.method, "POST");
    assert.equal(request.redirect, "error");
    const headers = new Headers(request.headers);
    assert.equal(headers.get("Authorization"), `Bearer ${token}`);
    assert.equal(headers.get("Cookie"), null);
    const input = JSON.parse(String(request.body));
    assert.equal(input.kind, "feed");
    destinations.push(input.url);
    return input.url === source
      ? new Response(null, { headers: { "X-Catalog-Upstream-Status": "302", "X-Catalog-Upstream-Location": "/feed" } })
      : new Response("<feed/>", {
        headers: { "X-Catalog-Upstream-Status": "200", "X-Catalog-Upstream-Type": "application/atom+xml", "X-Catalog-Upstream-Length": "7" },
      });
  });
  const checked: string[] = [];
  const result = await fetchWithValidatedRedirects(source, { headers: { Cookie: "private" } }, {
    ...options,
    isAllowedUrl: (url) => {
      checked.push(url.href);
      return url.origin === new URL(source).origin;
    },
    resolveDns: async () => assert.fail("Render owns DNS for the active transport"),
  });
  assert.deepEqual(checked, [source, "https://standardebooks.org/feed"]);
  assert.deepEqual(destinations, checked);
  assert.equal(result.url.href, checked[1]);
  assert.equal(result.response.headers.get("Content-Type"), "application/atom+xml");
  assert.equal(await readResponseText(result.response), "<feed/>");
});

test("a disallowed publisher redirect is rejected without another network request", async () => {
  let calls = 0;
  const options = catalogEgressOptions(endpoint, token, "feed", async () => {
    calls += 1;
    return new Response(null, { headers: {
      "X-Catalog-Upstream-Status": "302", "X-Catalog-Upstream-Location": "https://www.gutenberg.org/",
    } });
  });
  await assert.rejects(fetchWithValidatedRedirects(source, {}, {
    ...options, isAllowedUrl: (url) => url.hostname === "standardebooks.org",
  }), /not an approved destination/);
  assert.equal(calls, 1);
});

test("the active transport fails closed and preserves size and timeout errors", async () => {
  const noDirectFetch = async () => assert.fail("Direct fetch is disabled");
  for (const status of [401, 413, 503, 504]) {
    const options = catalogEgressOptions(endpoint, token, "book", async () => new Response(null, { status }));
    await assert.rejects(fetchWithValidatedRedirects(source, {}, { ...options, fetcher: noDirectFetch }), (error) => {
      if (status === 413 || status === 504) {
        return error instanceof OutboundResponseError && error.reason === (status === 413 ? "too_large" : "timeout");
      }
      return error instanceof Error && error.message.includes("could not complete");
    });
  }
  await assert.rejects(fetchWithValidatedRedirects(source, {}, {
    ...catalogEgressOptions(endpoint, undefined, "feed", noDirectFetch),
    fetcher: noDirectFetch,
  }), /misconfigured/);
});

test("Standard Ebooks download handoff uses the same pinned book transport for the file", async () => {
  const initial = new URL("https://standardebooks.org/ebooks/example/downloads/example.epub");
  const handoff = `?download-token=1234567890.${"f".repeat(64)}`;
  const destinations: string[] = [];
  const options = catalogEgressOptions(endpoint, token, "book", async (_url, request) => {
    const { url, kind } = JSON.parse(String(request?.body));
    assert.equal(kind, "book");
    destinations.push(url);
    return url === initial.href
      ? new Response(`<meta http-equiv="refresh" content="0; url=${handoff}">`, {
        headers: { "X-Catalog-Upstream-Status": "200", "X-Catalog-Upstream-Type": "text/html" },
      })
      : new Response("book bytes", {
        headers: { "X-Catalog-Upstream-Status": "200", "X-Catalog-Upstream-Type": "application/epub+zip" },
      });
  });
  const result = await fetchCatalogDownload(initial, {}, options);
  assert.deepEqual(destinations, [initial.href, initial.href + handoff]);
  assert.equal(await result.response.text(), "book bytes");
});
