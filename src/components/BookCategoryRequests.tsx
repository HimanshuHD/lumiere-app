import { useEffect, useState } from 'react';
import { listBookCategoryRequests, requestBookCategory, reviewBookCategoryRequest } from '@/app/document-operations';
import { Modal, useToast } from '@/shared/ui';

type Request = Awaited<ReturnType<typeof listBookCategoryRequests>>[number];
const field = 'w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800';
const button = 'rounded-lg border border-stone-200 px-3 py-2 text-sm hover:bg-stone-100 disabled:opacity-50';

export function BookCategoryRequests({ admin = false, onReviewed }: { admin?: boolean; onReviewed?: () => void }) {
  const { showToast } = useToast();
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Request | null>(null);
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let current = true;
    void listBookCategoryRequests(admin).then(rows => {
      if (current) setRequests(rows);
    }, failure => {
      if (current) setError(failure instanceof Error ? failure.message : 'Could not load category requests.');
    });
    return () => { current = false; };
  }, [admin, version]);

  function refreshRequests() {
    setError('');
    setRequests(null);
    setVersion(n => n + 1);
  }

  async function change(operation: () => Promise<void>, success: string) {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await operation();
      refreshRequests();
      if (admin) showToast(success);
      else setFeedback(success);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not update the category request.';
      if (admin) showToast(message, 'error');
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function decide(approved: boolean) {
    if (!review) return;
    const id = review.id;
    await change(async () => {
      await reviewBookCategoryRequest(id, approved, note);
      setReview(null);
      setNote('');
      if (approved) onReviewed?.();
    }, approved ? 'Category approved.' : 'Request rejected.');
  }

  const pending = requests?.filter(request => request.status === 'pending') ?? [];
  const decided = requests?.filter(request => request.status !== 'pending') ?? [];
  const groups = admin ? [
    { title: 'Pending requests', rows: pending, empty: 'No pending category requests.' },
    { title: 'Decision history', rows: decided, empty: 'No category decisions yet.' },
  ] : [{ title: null, rows: requests ?? [], empty: 'No category requests yet.' }];

  return (
    <section className="my-4 space-y-3" aria-label={admin ? 'Category approval queue' : 'Your category requests'}>
      {admin ? (
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-stone-800">Category approval queue</h2>
          <button type="button" className={button} disabled={busy || (requests === null && !error)}
            onClick={refreshRequests}>Refresh requests</button>
        </header>
      ) : <h3 className="font-semibold text-stone-800">Your category requests</h3>}
      {error && <p role="alert" className="text-sm text-red-700">{error}{' '}
        {!admin && <button type="button" className="underline" disabled={busy} onClick={refreshRequests}>Refresh requests</button>}
      </p>}
      {feedback && <p role="status" className="text-sm text-stone-700">{feedback}</p>}
      {!admin && (
        <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          void change(async () => {
            await requestBookCategory(name, reason);
            setName('');
            setReason('');
          }, 'Category request submitted.');
        }}>
          <label className="block text-sm">Category name
            <input className={field} required maxLength={60} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <label className="block text-sm">Reason (optional)
            <textarea className={field} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
          </label>
          <button className={button} disabled={busy || !name.trim()}>Submit request</button>
        </form>
      )}
      {requests === null && !error && <p role="status" className="text-sm">Loading requests…</p>}
      {requests && groups.map(({ title, rows, empty }) => (
        <div key={title ?? 'own-requests'} className="space-y-2">
          {title && <h3 className="font-semibold text-stone-800">{title}</h3>}
          {rows.length === 0 ? <p className="text-sm text-stone-600">{empty}</p> : (
            <ul className="divide-y divide-stone-200">
              {rows.map(request => (
                <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0 break-words">
                    <p><strong>{request.label}</strong> <span className="capitalize text-stone-600">· {request.status}</span></p>
                    {request.reason && <p className="text-stone-600">{request.reason}</p>}
                    {request.note && <p className="text-stone-600">{request.note}</p>}
                  </div>
                  {admin && request.status === 'pending' && <button type="button" className={button} disabled={busy}
                    aria-label={`Review ${request.label}`} onClick={() => { setReview(request); setNote(''); }}>
                    Review
                  </button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {review && (
        <Modal label={`Review ${review.label}`} onClose={() => { if (!busy) setReview(null); }}
          className="theme-scope w-[calc(100%-2rem)] max-w-md rounded-xl border border-stone-200 bg-white p-0">
          <div className="space-y-3 p-5" onClick={event => event.stopPropagation()}>
            <h2 className="break-words text-lg font-semibold">Review {review.label}</h2>
            <label className="block text-sm">Decision note (required to reject)
              <textarea className={field} disabled={busy} maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={() => void decide(true)}>Approve</button>
              <button className={button} disabled={busy || !note.trim()} onClick={() => void decide(false)}>Reject</button>
              <button className={button} disabled={busy} onClick={() => setReview(null)}>Cancel</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
