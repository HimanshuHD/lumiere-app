import { useEffect, useRef, useState, type ReactNode } from 'react';
import { listBookCategoryRequests, requestBookCategory, reviewBookCategoryRequest } from '@/app/document-operations';
import { Modal, QueryNotice, useToast } from '@/shared/ui';

type Request = Awaited<ReturnType<typeof listBookCategoryRequests>>[number];
type Decision = 'approve' | 'reject';

const field = 'mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800';
const secondary = 'min-h-11 rounded-lg border border-stone-200 px-4 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50';
const primary = 'min-h-11 rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50';
const overlay = 'theme-scope flex items-center justify-center';
const dialogPanel = 'mx-4 max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-stone-800 sm:p-6';

function RequestList({ title, empty, requests, action }: {
  title: string; empty: string; requests: Request[]; action?: (request: Request) => ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-2" aria-label={title}>
      <h3 className="text-sm font-semibold text-stone-800">{title}</h3>
      {requests.length === 0 ? <p className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600">{empty}</p> : (
        <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200">
          {requests.map(request => (
            <li key={request.id} className="space-y-2 p-3 text-sm sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 break-words font-semibold text-stone-800">{request.label}</p>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize text-stone-800 ${request.status === 'pending' ? 'bg-amber-100' : 'bg-stone-100'}`}>{request.status}</span>
              </div>
              {request.reason && <p className="whitespace-pre-wrap break-words text-stone-600">{request.reason}</p>}
              {request.note && <p className="whitespace-pre-wrap break-words text-stone-700"><strong>Decision note</strong> · {request.note}</p>}
              {action && <div className="flex justify-end">{action(request)}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BookCategoryRequests({ admin = false, onReviewed }: { admin?: boolean; onReviewed?: () => void }) {
  const { showToast } = useToast();
  const active = useRef(false);
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [openRequest, setOpenRequest] = useState(false);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Request | null>(null);
  const [decision, setDecision] = useState<Decision | ''>('');
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    void listBookCategoryRequests(admin).then(rows => {
      if (current) setRequests(rows);
    }, failure => {
      if (current) setError(failure instanceof Error ? failure.message : 'Try again.');
    });
    return () => { current = false; };
  }, [admin, version]);

  function refreshRequests() {
    setError('');
    setRequests(null);
    setVersion(n => n + 1);
  }

  async function change(operation: () => Promise<void>, success: string, close: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
      if (!active.current) return;
      close();
      refreshRequests();
      showToast(success);
    } catch (failure) {
      if (active.current) showToast(failure instanceof Error ? failure.message : 'Could not update the category request.', 'error');
    } finally {
      if (active.current) setBusy(false);
    }
  }

  function submitRequest() {
    if (!name.trim()) return;
    void change(() => requestBookCategory(name, reason), 'Category request submitted.', () => {
      setOpenRequest(false);
      setName('');
      setReason('');
    });
  }

  function saveDecision() {
    if (!review || !decision || (decision === 'reject' && !note.trim())) return;
    const approved = decision === 'approve';
    void change(() => reviewBookCategoryRequest(review.id, approved, note), approved ? 'Category approved.' : 'Request rejected.', () => {
      setReview(null);
      if (approved) onReviewed?.();
    });
  }

  const pending = requests?.filter(request => request.status === 'pending') ?? [];
  const decided = requests?.filter(request => request.status !== 'pending') ?? [];

  return (
    <section className={admin ? 'space-y-5' : 'mb-6 space-y-5 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6'}
      aria-label={admin ? 'Category approval queue' : 'Book category requests'}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-stone-800">{admin ? 'Category approval queue' : 'Book category requests'}</h2>
          <p className="mt-1 text-sm text-stone-600">{admin ? 'Review reader suggestions and see past decisions.'
            : 'Suggest a category for the catalog and track its review here.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} disabled={busy || (requests === null && !error)}
            onClick={refreshRequests}>Refresh requests</button>
          {!admin && <button type="button" className={primary} onClick={() => setOpenRequest(true)}>Request a book category</button>}
        </div>
      </header>

      <QueryNotice error={error} loading={requests === null} retry={refreshRequests} label="category requests" />
      {requests && (
        <div className={admin ? 'grid items-start gap-5 lg:grid-cols-2' : 'space-y-5'}>
          <RequestList title="Pending requests" requests={pending}
            empty={admin ? 'No pending category requests.' : 'You have no requests awaiting review.'}
            action={admin ? request => <button type="button" className={secondary} disabled={busy}
              aria-label={`Review ${request.label}`} onClick={() => { setReview(request); setDecision(''); setNote(''); }}>Review</button> : undefined} />
          <RequestList title="Decision history" requests={decided} empty="No category decisions yet." />
        </div>
      )}

      {openRequest && (
        <Modal label="Request a book category" onClose={() => { if (!busy) setOpenRequest(false); }} className={overlay}>
          <form className={dialogPanel} onClick={event => event.stopPropagation()}
            onSubmit={event => { event.preventDefault(); submitRequest(); }}>
            <h2 className="text-xl font-serif font-bold">Request a book category</h2>
            <p className="mt-2 text-sm text-stone-600">An administrator will review your suggestion before it can appear in the catalog.</p>
            <label className="mt-4 block text-sm font-medium">Category name
              <input className={field} data-dialog-initial-focus required maxLength={60} disabled={busy}
                value={name} onChange={event => setName(event.target.value)} />
            </label>
            <label className="mt-4 block text-sm font-medium">Reason (optional)
              <textarea className={field} rows={3} maxLength={500} disabled={busy}
                value={reason} onChange={event => setReason(event.target.value)} />
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={secondary} disabled={busy} onClick={() => setOpenRequest(false)}>Cancel</button>
              <button type="submit" className={primary} disabled={busy || !name.trim()}>{busy ? 'Submitting…' : 'Submit request'}</button>
            </div>
          </form>
        </Modal>
      )}

      {review && (
        <Modal label={`Review ${review.label}`} onClose={() => { if (!busy) setReview(null); }} className={overlay}>
          <form className={dialogPanel} onClick={event => event.stopPropagation()}
            onSubmit={event => { event.preventDefault(); saveDecision(); }}>
            <h2 className="text-xl font-serif font-bold">Review category request</h2>
            <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
              <p className="break-words font-semibold">{review.label}</p>
              {review.reason && <p className="mt-1 whitespace-pre-wrap break-words text-stone-600">{review.reason}</p>}
            </div>
            <div className="mt-4 text-sm font-medium">
              <label htmlFor="book-category-decision">Decision</label>
              <select id="book-category-decision" className={field} required disabled={busy} value={decision}
                onChange={event => setDecision(event.target.value as Decision | '')}>
                <option value="">Choose a decision</option>
                <option value="approve">Approve category</option>
                <option value="reject">Reject request</option>
              </select>
            </div>
            <label className="mt-4 block text-sm font-medium">
              {decision === 'reject' ? 'Reason shown to the reader (required)' : 'Note shown to the reader (optional)'}
              <textarea className={field} rows={3} required={decision === 'reject'} maxLength={500}
                disabled={busy} value={note} onChange={event => setNote(event.target.value)} />
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={secondary} disabled={busy} onClick={() => setReview(null)}>Cancel</button>
              <button type="submit" className={primary} disabled={busy || !decision || (decision === 'reject' && !note.trim())}>
                {busy ? 'Saving…' : 'Save decision'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
