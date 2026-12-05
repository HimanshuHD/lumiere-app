import { validateOutboundUrl } from "./security.ts";

const gutenbergHosts = new Set([
  "gutenberg.org", "www.gutenberg.org", "m.gutenberg.org", "aleph.gutenberg.org",
]);
export const standardEbooksOrigin = "https://standardebooks.org";
const standardEbooksFeed = standardEbooksOrigin + "/feeds/atom/new-releases";

interface CatalogImportPolicy {
  name: string;
  allowsFeed: (url: URL) => boolean;
  allowsBook: (url: URL, bookId: string) => boolean;
  allowsRights: (rights: string, link?: { rel: string; rights: string; type: string }) => boolean;
  allowsBookRedirect?: (url: URL) => boolean;
  allowsCover?: (url: URL) => boolean;
}

const isGutenbergUrl = (url: URL) =>
  validateOutboundUrl(url).ok && gutenbergHosts.has(url.hostname);

const gutenberg: CatalogImportPolicy = {
  name: "Project Gutenberg",
  allowsFeed: isGutenbergUrl,
  allowsBook: isGutenbergUrl,
  allowsRights: (rights) => /^public domain in the usa\.?$/i.test(rights.trim()),
};

const standardEbooks: CatalogImportPolicy = {
  name: "Standard Ebooks",
  allowsFeed: (url) => url.href === standardEbooksFeed,
  allowsBook: (url, bookId) => {
    if (!bookId.startsWith(standardEbooksOrigin + "/ebooks/")) return false;
    const bookPath = bookId.slice(standardEbooksOrigin.length);
    if (!/^\/ebooks\/(?:[a-z0-9-]+\/){1,3}[a-z0-9-]+$/.test(bookPath)) return false;
    if (url.origin !== standardEbooksOrigin || !validateOutboundUrl(url).ok) return false;
    const downloadPath = bookPath + "/downloads/";
    return url.pathname.startsWith(downloadPath) &&
      /^[a-z0-9_-]+\.epub$/.test(url.pathname.slice(downloadPath.length)) &&
      (url.search === "" || url.search === "?source=feed") && !url.hash;
  },
  allowsRights: (rights) => /^public domain in the united states\./i.test(rights.trim()),
};

export const unglueCc0Feed = "https://unglue.it/api/opds/epub/cc0/";

const unglue: CatalogImportPolicy = {
  name: "Unglue.it",
  allowsFeed: (url) =>
    validateOutboundUrl(url).ok && url.origin === "https://unglue.it" &&
    url.pathname === new URL(unglueCc0Feed).pathname && !url.hash &&
    [...url.searchParams].every(([key, value]) =>
      (key === "page" && /^\d+$/.test(value)) ||
      (key === "order_by" && ["newest", "popular"].includes(value))
    ),
  allowsBook: (url, bookId) =>
    /^https:\/\/unglue\.it\/api\/id\/work\/\d+\/$/.test(bookId) &&
    validateOutboundUrl(url).ok && url.origin === "https://unglue.it" &&
    /^\/download_ebook\/\d+\/$/.test(url.pathname) &&
    url.search === "?feed=opds" && !url.hash,
  allowsRights: (_rights, link) =>
    link?.rel === "http://opds-spec.org/acquisition/open-access" &&
    link.type === "application/epub+zip" && link.rights === "CC0",
  allowsCover: (url) =>
    url.origin === "https://encrypted.google.com" &&
    ["/books", "/books/content"].includes(url.pathname) && !url.hash &&
    /^[a-zA-Z0-9_-]+$/.test(url.searchParams.get("id") ?? "") &&
    url.searchParams.get("printsec") === "frontcover" &&
    url.searchParams.get("img") === "1" &&
    ["1", "5"].includes(url.searchParams.get("zoom") ?? "") &&
    [...url.searchParams].length === 4,
  allowsBookRedirect: (url) => {
    if (!validateOutboundUrl(url).ok || url.search || url.hash) return false;
    if (url.origin === "https://files.unglue.it") {
      return /^\/ebf\/[a-f0-9]{32}\.epub$/i.test(url.pathname);
    }
    const file = "[a-z0-9_.-]+/(?:[a-z0-9_.%-]+/)*[a-z0-9_.%-]+\\.epub";
    return (url.hostname === "archive.org" && new RegExp(`^/download/${file}$`, "i").test(url.pathname)) ||
      (/^(?:dn|ia)\d+(?:\.(?:ca|eu|us))?\.archive\.org$/.test(url.hostname) &&
        new RegExp(`^/\\d+/items/${file}$`, "i").test(url.pathname));
  },
};

export function getCatalogImportPolicy(url: URL): CatalogImportPolicy | undefined {
  return [gutenberg, standardEbooks, unglue].find((policy) => policy.allowsFeed(url));
}
