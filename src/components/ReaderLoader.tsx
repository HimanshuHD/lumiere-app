import { useDocumentContent } from '@/hooks/useData';
import { Reader } from './Reader';
import { ReaderLoading } from './ReaderLoading';
import { ReaderHeader } from './ReaderHeader';
import { useLayoutEffect } from 'react';
import { pageReady } from '@/shared/transitions';

interface ReaderLoaderProps {
  documentId: string;
  bookmarkId?: string;
  onResume: () => void;
  onBack: () => void;
  backDestination: string;
  headerTarget: HTMLElement | null;
}

export function ReaderLoader(props: ReaderLoaderProps) {
  return <ContentLoader key={props.documentId} {...props} />;
}

function ContentLoader({ documentId: id, bookmarkId, onResume, onBack, backDestination, headerTarget }: ReaderLoaderProps) {
  const state = useDocumentContent(id);
  useLayoutEffect(() => { if (!state.loading) pageReady(); }, [state.loading]);
  if (state.data) return <Reader key={id} document={state.data} bookmarkId={bookmarkId} onResume={onResume} onBack={onBack} backDestination={backDestination} headerTarget={headerTarget} />;
  const error = state.error ? {category: state.errorCategory} : null;
  const title = error?.category === 'permission' ? 'Document access denied'
    : error ? 'Could not open document' : 'Document unavailable';
  return <div className="reader-workspace">
    <ReaderHeader target={headerTarget} backDestination={backDestination} onBack={onBack} />
    {state.loading ? <ReaderLoading /> : <section className="reader-notice" aria-live="polite">
      <h1 className="text-2xl font-serif font-bold">{title}</h1>
      <p className="mt-3 text-sm">{error
        ? error.category === 'permission' ? 'Your current account cannot open this document.' : 'Please check your connection and try again.'
        : 'This document may have been removed or may not be available to your account.'}</p>
      {error && error.category !== 'permission' && <button className="mt-6 mr-6 underline" onClick={state.refetch}>Retry</button>}
    </section>}
  </div>;
}
