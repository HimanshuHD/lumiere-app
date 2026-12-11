import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  listAdminModeratorRequests, ModeratorReviewError, reviewAdminModeratorRequest,
  type ModeratorRequestFilter, type ModeratorReviewCursor,
} from '@/app/admin-operations';
import { useAuth } from '@/features/auth';
import { Modal, QueryNotice } from '@/shared/ui';
import { Pagination } from './AdminPagination';
import { usePageCursor } from './usePageCursor';
import { useAdminRead } from './useAdminRead';

const pageSize = 25;
const control = 'min-h-11 rounded-lg border border-stone-200 bg-white px-3 text-sm hover:bg-stone-100 disabled:opacity-60';
const field = 'w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm';
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const requestFilters: Record<ModeratorRequestFilter, string> = {
  pending: 'Pending', history: 'All resolved', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled',
};
const roles = { user: 'Reader', catalog_moderator: 'Catalog moderator', admin: 'Administrator' } as const;
type RequestRow = Awaited<ReturnType<typeof listAdminModeratorRequests>>[number];
type ReviewResult = Awaited<ReturnType<typeof reviewAdminModeratorRequest>>;

function RequestDetails({ request }: { request: RequestRow }) {
  return (
    <>
      <p className="mt-1 break-words font-semibold">{request.display_name || request.email || 'Unnamed account'}</p>
      {request.display_name && request.email && <p className="break-words text-sm text-stone-600">{request.email}</p>}
      <p className="mt-1 text-sm text-stone-600">{roles[request.catalog_role]} · {requestFilters[request.status]}</p>
      {request.created_at && <p className="mt-1 text-xs text-stone-600">
        Submitted <time dateTime={request.created_at}>{dateTime.format(new Date(request.created_at))}</time>
      </p>}
      {request.reason && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{request.reason}</p>}
    </>
  );
}

