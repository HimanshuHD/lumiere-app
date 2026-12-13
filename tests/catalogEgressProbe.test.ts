import assert from "node:assert/strict";
import test from "node:test";
import { checkCatalogEgress } from "../spikes/catalog-egress-probe/index.ts";

const environment = {
  projectUrl: "https://ookzxhtwkupdvrqnetvw.supabase.co",
  serviceRoleKey: "test-service-role",
  egressToken: "a".repeat(64),
};

function request(key: string = environment.serviceRoleKey): Request {
  return new Request("https://edge.example", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
  });
}

const unexpectedFetch: typeof fetch = async () => assert.fail("Render must not be contacted");

test("catalog egress diagnostic requires the nonprod project, service role and configured token", async () => {
  const forbiddenProject = await checkCatalogEgress(request(), { ...environment, projectUrl: "https://production.example" }, unexpectedFetch);
  assert.equal(forbiddenProject.status, 404);
  assert.equal((await checkCatalogEgress(request("reader"), environment, unexpectedFetch)).status, 401);
  assert.equal((await checkCatalogEgress(request(), { ...environment, egressToken: undefined }, unexpectedFetch)).status, 503);
});

test("catalog egress diagnostic sends the service credential only to the fixed Render probe", async () => {
  const result = { source: "standard-ebooks", status: 200, mediaType: "application/atom+xml", bytes: 100 };
  const response = await checkCatalogEgress(request(), environment, async (input, options) => {
    assert.equal(input, "https://lumiere-app-hj74.onrender.com/v1/probe");
    assert.deepEqual(options?.headers, { Authorization: `Bearer ${environment.egressToken}` });
    assert.equal(options?.redirect, "error");
    return Response.json({ ...result, unexpected: "filtered" });
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), result);
});

test("catalog egress diagnostic reports Render rejection without passing its body through", async () => {
  const response = await checkCatalogEgress(request(), environment, async () => Response.json({ private: true }, { status: 401 }));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "render_probe_failed", renderStatus: 401 });
});
