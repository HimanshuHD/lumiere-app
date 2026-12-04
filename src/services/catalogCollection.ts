import type { Document } from '@/domain/documents';

export interface CatalogCollectionStore {
  addMembership(userId: string, documentId: string): Promise<void>;
  removeMembership(userId: string, documentId: string): Promise<void>;
}

export type MembershipDocument = Pick<Document, 'id' | 'origin' | 'visibility' | 'uploaded_by' | 'catalogBlocked'>;

export function supportsPersonalMembership(document: MembershipDocument, userId: string): boolean {
  return document.origin === 'demo' || document.origin === 'catalog_import'
    || (document.origin === 'user_upload' && !!document.uploaded_by && document.uploaded_by !== userId);
}

export async function addDocumentToCollection<T extends MembershipDocument>(
  store: CatalogCollectionStore,
  userId: string,
  document: T,
): Promise<T> {
  if (!supportsPersonalMembership(document, userId) || document.visibility !== 'shared' || document.catalogBlocked) {
    throw new Error('Only accessible shared books can be saved to My Library.');
  }
  await store.addMembership(userId, document.id);
  return document;
}

export async function removeDocumentFromCollection(
  store: CatalogCollectionStore,
  userId: string,
  document: MembershipDocument,
): Promise<void> {
  // Locked entries can still lose a personal save, without granting access to their content.
  if (!supportsPersonalMembership(document, userId)) {
    throw new Error('Only personal saves can be removed from My Library.');
  }
  await store.removeMembership(userId, document.id);
}
