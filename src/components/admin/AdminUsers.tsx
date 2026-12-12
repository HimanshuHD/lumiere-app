import { useCallback, useRef, useState } from 'react';
import { ClipboardList, History, ShieldMinus, ShieldPlus } from 'lucide-react';
import { listAdminModeratorAccessHistory, listAdminWorkspaceUsers } from '@/app/admin-operations';
import type { CatalogRole } from '@/domain/auth';
import { Modal, QueryNotice, useToast } from '@/shared/ui';
import { AdminLayout } from './AdminLayout';
import { AdminTabs } from './AdminTabs';
import { AdminRowActions, type AdminRowAction } from './AdminRowActions';
import { useAdminRead } from './useAdminRead';
import { ModeratorAccessDialog } from './ModeratorAccessDialog';
import { AdminModeratorRequests } from './AdminModeratorRequests';
import { Pagination } from './AdminPagination';
import { usePageCursor } from './usePageCursor';

const views = [
  { id: 'accounts', label: 'Registered accounts' },
  { id: 'requests', label: 'Moderator requests' },
] as const;
type UsersSection = (typeof views)[number]['id'];
const tableHeading = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-stone-600';
const pageSize = 25;
type UserRow = Awaited<ReturnType<typeof listAdminWorkspaceUsers>>[number];
const roleNames: Record<CatalogRole, string> = {
  admin: 'Administrator', catalog_moderator: 'Catalog moderator', user: 'Reader',
};
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const control = 'min-h-11 rounded-lg app-action-secondary border px-3 text-sm disabled:opacity-60';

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
  const [section, setSection] = useState<UsersSection>('accounts');
  const [requestsOpened, setRequestsOpened] = useState(false);
  const openedFromAccount = useRef(false);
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

  function selectSection(next: UsersSection) {
    if (next === 'requests') setRequestsOpened(true);
    setSection(next);
  }

  function openRequest(id: string) {
    openedFromAccount.current = true;
    setDecision(null);
    setRequestToReview(id);
    selectSection('requests');
  }

  function selectRequest(id: string | null) {
    setRequestToReview(id);
    if (id === null && openedFromAccount.current) {
      openedFromAccount.current = false;
      requestAnimationFrame(() => document.getElementById('users-tab-requests')?.focus());
    }
  }

  return (
    <AdminLayout title="Users" description="Search registered accounts, manage moderator access, and review access requests.">
      <AdminTabs id="users" label="Users workspace" tabs={views} value={section} select={selectSection} />
      <section role="tabpanel" id="users-panel-requests" aria-labelledby="users-tab-requests" hidden={section !== 'requests'} tabIndex={0}>
        {requestsOpened && <AdminModeratorRequests requestId={requestToReview} selectRequest={selectRequest} refreshUsers={retry} />}
      </section>
      <section role="tabpanel" id="users-panel-accounts" aria-labelledby="users-tab-accounts" hidden={section !== 'accounts'} tabIndex={0}>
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
          <button type="submit" className="min-h-11 rounded-lg app-action-primary border px-4 text-sm font-semibold">Search</button>
          <button type="button" className={control} disabled={loading} onClick={retry}>Refresh users</button>
        </form>

        <QueryNotice label="users" loading={loading} error={error} retry={retry} />
        {data?.length === 0 && <p role="status" className="rounded-xl border border-stone-200 bg-white p-6 text-sm text-stone-600">No users match your filters.</p>}
        {!!data?.length && (
          <div className="rounded-xl border border-stone-200 bg-white">
            <table aria-label="Registered accounts" className="w-full table-fixed">
              <thead className="[clip-path:inset(0_round_11px_11px_0_0)]">
                <tr className="border-b border-stone-200 bg-stone-50">
                  <th scope="col" className={tableHeading}>Account</th>
                  <th scope="col" className={tableHeading + ' hidden w-44 md:table-cell'}>Role</th>
                  <th scope="col" className={tableHeading + ' hidden w-36 md:table-cell'}>Created</th>
                  <th scope="col" className="w-20 px-3 py-3 text-right text-xs font-medium uppercase tracking-wider text-stone-600 lg:w-[22rem]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.slice(0, pageSize).map(user => {
                  const name = user.display_name || user.email || 'Unnamed account';
                  const revision = user.moderator_revision;
                  const canChange = user.can_manage_moderator_access === true && user.catalog_role !== 'admin'
                    && revision !== null && Number.isSafeInteger(revision) && revision >= 0;
                  const grant = user.catalog_role === 'user';
                  const pendingRequest = user.pending_moderator_request_id;
                  const roleDetails = <>
                    <span className="inline-block rounded-md bg-stone-100 px-2 py-1">{roleNames[user.catalog_role]}</span>
                    {user.can_manage_moderator_access === false && <p className="mt-1 text-xs text-stone-600">Protected account</p>}
                  </>;
                  const actions: AdminRowAction[] = [];
                  if (pendingRequest) actions.push({
                    label: 'Review request', accessibleLabel: 'Review moderator request for ' + name, Icon: ClipboardList,
                    action: () => openRequest(pendingRequest),
                  });
                  if (canChange && (!grant || !pendingRequest)) actions.push({
                    label: grant ? 'Grant access' : 'Revoke access',
                    accessibleLabel: (grant ? 'Grant moderator access for ' : 'Revoke moderator access for ') + name,
                    Icon: grant ? ShieldPlus : ShieldMinus, action: () => setDecision({ user, revision, grant }),
                  });
                  actions.push({
                    label: 'Access history', accessibleLabel: 'Access history for ' + name, Icon: History,
                    action: () => setSelected(user),
                  });

                  return <tr key={user.user_id} className="border-b border-stone-100 last:border-0">
                    <th scope="row" className="px-4 py-3 text-left text-sm font-normal">
                      <p className="break-words font-semibold">{name}</p>
                      {user.display_name && <p className="break-words text-xs text-stone-600">{user.email || 'Email unavailable'}</p>}
                      <div className="mt-2 text-xs md:hidden">
                        {roleDetails}
                        <p className="mt-1 text-stone-600">Created <DateLabel value={user.created_at} format={date} /></p>
                      </div>
                    </th>
                    <td className="hidden px-4 py-3 text-sm md:table-cell">{roleDetails}</td>
                    <td className="hidden px-4 py-3 text-sm md:table-cell"><DateLabel value={user.created_at} format={date} /></td>
                    <td className="px-3 py-3 text-right"><AdminRowActions title={name} options={actions} /></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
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
      </section>
    </AdminLayout>
  );
}
