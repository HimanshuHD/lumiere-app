import { useState } from 'react';
import type { Document } from '@/domain/documents';
import { useDocumentStorageUrl } from '@/hooks/useDocumentStorageUrl';
import { useAuth } from '@/features/auth';
import { isDocumentLockedForUser } from '@/lib/documentAccess';

const FALLBACK_COVER_URL = `${import.meta.env.BASE_URL}lumiere-book-cover.svg?v=2`;

export function DocumentCover({ document, className, alt }: {
  document: Omit<Document, 'chapters'>;
  className?: string;
  alt?: string;
}) {
  const { user } = useAuth();
  const { url } = useDocumentStorageUrl(
    document.cover_storage_path,
    document.cover_url,
    !isDocumentLockedForUser(document, user?.id),
  );
  return <BookCoverImage url={url} title={document.title} className={className} alt={alt} />;
}

export function BookCoverImage({ url, title, className, alt, loading }: {
  url?: string | null;
  loading?: 'eager' | 'lazy';
  title: string;
  className?: string;
  alt?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const showingFallback = !url || failedUrl === url;
  return (
    <img
      src={showingFallback ? FALLBACK_COVER_URL : url}
      alt={alt ?? (showingFallback
        ? `${title} cover unavailable; Lumiere default cover shown`
        : `${title} cover`)}
      className={className}
      loading={loading}
      style={{ opacity: showingFallback ? 0.72 : 1, objectPosition: 'center' }}
      onError={showingFallback ? undefined : () => setFailedUrl(url ?? null)}
    />
  );
}
