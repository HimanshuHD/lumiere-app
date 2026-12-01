import { useCallback, useEffect, useState } from 'react';
import { listCatalogEditionStates, setCatalogEditionState, type CatalogEditionState } from '@/app/document-operations';
import type { DocumentSummary } from '@/domain/document-summary';
import { Modal } from '@/shared/ui';

const labels = { active: 'Restore', unlisted: 'Unlist', blocked: 'Block' } as const;

export function CatalogModeration({ documents }: { documents: DocumentSummary[] }) {
  const [states, setStates] = useState<Awaited<ReturnType<typeof listCatalogEditionStates>>>(null);
  const [loadError, setLoadError] = useState('');
  const [identity, setIdentity] = useState('');
  const [decision, setDecision] = useState<CatalogEditionState | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setStates(await listCatalogEditionStates());
      setLoadError('');
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load catalog availability.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (loadError) return (
    <div role="alert" className="mb-5 rounded border border-red-200 p-4 text-sm text-red-800">
      <p>{loadError}</p>
      <button type="button" className="mt-1 underline" onClick={() => void load()}>Retry availability check</button>
    </div>
  );
  if (!states) return null;

  const options = new Map<string, string>();
  for (const document of documents) {
    if (document.source_identity) options.set(document.source_identity, document.title);
  }
  for (const entry of states) {
    if (entry.state !== 'active' && !options.has(entry.identity)) options.set(entry.identity, entry.identity);
  }
  const title = options.get(identity);
  const selected = states.find(entry => entry.identity === identity);
  const current = selected?.state ?? 'active';

  function open(state: CatalogEditionState) {
    setReason('');
    setError('');
    setDecision(state);
  }

  async function save() {
    if (!decision || !reason.trim() || saving) return;
    setSaving(true);
    try {
      await setCatalogEditionState(identity, current, decision, reason);
      setDecision(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update catalog availability.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-5 rounded-xl border border-stone-200 bg-white p-4">
      <h2 className="font-semibold">Edition availability</h2>
      <label className="mt-3 block text-sm" htmlFor="moderation-edition">Canonical edition</label>
      <select id="moderation-edition" className="mt-1 w-full rounded border p-2 text-sm" value={title ? identity : ''} onChange={event => setIdentity(event.target.value)}>
        <option value="">Select an edition</option>
        {[...options].map(([key, label]) => <option key={key} value={key}>{label} · {key}</option>)}
      </select>
      {title && (
        <div className="mt-3 space-y-2 text-sm">
          <p className="capitalize">{current}{selected?.reason ? ` · ${selected.reason}` : ''}</p>
          <div className="flex gap-3">
            {current === 'active' && <button type="button" className="underline" onClick={() => open('unlisted')}>Unlist</button>}
            {current !== 'blocked' && <button type="button" className="underline" onClick={() => open('blocked')}>Block</button>}
            {current !== 'active' && <button type="button" className="underline" onClick={() => open('active')}>Restore</button>}
          </div>
        </div>
      )}
      {decision && (
        <Modal onClose={() => { if (!saving) setDecision(null); }} label="Change catalog availability" className="theme-scope fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
          <form
            className="w-full max-w-lg rounded-xl bg-white p-6"
            onClick={event => event.stopPropagation()}
            onSubmit={event => { event.preventDefault(); void save(); }}
          >
            <h2 className="text-lg font-semibold">{labels[decision]} this edition?</h2>
            <p className="mt-2 break-all text-sm">{title}</p>
            <label className="mt-4 block text-sm" htmlFor="moderation-reason">Reason</label>
            <textarea id="moderation-reason" className="mt-1 w-full rounded border p-2" value={reason} maxLength={500} required disabled={saving} onChange={event => setReason(event.target.value)} />
            {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
            <div className="mt-4 flex justify-end gap-3">
              <button type="button" disabled={saving} onClick={() => setDecision(null)}>Cancel</button>
              <button type="submit" className="rounded bg-stone-900 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={saving || !reason.trim()}>{saving ? 'Saving…' : 'Confirm change'}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