function ReviewRequestDialog({ requestId, close, onReviewed }: {
  requestId: string; close: () => void; onReviewed: (result: ReviewResult) => void;
}) {
  const { user, refreshCatalogRole } = useAuth();
  const formId = useId();
  const read = useCallback(async () => (await listAdminModeratorRequests('pending', 1, undefined, requestId))[0] ?? null, [requestId]);
  const { data: request, error, loading, retry } = useAdminRead(read);
  const [decision, setDecision] = useState<'' | 'approved' | 'rejected'>('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Error>();
  const pending = useRef(false);
  const active = useRef(false);
  const editable = request?.status === 'pending' && Boolean(user && request.applicant_id !== user.id);
  const needsRefresh = failure instanceof ModeratorReviewError && ['40001', '42501', 'P0002'].includes(failure.code);
  const valid = editable && (decision === 'rejected' || (decision === 'approved' && request?.can_approve)) && !!reason.trim();

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function save() {
    if (!user || !request || !decision || !valid || needsRefresh || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure(undefined);
    try {
      const result = await reviewAdminModeratorRequest(user.id, requestId, decision, request.moderator_revision, reason.trim(), note.trim());
      if (active.current) onReviewed(result);
    } catch (cause) {
      if (!active.current) return;
      setFailure(cause instanceof Error ? cause : new Error('Could not confirm the decision. Try again.'));
      if (cause instanceof ModeratorReviewError && cause.code === '42501') void refreshCatalogRole();
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  return (
    <Modal label="Moderator request details" onClose={() => { if (!pending.current) close(); }}
      className="theme-scope fixed inset-0 z-[70] flex items-center justify-center p-4">
      <form className="max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5"
        onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); void save(); }}>
        <h2 className="text-xl font-serif font-bold">Moderator request details</h2>
        <QueryNotice label="request details" loading={loading} error={error} retry={retry} />
        {request === null && <p role="status" className="mt-3 text-sm text-stone-600">This request is no longer available.</p>}
        {request && (
          <>
            <RequestDetails request={request} />
            {request.resolved_at && <p className="mt-2 text-xs text-stone-600">
              Resolved <time dateTime={request.resolved_at}>{dateTime.format(new Date(request.resolved_at))}</time>
            </p>}
            {request.reviewer_id && <p className="mt-1 break-all text-xs text-stone-600">Reviewer · {request.reviewer_id}</p>}
            {request.decision_reason && <p className="mt-2 whitespace-pre-wrap break-words text-sm">
              <strong>Decision reason</strong> · {request.decision_reason}
            </p>}
            {request.internal_note && <p className="mt-2 whitespace-pre-wrap break-words text-sm">
              <strong>Internal note</strong> · {request.internal_note}
            </p>}
            {request.status === 'pending' && !editable
              && <p className="mt-3 text-sm text-stone-600">A different administrator must review this request.</p>}
            {editable && (
              <div className="mt-4 space-y-3">
                <label className="block text-sm font-medium" htmlFor={formId + '-decision'}>Decision</label>
                <select id={formId + '-decision'} className={field} disabled={saving || needsRefresh} value={decision}
                  onChange={event => { setDecision(event.target.value as typeof decision); setReason(''); }}>
                  <option value="">Choose a decision</option>
                  <option value="approved" disabled={!request.can_approve}>Approve and grant moderator access</option>
                  <option value="rejected">Reject request</option>
                </select>
                {!request.can_approve && <p className="text-sm text-stone-600">The applicant is currently ineligible for a grant.</p>}
                {decision && <>
                  <label className="block text-sm font-medium" htmlFor={formId + '-reason'}>
                    {decision === 'rejected' ? 'Reason shown to applicant (required)' : 'Decision reason (required)'}
                  </label>
                  <textarea id={formId + '-reason'} className={field} rows={3} required maxLength={500}
                    value={reason} disabled={saving || needsRefresh} onChange={event => setReason(event.target.value)} />
                  <label className="block text-sm font-medium" htmlFor={formId + '-note'}>Internal note (optional)</label>
                  <textarea id={formId + '-note'} aria-describedby={formId + '-note-help'} className={field} rows={2} maxLength={500}
                    value={note} disabled={saving || needsRefresh} onChange={event => setNote(event.target.value)} />
                  <p id={formId + '-note-help'} className="text-xs text-stone-600">Visible only to administrators.</p>
                </>}
              </div>
            )}
          </>
        )}
        {failure && <p role="alert" className="mt-3 text-sm text-red-800">{failure.message}</p>}
        {saving && <p role="status" className="mt-3 text-sm text-stone-600">Saving the decision…</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className={control} disabled={saving} onClick={close}>Close</button>
          {needsRefresh && <button type="button" className={control} onClick={() => { setFailure(undefined); retry(); }}>Refresh request</button>}
          {editable && <button type="submit" disabled={!valid || saving || needsRefresh}
            className="min-h-11 rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white disabled:opacity-60">Save decision</button>}
        </div>
      </form>
    </Modal>
  );
}

export function AdminModeratorRequests({ requestId, selectRequest, refreshUsers }: {
  requestId: string | null; selectRequest: (id: string | null) => void; refreshUsers: () => void;
}) {
  const filterId = useId();
  const [filter, setFilter] = useState<ModeratorRequestFilter>('pending');
  const [feedback, setFeedback] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const paging = usePageCursor<ModeratorReviewCursor>();
  const read = useCallback(() => listAdminModeratorRequests(filter, pageSize + 1, paging.cursor), [filter, paging.cursor]);
  const { data, error, loading, retry } = useAdminRead(read);
  const next = data && data.length > pageSize ? data[pageSize - 1] : null;

  function onReviewed(result: ReviewResult) {
    selectRequest(null);
    paging.reset();
    retry();
    refreshUsers();
    setFeedback(result.applied
      ? result.status === 'approved' ? 'Request approved and moderator access granted.' : 'Request rejected.'
      : `This request was already ${result.status}.`);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  return (
    <section aria-labelledby="moderator-requests-heading" className="space-y-4">
      <h2 ref={heading} tabIndex={-1} id="moderator-requests-heading" className="text-xl font-serif font-bold">Moderator requests</h2>
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div>
          <label htmlFor={filterId} className="text-sm font-medium">Request status</label>
          <select id={filterId} className={field + ' mt-1 block min-h-11'} value={filter}
            onChange={event => { setFilter(event.target.value as ModeratorRequestFilter); paging.reset(); }}>
            {Object.entries(requestFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <button type="button" className={control} onClick={retry} disabled={loading}>Refresh requests</button>
      </div>
      {feedback && <p role="status" className="text-sm text-stone-700">{feedback}</p>}
      <QueryNotice label="moderator requests" loading={loading} error={error} retry={retry} />
      {data?.length === 0 && <p role="status" className="rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">
        {filter === 'pending' ? 'No moderator requests are pending.' : 'No requests match this history filter.'}
      </p>}
      {!!data?.length && <ul aria-label="Moderator requests list" className="divide-y divide-[var(--app-border)] rounded-2xl border border-stone-200 bg-white">
        {data.slice(0, pageSize).map(request => (
          <li key={request.request_id} className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="min-w-0 flex-1 basis-56"><RequestDetails request={request} /></div>
            <button type="button" className={control} onClick={() => selectRequest(request.request_id)}>
              {request.status === 'pending' ? 'Review request' : 'View decision'}
            </button>
          </li>
        ))}
      </ul>}
      {(paging.page > 1 || next) && <Pagination name="Moderator request pages" page={paging.page} previous={paging.previous}
        next={next ? () => paging.next({ at: next.cursor_at, id: next.request_id }) : undefined} />}
      {requestId && <ReviewRequestDialog key={requestId} requestId={requestId} close={() => selectRequest(null)} onReviewed={onReviewed} />}
    </section>
  );
}
