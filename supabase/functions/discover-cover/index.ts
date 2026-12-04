import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "private, no-store",
};

// Serve only cover bytes. Storage paths for uploads contain the owner's account ID.
Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return new Response(null, { status: 405, headers });
  const authorization = request.headers.get("Authorization");
  if (!authorization) return new Response(null, { status: 401, headers });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !/^[a-f0-9-]{36}$/i.test(body.id)) {
    return new Response(null, { status: 400, headers });
  }
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: books, error } = await client.rpc("get_discover_book", { p_id: body.id });
  if (error || books?.[0]?.origin !== "user_upload") return new Response(null, { status: 404, headers });
  const { data } = await client.from("documents").select("cover_storage_path")
    .eq("id", body.id).eq("visibility", "shared").maybeSingle();
  if (!data?.cover_storage_path) return new Response(null, { status: 204, headers });
  const { data: cover } = await client.storage.from("documents").download(data.cover_storage_path);
  if (!cover) return new Response(null, { status: 404, headers });
  return new Response(cover, { headers: { ...headers, "Content-Type": "application/octet-stream" } });
});
