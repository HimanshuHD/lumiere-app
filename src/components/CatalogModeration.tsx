import { useState } from 'react';
import { setCatalogEditionState, type CatalogEditionState } from '@/app/document-operations';
import { Modal } from '@/shared/ui';

const labels = { active: 'Restore', unlisted: 'Unlist', blocked: 'Block' } as const;

export interface CatalogModerationDecision {
  identity: string;
  title: string;
  current: CatalogEditionState;
  next: CatalogEditionState;
}

export function CatalogModerationActions({ current, onChoose }: {
  current: CatalogEditionState;
  onChoose: (state: CatalogEditionState) => void;
}) {
  const actions: CatalogEditionState[] = current === 'active' ? ['unlisted', 'blocked']
    : current === 'unlisted' ? ['blocked', 'active'] : ['active'];

  return actions.map(state => (
    <button
      key={state}
      type="button"
      className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
      onClick={() => onChoose(state)}
    >
      {labels[state]}
    </button>
  ));
}

export function CatalogModerationDialog({ decision, onClose, onSaved }: {
  decision: CatalogModerationDecision;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    const submittedReason = reason.trim();
    if (!submittedReason || saving) return;
    setSaving(true);
    setError('');
    try {
      await setCatalogEditionState(decision.identity, decision.current, decision.next, submittedReason);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update catalog availability.');
      setSaving(false);
    }
  }

  return (
    <Modal onClose={() => { if (!saving) onClose(); }} label="Change catalog availability" className="theme-scope fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
      <form
        className="w-full max-w-lg rounded-xl bg-white p-6"
        onClick={event => event.stopPropagation()}
        onSubmit={event => { event.preventDefault(); void save(); }}
      >
        <h2 className="text-lg font-semibold">{labels[decision.next]} this edition?</h2>
        <p className="mt-2 break-all text-sm">{decision.title}</p>
        <label className="mt-4 block text-sm" htmlFor="moderation-reason">Reason</label>
        <textarea id="moderation-reason" className="mt-1 w-full rounded border p-2" value={reason} maxLength={500} required disabled={saving} onChange={event => setReason(event.target.value)} />
        {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
        <div className="mt-4 flex justify-end gap-3">
          <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="rounded bg-stone-900 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={saving || !reason.trim()}>{saving ? 'Saving…' : 'Confirm change'}</button>
        </div>
      </form>
    </Modal>
  );
}
