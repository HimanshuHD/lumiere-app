import assert from "node:assert/strict";
import { once } from "node:events";
import { Readable } from "node:stream";
import test from "node:test";
import { MAX_FEED_RESPONSE_BYTES } from "../../supabase/functions/opds-fetch/security.ts";
import { createProbeServer } from "./server.mjs";

const token = "a".repeat(64);
const source = "https://standardebooks.org/feeds/atom/new-releases";

function upstream(statusCode, headers, chunks = []) {
  return Object.assign(Readable.from(chunks), { statusCode, headers });
}

async function fixture(t, fetchUpstream) {
  const server = createProbeServer(token, undefined, fetchUpstream);
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = `http://127.0.0.1:${server.address().port}/v1/fetch`;
  return (input, authorized = true) => fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorized ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(input),
  });
}

test("the relay authorizes callers and validates input before contacting publishers", async (t) => {
  let requests = 0;
  const send = await fixture(t, async () => {
    requests += 1;
    return upstream(200, {});
  });
  for (const [input, authorized, expected] of [
    [{ url: source, kind: "feed" }, false, 401],
    [{ url: "http://standardebooks.org/feed", kind: "feed" }, true, 400],
    [{ url: source, kind: "other" }, true, 400],
    [{ url: "a".repeat(9000), kind: "feed" }, true, 400],
  ]) {
    const response = await send(input, authorized);
    assert.equal(response.status, expected);
    await response.json();
  }
  assert.equal(requests, 0);
});

test("a publisher redirect becomes metadata and only one request is made", async (t) => {
  const visited = [];
  const send = await fixture(t, async (url) => {
    visited.push(url.href);
    return upstream(302, { location: "/next", "set-cookie": "private=value" });
  });
  const response = await send({ url: source, kind: "feed" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Catalog-Upstream-Status"), "302");
  assert.equal(response.headers.get("X-Catalog-Upstream-Location"), "/next");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(await response.text(), "");
  assert.deepEqual(visited, [source]);
});

test("book bytes and selected publisher metadata are streamed", async (t) => {
  const bytes = Buffer.from("%PDF-1.7 demo");
  const send = await fixture(t, async (_url, accept) => {
    assert.match(accept, /application\/pdf/);
    return upstream(200, { "content-type": "application/pdf", "content-length": String(bytes.length) }, [bytes]);
  });
  const response = await send({ url: source, kind: "book" });
  assert.equal(response.headers.get("X-Catalog-Upstream-Type"), "application/pdf");
  assert.equal(response.headers.get("X-Catalog-Upstream-Length"), String(bytes.length));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
});

test("oversized declared and chunked feed responses are bounded", async (t) => {
  const send = await fixture(t, async (url) => url.search
    ? upstream(200, { "content-length": String(MAX_FEED_RESPONSE_BYTES + 10) })
    : upstream(200, {}, [Buffer.alloc(MAX_FEED_RESPONSE_BYTES + 10)]));
  const declared = await send({ url: `${source}?length=1`, kind: "feed" });
  assert.equal(declared.status, 413);
  await declared.json();

  const streamed = await send({ url: source, kind: "feed" });
  assert.equal((await streamed.arrayBuffer()).byteLength, MAX_FEED_RESPONSE_BYTES + 1);
});
