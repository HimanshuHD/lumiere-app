import { Resolver } from "node:dns/promises";
import { Agent, get } from "node:https";
import {
  isPublicIpAddress,
  MAX_FEED_RESPONSE_BYTES,
  MAX_REDIRECTS,
  REQUEST_TIMEOUT_MS,
  validateOutboundUrl,
} from "../../supabase/functions/opds-fetch/security.ts";

const agent = new Agent({ keepAlive: false, maxCachedSessions: 0 });
const redirects = new Set([301, 302, 303, 307, 308]);

async function resolveAddresses(hostname, signal) {
  signal.throwIfAborted();
  const resolver = new Resolver({ timeout: 2500, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const optionalRecords = (result) => result.catch((error) => {
      if (error.code === "ENODATA" || error.code === "ENOTFOUND") return [];
      throw error;
    });
    const [ipv4, ipv6] = await Promise.all([
      optionalRecords(resolver.resolve4(hostname)),
      optionalRecords(resolver.resolve6(hostname)),
    ]);
    return [...ipv4, ...ipv6];
  } finally {
    resolver.cancel();
    signal.removeEventListener("abort", cancel);
  }
}

function requestOptions(url, address, signal, accept) {
  return {
    agent,
    hostname: address,
    port: 443,
    servername: url.hostname,
    rejectUnauthorized: true,
    path: url.pathname + url.search,
    signal,
    headers: {
      Host: url.host,
      Accept: accept,
      "Accept-Encoding": "identity",
      "User-Agent": "Lumiere/1.0 (+https://github.com/HimanshuHD/lumiere-app)",
    },
  };
}

function requestFeed(options) {
  return new Promise((resolve, reject) => {
    const request = get(options, resolve);
    request.once("error", reject);
  });
}

export const feedAccept = "application/atom+xml, application/rss+xml, application/xml, text/xml, */*";

export async function fetchPinned(url, accept, {
  resolve = resolveAddresses,
  request = requestFeed,
  signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS),
} = {}) {
  signal.throwIfAborted();
  const { hostname } = url;
  const addresses = await resolve(hostname, signal);
  if (!addresses.length || addresses.some((address) =>
    !isPublicIpAddress(address) || address.toLowerCase().startsWith("3fff:")
  )) {
    throw new Error("Destination did not resolve exclusively to public addresses");
  }
  signal.throwIfAborted();
  // Prefer IPv4 on container hosts. Both address families must pass the same policy.
  const address = addresses.find((candidate) => !candidate.includes(":")) ?? addresses[0];
  return await request(requestOptions(url, address, signal, accept));
}

async function measureFeed(response) {
  const length = response.headers["content-length"];
  if (length !== undefined && Number(length) > MAX_FEED_RESPONSE_BYTES) {
    throw new Error("Feed exceeds its byte limit");
  }

  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > MAX_FEED_RESPONSE_BYTES) throw new Error("Feed exceeds its byte limit");
  }
  if (bytes === 0 || (length !== undefined && bytes !== Number(length))) {
    throw new Error("Incomplete feed");
  }
  return bytes;
}

export async function probeFeed(source, {
  resolve = resolveAddresses,
  request = requestFeed,
  signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS),
} = {}) {
  const origin = new URL(source).origin;
  let url = source;

  for (let count = 0; count <= MAX_REDIRECTS; count += 1) {
    signal.throwIfAborted();
    const validation = validateOutboundUrl(url);
    if (!validation.ok || validation.url.origin !== origin) {
      throw new Error("Destination is outside the probe policy");
    }

    const response = await fetchPinned(validation.url, feedAccept, { resolve, request, signal });
    try {
      const { statusCode, headers } = response;
      if (redirects.has(statusCode)) {
        if (!headers.location || count === MAX_REDIRECTS) throw new Error("Invalid feed redirect");
        url = new URL(headers.location, validation.url);
        continue;
      }

      const mediaType = headers["content-type"]?.split(";")[0].trim().toLowerCase();
      const encoding = headers["content-encoding"]?.trim().toLowerCase();
      if (
        statusCode !== 200 ||
        !["application/atom+xml", "application/xml", "text/xml"].includes(mediaType) ||
        (encoding && encoding !== "identity")
      ) {
        throw new Error("Unexpected response from the public feed");
      }
      return { status: statusCode, mediaType, bytes: await measureFeed(response) };
    } finally {
      response.destroy();
    }
  }
  throw new Error("Feed exceeded its redirect limit");
}
