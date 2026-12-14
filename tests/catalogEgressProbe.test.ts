import assert from "node:assert/strict";
import test from "node:test";
import { checkCatalogEgress } from "../spikes/catalog-egress-probe/index.ts";

const projectUrl = "https://ookzxhtwkupdvrqnetvw.supabase.co";
const roleCheckUrl = `${projectUrl}/rest/v1/rpc/shared_catalog_feed_editions`;
const renderUrl = "https://lumiere-app-hj74.onrender.com/v1/probe";
const environment = { projectUrl, anonKey: "test-anon-key", egressToken: "a".repeat(64) };
const dashboardBearer = "Bearer dashboard-issued-service-role-jwt";

function request(authorization: string | null = dashboardBearer): Request {
  return new Request("https://edge.example", {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : undefined,
  });
}

test("catalog egress diagnostic checks the deployment and requires caller credentials", async () => {
  const unexpectedFetch: typeof fetch = async () => assert.fail("Network must not be contacted");
  const wrongProject = await checkCatalogEgress(request(), { ...environment, projectUrl: "https://production.example" }, unexpectedFetch);
  assert.equal(wrongProject.status, 404);
  assert.equal((await checkCatalogEgress(request(null), environment, unexpectedFetch)).status, 401);
  assert.equal((await checkCatalogEgress(request(), { ...environment, anonKey: undefined }, unexpectedFetch)).status, 503);
});

test("a rejected or unavailable service-role check stops the probe before Render is called", async () => {
  for (const [roleStatus, expected] of [[401, 401], [403, 401], [500, 502]]) {
    const calls = [];
    const result = await checkCatalogEgress(request(), environment, async (url) => {
      calls.push(url);
      return Response.json({}, { status: roleStatus });
    });
    assert.equal(result.status, expected);
    assert.deepEqual(calls, [roleCheckUrl]);
  }
});

test("the caller JWT goes to PostgREST and the egress credential goes only to Render", async () => {
  const result = { source: "standard-ebooks", status: 200, mediaType: "application/atom+xml", bytes: 100 };
  const calls = [];
  const response = await checkCatalogEgress(request(), environment, async (url, options) => {
    calls.push(url);
    if (url === roleCheckUrl) {
      assert.equal(options?.method, "POST");
      assert.equal(options.body, JSON.stringify({ p_identities: [] }));
      assert.deepEqual(options.headers, {
        Authorization: dashboardBearer, apikey: environment.anonKey, "Content-Type": "application/json",
      });
      assert.equal(options.redirect, "error");
      return Response.json([]);
    }
    assert.equal(url, renderUrl);
    assert.deepEqual(options?.headers, { Authorization: `Bearer ${environment.egressToken}` });
    assert.equal(options?.redirect, "error");
    return Response.json({ ...result, unexpected: "filtered" });
  });
  assert.deepEqual(calls, [roleCheckUrl, renderUrl]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), result);
});

test("catalog egress diagnostic reports Render rejection without passing its body through", async () => {
  const response = await checkCatalogEgress(request(), environment, async (url) =>
    url === roleCheckUrl ? Response.json([]) : Response.json({ private: true }, { status: 401 }));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "render_probe_failed", renderStatus: 401 });
});
