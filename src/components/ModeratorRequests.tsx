import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  cancelModeratorRequest, getModeratorRequestAvailability, listMyModeratorRequests, submitModeratorRequest,
  type ModeratorRequestCursor, type ModeratorRequestStatus,
} from '@/app/moderator-requests';
import { useAuth } from '@/features/auth';
import { Modal, QueryNotice } from '@/shared/ui';

const pageSize = 25;
const control = 'min-h-11 rounded-lg border border-stone-200 px-3 text-sm hover:bg-stone-100 disabled:opacity-60';
const primary = 'min-h-11 rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white disabled:opacity-60';
const statusLabels: Record<ModeratorRequestStatus, string> = {
  pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled',
};
const statusStyles: Record<ModeratorRequestStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-green-100 text-green-900',
  rejected: 'bg-red-100 text-red-900',
  cancelled: 'bg-stone-100 text-stone-700',
};
type Action = { kind: 'submit' } | { kind: 'cancel'; requestId: string };
type RequestPage = {
  availability: Awaited<ReturnType<typeof getModeratorRequestAvailability>>;
  requests: Awaited<ReturnType<typeof listMyModeratorRequests>>;
};

function dateLabel(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function ModeratorRequestDialog({ accountId, action, close, onSaved, refresh }: {
  accountId: string; action: Action; close: () => void; onSaved: (status: ModeratorRequestStatus) => void; refresh: () => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const pending = useRef(false);
  const active = useRef(false);
  const submission = useRef<{ reason: string; id: string }>();
  const submit = action.kind === 'submit';
  const title = submit ? 'Request moderator access' : 'Cancel moderator request';
  const reasonLength = [...reason.trim()].length;
  const valid = !submit || (reasonLength >= 20 && reasonLength <= 500);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function save() {
    if (!valid || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure('');
    try {
      let status: ModeratorRequestStatus;
      if (action.kind === 'submit') {
        const text = reason.trim();
        if (submission.current?.reason !== text) submission.current = { reason: text, id: crypto.randomUUID() };
        status = await submitModeratorRequest(accountId, submission.current.id, text);
      } else {
        status = await cancelModeratorRequest(accountId, action.requestId);
      }
      if (active.current) onSaved(status);
    } catch (error) {
      if (active.current) setFailure(error instanceof Error ? error.message : 'Could not save your request. Try again.');
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  return (
    <Modal label={title} onClose={() => { if (!pending.current) close(); }}
      className="theme-scope fixed inset-0 z-[70] flex items-center justify-center p-4">
      <form className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5"
        onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); void save(); }}>
        <h2 className="text-xl font-serif font-bold text-stone-800">{title}</h2>
        <p className="mt-2 text-sm text-stone-600">
          {submit ? 'Catalog moderators can inspect how deleting a catalog edition would affect readers. An administrator must approve your request.'
            : 'This withdraws your application and keeps its history. It still counts toward your submission limit.'}
        </p>
        {submit && (
          <div className="mt-4">
            <label htmlFor={reasonId} className="block text-sm font-medium">Reason (required)</label>
            <textarea id={reasonId} rows={4} required maxLength={1000} disabled={saving} value={reason}
              aria-describedby={reasonId + '-help'} className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
              onChange={event => setReason(event.target.value)} />
            <p id={reasonId + '-help'} className="text-xs text-stone-600">20–500 characters. {reasonLength} entered.</p>
          </div>
        )}
        {failure && <p role="alert" className="mt-2 text-sm text-red-800">{failure}</p>}
        {saving && <p role="status" className="mt-2 text-sm text-stone-600">Saving your request…</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} className={control} onClick={close}>{submit ? 'Close' : 'Keep request'}</button>
          {failure && <button type="button" className={control} onClick={() => { refresh(); close(); }}>Refresh request status</button>}
          <button type="submit" disabled={saving || !valid} className={primary}>{submit ? 'Submit request' : 'Confirm cancellation'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ModeratorRequests({ accountId }: { accountId: string }) {
  const { catalogRole, refreshCatalogRole } = useAuth();
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [cursors, setCursors] = useState<ModeratorRequestCursor[]>([]);
  const cursor = cursors[cursors.length - 1];
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number; cursor?: ModeratorRequestCursor; data?: RequestPage; error?: string }>();
  const [action, setAction] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([getModeratorRequestAvailability(signal), listMyModeratorRequests(pageSize + 1, cursor, signal)])
      .then(([availability, requests]) => {
        if (!signal.aborted) setResult({ version, cursor, data: { availability, requests } });
      }, () => {
        if (!signal.aborted) setResult({ version, cursor, error: 'Try refreshing your request status.' });
      });
    return () => controller.abort();
  }, [cursor, version]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible') setVersion(current => current + 1);
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  function refresh() {
    setCursors([]);
    setVersion(current => current + 1);
    void refreshCatalogRole();
  }

  function onSaved(status: ModeratorRequestStatus) {
    setAction(null);
    setFeedback(status === 'pending' ? 'Moderator request submitted.' : `Moderator request is ${status}.`);
    refresh();
    // The action that opened the dialog may disappear when the refreshed status arrives.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  const current = result?.version === version && result.cursor === cursor ? result : undefined;
  const data = current?.data;
  const availability = data?.availability;
  const requests = data?.requests ?? [];
  const hasMore = requests.length > pageSize;
  const pendingId = availability?.pendingId ?? requests.find(request => request.status === 'pending')?.id;
  const currentAccess = catalogRole === 'admin' ? 'Administrator'
    : catalogRole === 'catalog_moderator' ? 'Catalog moderator'
    : catalogRole === 'user' ? 'Reader' : null;

  return (
    <section className="mb-6 space-y-3 rounded-2xl border border-stone-200 bg-white p-6" aria-labelledby={headingId}>
      <h2 ref={heading} id={headingId} tabIndex={-1} className="font-semibold text-stone-800">Moderator access</h2>
      {currentAccess && <p className="text-sm text-stone-600">Current access · {currentAccess}</p>}
      {feedback && <p role="status" className="text-sm text-stone-700">{feedback}</p>}
      <QueryNotice label="moderator requests" error={current?.error} loading={!current} retry={refresh} />
      {data && availability && (
        <>
          {availability.availability === 'eligible' && catalogRole === 'user'
            && <button type="button" className={primary} onClick={() => setAction({ kind: 'submit' })}>Request moderator access</button>}
          {pendingId && <button type="button" className={control}
            onClick={() => setAction({ kind: 'cancel', requestId: pendingId })}>Cancel pending request</button>}
          {availability.nextEligibleAt && (
            <p className="break-words text-sm text-stone-600">
              {availability.availability === 'cooldown' ? 'Your request cooldown is active.' : 'You’ve reached the application limit.'}
              {' '}You can apply again on <time dateTime={availability.nextEligibleAt}>{dateLabel(availability.nextEligibleAt)}</time>.
            </p>
          )}
          {availability.availability === 'ineligible' && catalogRole === 'user'
            && <p className="text-sm text-stone-600">Your account is currently ineligible to apply.</p>}
          <h3 className="pt-2 text-sm font-semibold text-stone-800">Request history</h3>
          {requests.length === 0 && <p className="text-sm text-stone-600">{cursor ? 'No moderator requests on this page.' : 'No moderator requests yet.'}</p>}
          <ul className="divide-y divide-[var(--app-border)]">
            {requests.slice(0, pageSize).map(request => (
              <li key={request.id} className="min-w-0 space-y-1 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-1 text-xs font-medium ${statusStyles[request.status]}`}>
                    {statusLabels[request.status]}
                  </span>
                  <time dateTime={request.createdAt} className="text-xs text-stone-600">{dateLabel(request.createdAt)}</time>
                </div>
                <p className="whitespace-pre-wrap break-words">{request.reason}</p>
                {request.resolvedAt && <p className="text-xs text-stone-600">
                  Resolved <time dateTime={request.resolvedAt}>{dateLabel(request.resolvedAt)}</time>
                </p>}
                {request.rejectionReason && <p className="whitespace-pre-wrap break-words text-stone-600">
                  <span className="font-medium">Rejection reason</span> · {request.rejectionReason}
                </p>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            {(cursor || hasMore) && (
              <nav aria-label="Moderator request history pages" className="flex flex-wrap items-center gap-2">
                <button type="button" className={control} disabled={!cursor}
                  onClick={() => setCursors(current => current.slice(0, -1))}>Previous</button>
                <span className="text-sm text-stone-600" role="status">Page {cursors.length + 1}</span>
                <button type="button" className={control} disabled={!hasMore} onClick={() => {
                  const last = requests[pageSize - 1];
                  setCursors(current => [...current, { createdAt: last.createdAt, id: last.id }]);
                }}>Next</button>
              </nav>
            )}
            <button type="button" className={control} onClick={refresh}>Refresh request status</button>
          </div>
        </>
      )}
      {action && <ModeratorRequestDialog accountId={accountId} action={action} close={() => setAction(null)} onSaved={onSaved} refresh={refresh} />}
    </section>
  );
}
