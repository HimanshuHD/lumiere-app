import assert from "node:assert/strict";
import { once } from "node:events";
import { Readable } from "node:stream";
import test from "node:test";
import { createProbeServer } from "./server.mjs";
import { probeFeed } from "./transport.mjs";

const source = "https://standardebooks.org/feeds/atom/new-releases";
const approvedAddress = "93.184.216.34";

function upstream(statusCode, headers = {}, chunks = []) {
  return Object.assign(Readable.from(chunks), { statusCode, headers });
}

test("the dial options use the approved address and original TLS and HTTP names", async () => {
  let lookups = 0;
  const result = await probeFeed(source, {
    resolve: async (hostname) => {
      assert.equal(hostname, "standardebooks.org");
      lookups += 1;
      return [approvedAddress];
    },
    request: async (options) => {
      assert.equal(options.hostname, approvedAddress);
      assert.equal(options.servername, "standardebooks.org");
      assert.equal(options.headers.Host, "standardebooks.org");
      assert.equal(options.port, 443);
      assert.equal(options.rejectUnauthorized, true);
      assert.ok(options.signal instanceof AbortSignal);
      return upstream(200, { "content-type": "application/atom+xml" }, [Buffer.from("<feed/>")]);
    },
  });
  assert.equal(lookups, 1);
  assert.deepEqual(result, { status: 200, mediaType: "application/atom+xml", bytes: 7 });
});

test("a same-origin redirect gets a fresh address check before another connection", async () => {
  const records = [[approvedAddress], ["93.184.216.35"]];
  const connections = [];
  await probeFeed(source, {
    resolve: async () => records.shift(),
    request: async ({ hostname, path }) => {
      connections.push([hostname, path]);
      return connections.length === 1
        ? upstream(302, { location: "/next" })
        : upstream(200, { "content-type": "text/xml" }, [Buffer.from("<feed/>")]);
    },
  });
  assert.deepEqual(connections, [
    [approvedAddress, "/feeds/atom/new-releases"],
    ["93.184.216.35", "/next"],
  ]);
});

test("mixed public and prohibited records are rejected before a connection", async () => {
  await assert.rejects(probeFeed(source, {
    resolve: async () => [approvedAddress, "::1"],
    request: async () => assert.fail("The transport must remain unused"),
  }), /public addresses/);
});

test("redirects outside the probe origin are rejected before another lookup", async () => {
  let resolutions = 0;
  await assert.rejects(probeFeed(source, {
    resolve: async () => {
      resolutions += 1;
      return [approvedAddress];
    },
    request: async () => upstream(302, { location: "https://www.gutenberg.org/" }),
  }), /outside the probe policy/);
  assert.equal(resolutions, 1);
});

test("the byte limit also applies to a feed without a content length", async () => {
  await assert.rejects(probeFeed(source, {
    resolve: async () => [approvedAddress],
    request: async () =>
      upstream(200, { "content-type": "text/xml" }, [Buffer.alloc(2 * 1024 * 1024 + 1)]),
  }), /byte limit/);
});

test("an aborted probe will not connect even if resolution completes", async () => {
  const controller = new AbortController();
  await assert.rejects(probeFeed(source, {
    signal: controller.signal,
    resolve: async () => {
      controller.abort();
      return [approvedAddress];
    },
    request: async () => assert.fail("The transport must remain unused"),
  }), { name: "AbortError" });
});

test("the service exposes only a health check and a credentialed fixed-source probe", async (t) => {
  const token = "a".repeat(64);
  let probes = 0;
  const server = createProbeServer(token, async (url) => {
    assert.equal(url, source);
    probes += 1;
    return { status: 200, mediaType: "text/xml", bytes: 7 };
  });
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: `Bearer ${token}` };

  const health = await fetch(`${origin}/healthz`);
  assert.deepEqual(await health.json(), { status: "ok" });
  const refused = await fetch(`${origin}/v1/probe`);
  assert.equal(refused.status, 401);
  await refused.json();
  const wrongToken = await fetch(`${origin}/v1/probe`, {
    headers: { Authorization: "Bearer wrong" },
  });
  assert.equal(wrongToken.status, 401);
  await wrongToken.json();
  const unknown = await fetch(`${origin}/v1/probe?url=other`, { headers });
  assert.equal(unknown.status, 404);
  await unknown.json();
  assert.equal(probes, 0);

  const authorized = await fetch(`${origin}/v1/probe`, { headers });
  assert.equal(authorized.status, 200);
  assert.deepEqual(await authorized.json(), {
    source: "standard-ebooks", status: 200, mediaType: "text/xml", bytes: 7,
  });
  assert.equal(probes, 1);
});
