import type { Document } from '@/domain/documents';

export function isDocumentLockedForUser(document: Pick<Document, 'origin' | 'visibility' | 'uploaded_by' | 'catalogBlocked'>, userId: string | undefined): boolean {
  if (document.catalogBlocked) return true;
  return document.origin === 'user_upload'
    && document.visibility === 'private'
    && Boolean(document.uploaded_by)
    && document.uploaded_by !== userId;
}
