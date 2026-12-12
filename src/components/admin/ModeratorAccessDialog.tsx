import { useId, useLayoutEffect, useRef, useState } from 'react';
import { changeAdminModeratorAccess } from '@/app/admin-operations';
import { useAuth } from '@/features/auth';
import { Modal } from '@/shared/ui';

type Failure = Exclude<Extract<Awaited<ReturnType<typeof changeAdminModeratorAccess>>, string>, 'saved'>;
const messages: Record<Failure, string> = {
  stale: 'Moderator access changed while this dialog was open. Refresh the user and review their current role before trying again.',
  forbidden: 'This change is no longer allowed. Refresh the user and review their current access.',
  missing: 'This account is no longer available. Refresh the user list.',
  failed: 'The server did not confirm the change. Try again or refresh the user to check their current access.',
};

export function ModeratorAccessDialog({ target, revision, grant, close, refresh, onSaved, onPendingRequest }: {
  target: { id: string; name: string | null; email: string | null };
  revision: number;
  grant: boolean;
  close: () => void;
  refresh: () => void;
  onSaved: () => void;
  onPendingRequest: (id: string) => void;
}) {
  const { refreshCatalogRole } = useAuth();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const pending = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const needsRefresh = failure && failure !== 'failed';
  const action = grant ? 'Grant moderator access' : 'Revoke moderator access';

  async function save() {
    const submittedReason = reason.trim();
    if (!submittedReason || pending.current || needsRefresh) return;
    pending.current = true;
    setSaving(true);
    setFailure(undefined);
    const result = await changeAdminModeratorAccess(target.id, grant, revision, submittedReason).catch(() => 'failed' as const);
    pending.current = false;
    if (!active.current) return;
    setSaving(false);
    if (result === 'saved') {
      onSaved();
    } else if (typeof result === 'object') {
      onPendingRequest(result.pendingRequestId);
    } else {
      setFailure(result);
      if (result === 'forbidden') void refreshCatalogRole();
    }
  }

  return (
    <Modal label={action} onClose={() => { if (!pending.current) close(); }}
      className="theme-scope fixed inset-0 z-[70] flex items-center justify-center p-4">
      <form className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5"
        onClick={event => event.stopPropagation()}
        onSubmit={event => { event.preventDefault(); void save(); }}>
        <h2 className="text-xl font-serif font-bold">{action}</h2>
        <p className="mt-2 break-words font-semibold">{target.name || target.email || 'Unnamed account'}</p>
        {target.name && target.email && <p className="break-words text-sm text-stone-600">{target.email}</p>}
        <p className="mt-3 text-sm text-stone-600">Current role: {grant ? 'Reader' : 'Catalog moderator'}</p>
        <p className="mt-1 text-sm">
          {grant ? 'This account will be able to inspect the impact of deleting catalog editions.'
            : 'This account will lose access to catalog deletion-impact inspection and keep its reader access.'}
        </p>
        <label htmlFor={reasonId} className="mt-4 block text-sm font-medium">Reason (required)</label>
        <textarea id={reasonId} rows={3} maxLength={500} required disabled={saving || !!needsRefresh} value={reason}
          className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
          onChange={event => setReason(event.target.value)} />
        {failure && <p role="alert" className="mt-2 text-sm text-red-800">{messages[failure]}</p>}
        {saving && <p role="status" className="mt-2 text-sm text-stone-600">Saving moderator access…</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} className="min-h-11 rounded-lg border border-stone-200 px-4 text-sm"
            onClick={close}>Cancel</button>
          {failure && <button type="button" className="min-h-11 rounded-lg border border-stone-200 px-4 text-sm"
            onClick={refresh}>Refresh user</button>}
          {!needsRefresh && <button type="submit" disabled={saving || !reason.trim()}
            className="min-h-11 rounded-lg app-action-primary border px-4 text-sm font-semibold disabled:opacity-60">
            {grant ? 'Confirm grant' : 'Confirm revoke'}
          </button>}
        </div>
      </form>
    </Modal>
  );
}
