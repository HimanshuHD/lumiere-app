import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { changeAdminImportPolicy, ImportPolicyError, readAdminImportPolicy } from '@/app/document-operations';
import {
  importLimitFields, importLimitKeys, type ImportLimit, type ImportLimits,
  type ImportPolicyAction, type ImportPolicySnapshot, type ImportPolicyState,
} from '@/domain/catalog-import-policy';
import { QueryNotice, useToast } from '@/shared/ui';
import { AdminLayout } from './AdminLayout';

const actions: Record<ImportPolicyAction, string> = {
  save: 'Edit base limits', override: 'Set temporary override', end_override: 'End override',
  pause: 'Pause new downloads', resume: 'Resume new downloads',
};
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const number = new Intl.NumberFormat();
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800';
const secondary = 'app-action-secondary rounded-lg border px-4 py-2 text-sm font-medium';

function AuditValues({ state }: { state: ImportPolicyState }) {
  return <div>
    <p>{state.base.paused ? 'Downloads paused' : 'Downloads enabled'}</p>
    {state.override && <p>Override until {date.format(new Date(state.override.expires_at))}</p>}
    <dl className="mt-2 space-y-1">
      {importLimitKeys.map(key => <div key={key}>
        <dt className="inline">{importLimitFields[key]} </dt>
        <dd className="inline font-medium">{number.format(state.base[key])}
          {state.effective[key] !== state.base[key] && ` → ${number.format(state.effective[key])} effective`}
        </dd>
      </div>)}
    </dl>
  </div>;
}

