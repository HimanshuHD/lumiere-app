import { getCatalogSourceIdentity } from './catalog_identity.ts';

type FeedEdition = { id: string; downloadUrl: string; downloadType: string };

export async function visibleCatalogEditions<T extends FeedEdition>(
  books: T[],
  getRestricted: (identities: string[]) => Promise<readonly string[] | null>,
): Promise<T[]> {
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
  return candidates.filter(({ identity }) => !identity || !restricted.has(identity)).map(({ book }) => book);
}
