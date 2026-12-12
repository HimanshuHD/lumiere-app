import { standardEbooksOrigin } from "./import_policy.ts";
import {
  fetchWithValidatedRedirects,
  readResponseText,
  type ValidatedFetchOptions,
} from "./security.ts";

const MAX_DOWNLOAD_PAGE_BYTES = 64 * 1024;

function readStandardEbooksHandoff(html: string, enclosure: URL): URL | undefined {
  for (const tag of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const attributes = new Map<string, string>();
    for (const match of tag[0].matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes.set(match[1].toLowerCase(), match[2] ?? match[3]);
    }
    if (attributes.get("http-equiv")?.toLowerCase() !== "refresh") continue;
    const refresh = /^0\s*;\s*url\s*=\s*(\S+)\s*$/i.exec(attributes.get("content") ?? "");
    if (!refresh) continue;
    const target = new URL(refresh[1], enclosure);
    if (
      target.origin === enclosure.origin && target.pathname === enclosure.pathname &&
      !target.username && !target.password && !target.hash &&
      /^\?download-token=\d{10}\.[a-f0-9]{64}$/i.test(target.search)
    ) return target;
  }
}

export async function fetchCatalogDownload(
  enclosure: URL,
  init: RequestInit,
  options: ValidatedFetchOptions,
  onHandoffChunk?: (byteLength: number) => void,
) {
  const result = await fetchWithValidatedRedirects(enclosure, init, options);
  const mediaType = result.response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (
    enclosure.origin !== standardEbooksOrigin || result.url.origin !== standardEbooksOrigin ||
    result.url.pathname !== enclosure.pathname || !result.response.ok ||
    (mediaType !== "application/xhtml+xml" && mediaType !== "text/html")
  ) return result;

  // The publisher's browser download page hands off to a short-lived URL for this same file.
  const html = await readResponseText(result.response, MAX_DOWNLOAD_PAGE_BYTES, undefined, onHandoffChunk);
  const handoff = readStandardEbooksHandoff(html, result.url);
  if (!handoff) throw new Error("Standard Ebooks did not provide a recognized download handoff.");
  return await fetchWithValidatedRedirects(handoff, init, {
    ...options,
    maxRedirects: 0,
    isAllowedUrl: (url) => url.href === handoff.href,
  });
}
