import { useCallback, useState } from 'react';
import { History, ShieldMinus, ShieldPlus } from 'lucide-react';
import { listAdminModeratorAccessHistory, listAdminWorkspaceUsers } from '@/app/admin-operations';
import type { CatalogRole } from '@/domain/auth';
import { Modal, QueryNotice, useToast } from '@/shared/ui';
import { AdminLayout } from './AdminLayout';
import { useAdminRead } from './useAdminRead';
import { ModeratorAccessDialog } from './ModeratorAccessDialog';
import { AdminModeratorRequests } from './AdminModeratorRequests';
import { Pagination } from './AdminPagination';
import { usePageCursor } from './usePageCursor';

const pageSize = 25;
type UserRow = Awaited<ReturnType<typeof listAdminWorkspaceUsers>>[number];
const roleNames: Record<CatalogRole, string> = {
  admin: 'Administrator', catalog_moderator: 'Catalog moderator', user: 'Reader',
};
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const control = 'min-h-11 rounded-lg border border-stone-200 bg-white px-3 text-sm hover:bg-stone-100 disabled:opacity-60';

function DateLabel({ value, format }: { value: string | null; format: Intl.DateTimeFormat }) {
  const timestamp = value ? new Date(value) : null;
  return timestamp && !Number.isNaN(timestamp.getTime())
    ? <time dateTime={timestamp.toISOString()}>{format.format(timestamp)}</time>
    : <span>Date unavailable</span>;
}

function AccessHistory({ user, close }: { user: UserRow; close: () => void }) {
  const { cursor, page, previous, next } = usePageCursor<number>();
  const read = useCallback(() => listAdminModeratorAccessHistory(user.user_id, cursor, pageSize + 1),
    [user.user_id, cursor]);
  const { data, loading, error, retry } = useAdminRead(read);
  const nextCursor = data && data.length > pageSize ? data[pageSize - 1].revision : null;
  return (
    <Modal label="Moderator access history" onClose={close}
      className="theme-scope fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5"
        onClick={event => event.stopPropagation()}>
        <h2 className="text-xl font-serif font-bold">Moderator access history</h2>
        <p className="mt-1 break-words text-sm text-stone-600">{user.display_name || user.email || 'Unnamed account'}</p>
        <QueryNotice label="access history" loading={loading} error={error} retry={retry} />
        {data?.length === 0 && <p role="status" className="my-4 text-sm text-stone-600">No moderator access changes have been recorded.</p>}
        {!!data?.length && <ol className="mt-4 divide-y divide-[var(--app-border)]">
          {data.slice(0, pageSize).map(event => <li key={event.operation_id} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold">{event.enabled ? 'Moderator access granted' : 'Moderator access revoked'}</p>
              <p className="text-xs text-stone-600"><DateLabel value={event.changed_at} format={dateTime} /></p>
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words">{event.reason}</p>
            <p className="mt-1 break-all text-xs text-stone-600">Revision {event.revision} · By {event.actor_id}</p>
          </li>)}
        </ol>}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Pagination name="Access history pages" page={page} previous={previous}
            next={nextCursor != null ? () => next(nextCursor) : undefined} />
          <button type="button" onClick={close} className={control}>Close</button>
        </div>
      </div>
    </Modal>
  );
}

