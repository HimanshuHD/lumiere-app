import type { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";

const nonprodOrigin = "https://ookzxhtwkupdvrqnetvw.supabase.co";
const renderProbe = "https://lumiere-app-hj74.onrender.com/v1/probe";

interface ProbeEnvironment {
  projectUrl?: string;
  serviceRoleKey?: string;
  egressToken?: string;
}

function reply(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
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
  const authorization = request.headers.get("Authorization") ?? "";
  if (
    !environment.serviceRoleKey ||
    !timingSafeEqual(digest(authorization), digest(`Bearer ${environment.serviceRoleKey}`))
  ) {
    return reply({ error: "unauthorized" }, 401);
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
    serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    egressToken: Deno.env.get("CATALOG_EGRESS_TOKEN"),
  }));
}
