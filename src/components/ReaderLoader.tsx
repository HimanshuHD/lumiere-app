import { useDocumentContent } from '@/hooks/useData';
import { Reader } from './Reader';
import { useLayoutEffect } from 'react';
import { pageReady } from '@/shared/transitions';

export function ReaderLoader({ documentId, onBack, backDestination }: { documentId: string; onBack: () => void; backDestination: string }) {
  return <ContentLoader key={documentId} id={documentId} onBack={onBack} backDestination={backDestination} />;
}
function ContentLoader({ id, onBack, backDestination }: { id: string; onBack: () => void; backDestination: string }) {
  const state = useDocumentContent(id);
  useLayoutEffect(() => { if (!state.loading) pageReady(); }, [state.loading]);
  if (state.data) return <Reader key={id} document={state.data} onBack={onBack} backDestination={backDestination} />;
  const error = state.error ? {category: state.errorCategory} : null;
  const title = error?.category === 'permission' ? 'Document access denied'
    : error ? 'Could not open document' : state.loading ? 'Opening document…' : 'Document unavailable';
  return <section className="max-w-3xl mx-auto px-4 py-24 text-center" aria-busy={state.loading} aria-live="polite">
    <h1 className="text-2xl font-serif font-bold text-stone-800">{title}</h1>
    {!state.loading && <p className="mt-3 text-sm text-stone-600">{error
      ? error.category === 'permission' ? 'Your current account cannot open this document.' : 'Please check your connection and try again.'
      : 'This document may have been removed or may not be available to your account.'}</p>}
    {error && error.category !== 'permission' && <button className="mt-6 mr-6 underline" onClick={state.refetch}>Retry</button>}
    <button className="mt-6 underline" onClick={onBack}>Return to {backDestination}</button>
  </section>;
}
