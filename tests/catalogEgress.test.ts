import assert from "node:assert/strict";
import test from "node:test";
import { catalogEgressOptions, RENDER_HEADER_TIMEOUT_MS } from "../supabase/functions/opds-fetch/catalog_egress.ts";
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

test("explicit relay rejections preserve size and timeout errors without using fallback", async () => {
  const noDirectFetch = async () => assert.fail("Direct fetch is disabled");
  for (const status of [401, 413, 502, 504]) {
    const options = catalogEgressOptions(endpoint, token, "book", async () =>
      new Response(null, { status, headers: { "X-Catalog-Relay": "1" } }), noDirectFetch);
    await assert.rejects(fetchWithValidatedRedirects(source, {}, { ...options, fetcher: noDirectFetch }), (error) => {
      if (status === 413 || status === 504) {
        return error instanceof OutboundResponseError && error.reason === (status === 413 ? "too_large" : "timeout");
      }
      return error instanceof Error && error.message.includes("could not complete");
    });
  }
  await assert.rejects(fetchWithValidatedRedirects(source, {}, {
    ...catalogEgressOptions(endpoint, undefined, "feed", noDirectFetch, noDirectFetch),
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

test("an unavailable or busy Render service retries through the pinned Supabase transport", async () => {
  const relayFailures: Array<typeof fetch> = [
    async () => { throw new TypeError("Render unavailable"); },
    async () => new Response(null, { status: 502 }),
    async () => new Response(null, { status: 503, headers: { "X-Catalog-Relay": "1" } }),
    async () => new Response(null, { status: 504 }),
    async () => new Response(null, { status: 522 }),
  ];

  for (const relay of relayFailures) {
    const publisherOptions: string[] = [];
    const options = catalogEgressOptions(endpoint, token, "feed", relay, async (destination, init) => {
      assert.ok(init.signal && !init.signal.aborted);
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      publisherOptions.push(destination.href);
      return new Response("<feed/>");
    });
    const result = await fetchWithValidatedRedirects(source, {}, {
      ...options, fetcher: async () => assert.fail("Native fetch must remain unused"),
    });
    assert.equal(await result.response.text(), "<feed/>");
    assert.deepEqual(publisherOptions, [source]);
  }
});

test("a blocked fallback redirect does not get requested", async () => {
  const requests: string[] = [];
  const options = catalogEgressOptions(endpoint, token, "feed", async () => new Response(null, { status: 503 }),
    async (url) => {
      requests.push(url.href);
      return new Response(null, { status: 302, headers: { Location: "https://www.gutenberg.org/" } });
    });
  await assert.rejects(fetchWithValidatedRedirects(source, {}, {
    ...options, isAllowedUrl: (url) => url.hostname === "standardebooks.org",
  }), /not an approved destination/);
  assert.deepEqual(requests, [source]);
});

test("an expired overall deadline does not start fallback", async () => {
  const options = catalogEgressOptions(endpoint, token, "feed", async (_url, init) => {
    await new Promise<void>((_, reject) =>
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
    throw new Error("Unexpected relay completion");
  }, async () => assert.fail("Fallback must not run after the caller deadline"));
  await assert.rejects(fetchWithValidatedRedirects(source, {}, { ...options, timeoutMs: 15 }),
    (error) => error instanceof OutboundResponseError && error.reason === "timeout");
});

test("a slow Render response leaves the caller's remaining deadline for fallback", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const options = catalogEgressOptions(endpoint, token, "feed", async (_url, init) => {
    await new Promise<void>((_, reject) =>
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
    throw new Error("Unexpected relay completion");
  }, async (_url, init) => {
    assert.ok(init.signal && !init.signal.aborted);
    return new Response("<feed/>");
  });
  const result = fetchWithValidatedRedirects(source, {}, options);
  t.mock.timers.tick(RENDER_HEADER_TIMEOUT_MS);
  assert.equal(await (await result).response.text(), "<feed/>");
});
