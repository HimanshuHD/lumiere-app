import type { Document } from '../domain/documents.ts';
type LibraryMetadata = Pick<Document, 'id' | 'origin' | 'visibility' | 'uploaded_by'>;

/** Input is already constrained by database RLS, including redacted locked references. */
export function selectLibraryDocuments<T extends LibraryMetadata>(
  documents: T[], membershipIds: ReadonlySet<string>, userId: string,
): T[] {
  return documents.filter(document => {
    if (document.origin === 'demo') return document.visibility === 'shared' && membershipIds.has(document.id);
    return document.uploaded_by === userId || membershipIds.has(document.id);
  });
}
