import { validateOutboundUrl } from "./security.ts";

const gutenbergHosts = new Set([
  "gutenberg.org", "www.gutenberg.org", "m.gutenberg.org", "aleph.gutenberg.org",
]);
const standardEbooksOrigin = "https://standardebooks.org";
const standardEbooksFeed = standardEbooksOrigin + "/feeds/atom/new-releases";

interface CatalogImportPolicy {
  name: string;
  allowsFeed: (url: URL) => boolean;
  allowsBook: (url: URL, bookId: string) => boolean;
  allowsRights: (rights: string) => boolean;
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

export function getCatalogImportPolicy(url: URL): CatalogImportPolicy | undefined {
  return [gutenberg, standardEbooks].find((policy) => policy.allowsFeed(url));
}
