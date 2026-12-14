import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import { catalogPublisherResponse, pinnedCatalogRequestOptions } from "../supabase/functions/opds-fetch/catalog_pinned_fetch.ts";

const source = new URL("https://standardebooks.org/feeds/atom/new-releases?test=1");

test("fallback uses the checked numeric address and original TLS and HTTP names", async () => {
  const request = await pinnedCatalogRequestOptions(source, {
    headers: { Accept: "application/atom+xml", Authorization: "private", Cookie: "private" },
  }, async (_host, family) => family === "A" ? ["93.184.216.34"] : []);
  assert.equal(request.hostname, "93.184.216.34");
  assert.equal(request.servername, source.hostname);
  assert.equal(request.rejectUnauthorized, true);
  assert.equal(request.port, 443);
  assert.equal(request.path, source.pathname + source.search);
  const headers = new Headers(request.headers as Record<string, string>);
  assert.equal(headers.get("Host"), source.host);
  assert.equal(headers.get("Accept"), "application/atom+xml");
  assert.equal(headers.get("Authorization"), null);
  assert.equal(headers.get("Cookie"), null);
});

test("fallback rejects a prohibited DNS result before creating dial options", async () => {
  await assert.rejects(pinnedCatalogRequestOptions(source, {},
    async (_host, family) => family === "A" ? ["93.184.216.34"] : ["::1"]),
  /prohibited address/);
});

test("fallback obeys cancellation while DNS is pending", async () => {
  const controller = new AbortController();
  const result = pinnedCatalogRequestOptions(source, { signal: controller.signal },
    () => new Promise(() => undefined));
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
});

test("redirect responses discard their body without an uncaught abort", async () => {
  const abort = new Error("Request aborted");
  const body = new Readable({
    read() {},
    destroy(_error, done) { done(abort); },
  });
  const closed = new Promise<void>((resolve) => body.once("close", resolve));
  let cleanedUp = false;
  const response = catalogPublisherResponse({
    statusCode: 302,
    headers: { location: "/next" },
    body,
  }, () => { cleanedUp = true; });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), "/next");
  assert.equal(response.body, null);
  await closed;
  assert.equal(cleanedUp, true);
});

test("readers still receive publisher body errors", async () => {
  const body = new Readable({
    read() { this.destroy(new Error("Publisher connection closed")); },
  });
  const response = catalogPublisherResponse({ statusCode: 200, headers: {}, body }, () => {});
  await assert.rejects(response.text(), /Publisher connection closed/);
});
