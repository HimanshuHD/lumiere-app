const nonprodOrigin = "https://ookzxhtwkupdvrqnetvw.supabase.co";
const catalogRoleCheck = `${nonprodOrigin}/rest/v1/rpc/shared_catalog_feed_editions`;
const renderProbe = "https://lumiere-app-hj74.onrender.com/v1/probe";

interface ProbeEnvironment {
  projectUrl?: string;
  anonKey?: string;
  egressToken?: string;
}

function reply(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function checkCatalogEgress(
  request: Request,
  environment: ProbeEnvironment,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (environment.projectUrl?.replace(/\/$/, "") !== nonprodOrigin) {
    return reply({ error: "not_found" }, 404);
  }
  if (request.method !== "POST") {
    return reply({ error: "method_not_allowed" }, 405);
  }
  const authorization = request.headers.get("Authorization");
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) {
    return reply({ error: "unauthorized" }, 401);
  }
  if (!environment.anonKey) {
    return reply({ error: "supabase_auth_not_configured" }, 503);
  }

  try {
    // PostgREST validates the caller's JWT and checks EXECUTE privileges. With
    // an empty list this read-only, service-role-only RPC returns no book data.
    const roleCheck = await fetcher(catalogRoleCheck, {
      method: "POST",
      headers: { Authorization: authorization, apikey: environment.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_identities: [] }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (roleCheck.status === 401 || roleCheck.status === 403) {
      await roleCheck.body?.cancel();
      return reply({ error: "unauthorized" }, 401);
    }
    if (!roleCheck.ok) {
      await roleCheck.body?.cancel();
      return reply({ error: "supabase_role_check_failed" }, 502);
    }
    const identities: unknown = await roleCheck.json();
    if (!Array.isArray(identities) || identities.length !== 0) {
      return reply({ error: "supabase_role_check_failed" }, 502);
    }
  } catch {
    return reply({ error: "supabase_role_check_failed" }, 502);
  }

  if (!/^[A-Za-z0-9_-]{43,128}$/.test(environment.egressToken ?? "")) {
    return reply({ error: "egress_token_not_configured" }, 503);
  }

  try {
    const upstream = await fetcher(renderProbe, {
      headers: { Authorization: `Bearer ${environment.egressToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    if (!upstream.ok || !upstream.headers.get("Content-Type")?.startsWith("application/json")) {
      await upstream.body?.cancel();
      return reply({ error: "render_probe_failed", renderStatus: upstream.status }, 502);
    }
    const result = await upstream.json();
    if (
      result?.source !== "standard-ebooks" || result.status !== 200 ||
      !["application/atom+xml", "application/xml", "text/xml"].includes(result.mediaType) ||
      !Number.isSafeInteger(result.bytes) || result.bytes < 1 || result.bytes > 2 * 1024 * 1024
    ) {
      return reply({ error: "invalid_render_probe_response" }, 502);
    }
    return reply({ source: result.source, status: result.status, mediaType: result.mediaType, bytes: result.bytes }, 200);
  } catch {
    return reply({ error: "render_probe_unreachable" }, 502);
  }
}

if (typeof Deno !== "undefined") {
  Deno.serve((request) => checkCatalogEgress(request, {
    projectUrl: Deno.env.get("SUPABASE_URL"),
    anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
    egressToken: Deno.env.get("CATALOG_EGRESS_TOKEN"),
  }));
}