export function AdminUsers() {
  const [section, setSection] = useState<'accounts' | 'requests'>('accounts');
  const [requestToReview, setRequestToReview] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<CatalogRole | ''>('');
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [decision, setDecision] = useState<{ user: UserRow; revision: number; grant: boolean } | null>(null);
  const { showToast } = useToast();
  const paging = usePageCursor<string>();
  const read = useCallback(() => listAdminWorkspaceUsers(search, role, paging.cursor, pageSize + 1),
    [search, role, paging.cursor]);
  const { data, loading, error, retry } = useAdminRead(read);
  const nextCursor = data && data.length > pageSize ? data[pageSize - 1].user_id : null;

  function openRequest(id: string) {
    setDecision(null);
    setRequestToReview(id);
    setSection('requests');
  }

  return (
    <AdminLayout title="Users" description="Search registered accounts, manage moderator access, and review access requests.">
      <nav aria-label="Users workspace" className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={control} aria-pressed={section === 'accounts'}
          onClick={() => setSection('accounts')}>Registered accounts</button>
        <button type="button" className={control} aria-pressed={section === 'requests'}
          onClick={() => setSection('requests')}>Moderator requests</button>
      </nav>
      {section === 'requests' && <AdminModeratorRequests
        requestId={requestToReview} selectRequest={setRequestToReview} refreshUsers={retry} />}
      <div hidden={section !== 'accounts'}>
        <form aria-label="Find users" className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-stone-200 bg-white p-4"
          onSubmit={event => {
            event.preventDefault();
            setSearch(searchInput.trim());
            paging.reset();
          }}>
          <label className="min-w-0 flex-[2_1_15rem] text-sm font-medium">
            Name or email
            <input type="search" value={searchInput} maxLength={100} onChange={event => setSearchInput(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-lg border border-stone-200 bg-white px-3"
              placeholder="Search by name or email" />
          </label>
          <label className="min-w-0 flex-[1_1_10rem] text-sm font-medium">
            Role
            <select value={role} onChange={event => { setRole(event.target.value as CatalogRole | ''); paging.reset(); }}
              className="mt-1 block min-h-11 w-full rounded-lg border border-stone-200 bg-white px-3">
              <option value="">All roles</option>
              {Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="submit" className="min-h-11 rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800">Search</button>
          <button type="button" className={control} disabled={loading} onClick={retry}>Refresh users</button>
        </form>

        <QueryNotice label="users" loading={loading} error={error} retry={retry} />
        {data?.length === 0 && <p role="status" className="rounded-xl border border-stone-200 bg-white p-6 text-sm text-stone-600">No users match your filters.</p>}
        {!!data?.length && (
          <ul aria-label="Registered accounts" className="divide-y divide-[var(--app-border)] rounded-2xl border border-stone-200 bg-white">
            {data.slice(0, pageSize).map(user => {
              const name = user.display_name || user.email || 'Unnamed account';
              const revision = user.moderator_revision;
              const canChange = user.can_manage_moderator_access === true && user.catalog_role !== 'admin'
                && revision !== null && Number.isSafeInteger(revision) && revision >= 0;
              const grant = user.catalog_role === 'user';
              const pendingRequest = user.pending_moderator_request_id;
              const action = grant ? 'Grant moderator access' : 'Revoke moderator access';
              const Icon = grant ? ShieldPlus : ShieldMinus;
              return <li key={user.user_id} className="grid items-start gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{name}</p>
                  {user.display_name && <p className="break-words text-sm text-stone-600">{user.email || 'Email unavailable'}</p>}
                </div>
                <div className="text-sm">
                  <span className="inline-block rounded-md bg-stone-100 px-2 py-1">{roleNames[user.catalog_role]}</span>
                  {user.can_manage_moderator_access === false && <p className="mt-1 text-xs text-stone-600">Protected account</p>}
                </div>
                <div className="text-sm">
                  <p className="text-xs text-stone-600">Created</p>
                  <DateLabel value={user.created_at} format={date} />
                </div>
                <div className="flex flex-wrap gap-2 sm:col-span-3 lg:col-span-1">
                  {pendingRequest && <button type="button" className={control + ' inline-flex items-center gap-2'}
                    aria-label={'Review moderator request for ' + name} onClick={() => openRequest(pendingRequest)}>
                    Review request
                  </button>}
                  {canChange && (!grant || !pendingRequest) && <button type="button" className={control + ' inline-flex items-center gap-2'}
                    aria-label={action + ' for ' + name}
                    onClick={() => setDecision({ user, revision, grant })}>
                    <Icon aria-hidden="true" className="h-4 w-4" /> {action}
                  </button>}
                  <button type="button" className={control + ' inline-flex items-center gap-2'}
                    aria-label={'Access history for ' + name} onClick={() => setSelected(user)}>
                    <History aria-hidden="true" className="h-4 w-4" /> Access history
                  </button>
                </div>
              </li>;
            })}
          </ul>
        )}
        <Pagination name="User pages" page={paging.page} previous={paging.previous}
          next={nextCursor ? () => paging.next(nextCursor) : undefined} />
        {decision && <ModeratorAccessDialog
          target={{ id: decision.user.user_id, name: decision.user.display_name, email: decision.user.email }}
          grant={decision.grant} revision={decision.revision} close={() => setDecision(null)} onPendingRequest={openRequest}
          refresh={() => { setDecision(null); retry(); }}
          onSaved={() => {
            setDecision(null);
            retry();
            setSelected(decision.user);
            showToast(decision.grant ? 'Moderator access granted.' : 'Moderator access revoked.');
          }} />}
        {selected && <AccessHistory user={selected} close={() => setSelected(null)} />}
      </div>
    </AdminLayout>
  );
}
