import { getCatalogSourceIdentity } from './catalog_identity.ts';

type FeedEdition = { id: string; downloadUrl: string; downloadType: string; importable?: boolean };

export async function visibleCatalogEditions<T extends FeedEdition>(
  books: T[],
  getRestricted: (identities: string[]) => Promise<readonly string[] | null>,
  getShared?: (identities: string[]) => Promise<readonly string[]>,
): Promise<(T & { sharedEdition?: boolean })[]> {
  const candidates = books.map(book => {
    if (!book.downloadUrl) return { book, identity: null };
    const url = new URL(book.downloadUrl);
    const type = book.downloadType.toLowerCase();
    const format = type.includes('epub') || /\.epub(?:3)?$/i.test(url.pathname) ? 'epub'
      : type.includes('pdf') || /\.pdf$/i.test(url.pathname) ? 'pdf' : null;
    return { book, identity: format ? getCatalogSourceIdentity(book.id, url, format) : null };
  });
  const identities = [...new Set(candidates.flatMap(({ identity }) => identity ? [identity] : []))];
  if (!identities.length) return books;
  const restricted = new Set(await getRestricted(identities));
  const visible = candidates.filter(({ identity }) => !identity || !restricted.has(identity));
  if (!getShared) return visible.map(({ book }) => book);
  const importable = [...new Set(visible.flatMap(({ book, identity }) => book.importable && identity ? [identity] : []))];
  const shared = new Set(importable.length ? await getShared(importable) : []);
  return visible.map(({ book, identity }) =>
    book.importable && identity && shared.has(identity) ? { ...book, sharedEdition: true } : book);
}