export function CatalogImportControls() {
  const { showToast } = useToast();
  const [policy, setPolicy] = useState<ImportPolicySnapshot | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [action, setAction] = useState<ImportPolicyAction>('save');
  const [fields, setFields] = useState<Partial<Record<ImportLimit, string>>>({});
  const [minutes, setMinutes] = useState('15');
  const form = useRef<HTMLFormElement>(null);
  const request = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const cancelRefresh = useCallback(() => request.current?.abort(), []);
  const refresh = useCallback(async (reset: boolean) => {
    cancelRefresh();
    const controller = new AbortController();
    request.current = controller;
    setLoadError('');
    try {
      const snapshot = await readAdminImportPolicy(controller.signal);
      if (controller.signal.aborted) return;
      setPolicy(snapshot);
      if (reset) {
        setRevision(snapshot.revision);
        setAction('save');
        setFields({});
        form.current?.reset();
        setSaveError('');
        setStale(false);
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Import policy unavailable.');
    }
  }, [cancelRefresh]);
  useEffect(() => {
    void refresh(true);
    return cancelRefresh;
  }, [cancelRefresh, refresh]);
  useEffect(() => {
    if (!policy?.override || busy) return;
    const wait = Date.parse(policy.override.expires_at) - Date.parse(policy.as_of);
    const timeout = window.setTimeout(() => void refresh(false), Math.max(0, wait) + 100);
    return () => window.clearTimeout(timeout);
  }, [policy, busy, refresh]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || revision === null || saving.current) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) {
      setSaveError('Enter a reason for the change.');
      return;
    }
    const editsLimits = action === 'save' || action === 'override';
    const limits: Partial<ImportLimits> = {};
    if (editsLimits) {
      for (const key of importLimitKeys) {
        const value = fields[key];
        if (value && (action === 'override' || Number(value) !== policy.base[key])) limits[key] = Number(value);
      }
      if (Object.keys(limits).length === 0) {
        setSaveError('Enter at least one limit to change.');
        return;
      }
    }
    saving.current = true;
    setBusy(true);
    setSaveError('');
    try {
      await changeAdminImportPolicy(revision, action, reason, limits, action === 'override' ? Number(minutes) : undefined);
      showToast('Import policy updated.');
      await refresh(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not confirm the policy change.');
      setStale(error instanceof ImportPolicyError && error.code === 'PT409');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <AdminLayout title="Import Controls" description="Manage catalog import limits for this environment." back="admin-catalog"
    headerAction={<button type="button" className={secondary} onClick={() => void refresh(true)} disabled={busy}>Refresh policy</button>}>
    {loadError && <QueryNotice error={loadError} retry={() => void refresh(true)} label="import policy" />}
    {!policy && !loadError && <p role="status">Loading import policy…</p>}
    {policy && <div className="space-y-6">
      <section className="rounded-xl border border-stone-200 p-4 sm:p-6" aria-labelledby="current-import-policy">
        <h2 id="current-import-policy" className="text-lg font-semibold text-stone-800">Current policy</h2>
        <p className="mt-1 text-sm text-stone-600">{policy.base.paused ? 'New downloads are paused.' : 'New downloads are allowed.'} Shared editions can still be saved.</p>
        {policy.override && <p className="mt-1 text-sm text-stone-700">Temporary override ends <time dateTime={policy.override.expires_at}>{date.format(new Date(policy.override.expires_at))}</time>.</p>}
        <table className="mt-4 w-full table-fixed text-left text-xs sm:text-sm">
          <thead><tr className="border-b border-stone-200"><th scope="col" className="w-1/2 pb-2">Limit</th><th scope="col">Base</th><th scope="col">Effective</th></tr></thead>
          <tbody>{importLimitKeys.map(key => <tr key={key} className="border-b border-stone-200 last:border-0">
            <th scope="row" className="py-2 pr-2 font-medium">{importLimitFields[key]}</th>
            <td className="break-words tabular-nums">{number.format(policy.base[key])}</td>
            <td className="break-words font-medium tabular-nums">{number.format(policy.effective[key])}</td>
          </tr>)}</tbody>
        </table>
      </section>

      <section className="rounded-xl border border-stone-200 p-4 sm:p-6" aria-labelledby="change-import-policy">
        <h2 id="change-import-policy" className="mb-4 text-lg font-semibold text-stone-800">Change policy</h2>
        <form ref={form} onSubmit={event => void save(event)}>
          <fieldset disabled={busy || Boolean(loadError)} className="space-y-4">
            <div className="max-w-sm space-y-1">
              <label htmlFor="import-policy-action" className="block text-sm font-medium">Action</label>
              <select id="import-policy-action" className={inputClass} value={action} onChange={event => {
                setAction(event.target.value as ImportPolicyAction);
                setFields({});
                setSaveError('');
              }}>
                <option value="save">{actions.save}</option><option value="override">{actions.override}</option>
                {policy.override && <option value="end_override">{actions.end_override}</option>}
                <option value={policy.base.paused ? 'resume' : 'pause'}>{policy.base.paused ? actions.resume : actions.pause}</option>
              </select>
            </div>
            {(action === 'save' || action === 'override') && <div className="grid gap-3 sm:grid-cols-2">
              {importLimitKeys.map(key => <label key={key} className="space-y-1 text-sm font-medium">{importLimitFields[key]}
                <input className={inputClass} type="number" min={1} step={1}
                  placeholder={action === 'override' ? String(policy.base[key]) : undefined}
                  value={fields[key] ?? (action === 'save' ? String(policy.base[key]) : '')}
                  required={action === 'save'}
                  onChange={event => setFields(current => ({ ...current, [key]: event.target.value }))} />
              </label>)}
            </div>}
            {action === 'override' && <>
              <p className="text-sm text-stone-600">Enter the limits to override. Blank fields use the base policy.</p>
              <label className="block max-w-xs space-y-1 text-sm font-medium">Duration in minutes
                <input className={inputClass} type="number" min={1} max={10080} step={1} required
                  value={minutes} onChange={event => setMinutes(event.target.value)} />
              </label>
            </>}
            <div className="space-y-1">
              <label htmlFor="import-policy-reason" className="block text-sm font-medium">Reason</label>
              <textarea id="import-policy-reason" name="reason" className={inputClass} required maxLength={500} rows={2} />
            </div>
            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            <button type="submit" className={secondary} disabled={stale}>
              {busy ? 'Saving…' : 'Save policy change'}
            </button>
          </fieldset>
        </form>
      </section>

      <section className="rounded-xl border border-stone-200 p-4 sm:p-6" aria-labelledby="import-policy-history">
        <h2 id="import-policy-history" className="text-lg font-semibold text-stone-800">Recent policy changes</h2>
        {policy.audit.length === 0 && <p className="mt-2 text-sm text-stone-600">No policy changes recorded.</p>}
        <ul className="mt-2 divide-y divide-stone-200">
          {policy.audit.map(entry => <li key={entry.revision} className="py-3 text-sm">
            <p className="font-medium">{actions[entry.action]} · <time dateTime={entry.changed_at}>{date.format(new Date(entry.changed_at))}</time></p>
            <p className="break-all text-xs text-stone-600">Administrator {entry.actor}</p>
            <p className="mt-1 break-words">{entry.reason}</p>
            <details className="mt-2">
              <summary className="cursor-pointer underline">Before and after</summary>
              <div className="mt-2 grid gap-4 text-xs sm:grid-cols-2">
                <div><h3 className="font-semibold">Before</h3><AuditValues state={entry.before_policy} /></div>
                <div><h3 className="font-semibold">After</h3><AuditValues state={entry.after_policy} /></div>
              </div>
            </details>
          </li>)}
        </ul>
      </section>
    </div>}
  </AdminLayout>;
}
