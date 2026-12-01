export type CatalogDocumentFormat = 'epub' | 'pdf';

export function getCatalogSourceIdentity(
  bookId: string,
  downloadUrl: URL,
  format: CatalogDocumentFormat,
): string {
  const isGutenberg = /^(?:www\.|m\.|aleph\.)?gutenberg\.org$/.test(downloadUrl.hostname);
  const gutenbergBookId = isGutenberg && (bookId.match(/\/ebooks\/([0-9]+)(?:$|[?#])/i)?.[1] ||
    downloadUrl.pathname.match(/\/(?:ebooks|cache\/epub)\/([0-9]+)/i)?.[1]);
  const editionPath = isGutenberg ? downloadUrl.pathname.toLowerCase() : downloadUrl.pathname;
  return gutenbergBookId
    ? `project-gutenberg:${gutenbergBookId}:${format}:${editionPath}`
    : `${downloadUrl.origin.toLowerCase()}${editionPath}:${format}`;
}
