import { ArrowRight, BookOpen, Tags, Star, Users } from 'lucide-react';
import { countPendingModeratorRequests, getAdminWorkspaceSummary } from '@/app/admin-operations';
import { supabaseCatalogMaintenanceStore } from '@/app/document-operations';
import { QueryNotice } from '@/shared/ui';
import { AdminLayout, AdminLink } from './AdminLayout';
import { useAdminRead } from './useAdminRead';

const number = new Intl.NumberFormat();
function Count({ label, value, loading }: { label: string; value?: number | null; loading: boolean }) {
  return <div className="min-w-0 rounded-lg bg-stone-50 p-3">
    <dt className="text-xs text-stone-600">{label}</dt>
    <dd className="mt-1 break-words text-sm font-semibold tabular-nums">
      {value == null ? (loading ? 'Loading…' : 'Unavailable') : number.format(value)}
    </dd>
  </div>;
}

export function AdminDashboard() {
  const summary = useAdminRead(getAdminWorkspaceSummary);
  const requests = useAdminRead(countPendingModeratorRequests);
  const cleanup = useAdminRead(supabaseCatalogMaintenanceStore.getPendingCleanupCount);
  return (
    <AdminLayout title="Administration" description="Manage user access, the catalog, and Featured Picks." back="library">
      <div className="mb-4 flex justify-end">
        <button type="button" disabled={summary.loading || cleanup.loading || requests.loading}
          className="min-h-10 rounded-lg border border-stone-200 bg-white px-4 text-sm hover:bg-stone-100 disabled:opacity-60"
          onClick={() => { summary.retry(); cleanup.retry(); requests.retry(); }}>Refresh counts</button>
      </div>
      <QueryNotice error={summary.error} retry={summary.retry} label="dashboard counts" />
      <QueryNotice error={requests.error} retry={requests.retry} label="pending moderator requests" />
      <QueryNotice error={cleanup.error} retry={cleanup.retry} label="cleanup count" />
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="admin-users-card" className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5">
          <h2 id="admin-users-card" className="flex items-center gap-2 text-lg font-semibold">
            <Users aria-hidden="true" className="h-5 w-5 text-amber-700" /> Users
          </h2>
          <p className="mt-2 text-sm text-stone-600">Review moderator requests, manage access, and view user history.</p>
          <dl className="mb-5 mt-4 grid grid-cols-2 gap-2" aria-live="polite">
            <Count label="Registered users" value={summary.data?.registered_users} loading={summary.loading} />
            <Count label="Catalog moderators" value={summary.data?.catalog_moderators} loading={summary.loading} />
            <Count label="Pending moderator requests" value={requests.data} loading={requests.loading} />
          </dl>
          <AdminLink to="admin-users" className="mt-auto inline-flex min-h-10 items-center gap-2 self-start rounded-lg font-semibold text-amber-700 hover:underline">
            Open Users <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </AdminLink>
        </section>
        <section aria-labelledby="admin-catalog-card" className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5">
          <h2 id="admin-catalog-card" className="flex items-center gap-2 text-lg font-semibold">
            <BookOpen aria-hidden="true" className="h-5 w-5 text-amber-700" /> Catalog
          </h2>
          <p className="mt-2 text-sm text-stone-600">Manage edition availability and review pending storage cleanup.</p>
          <dl className="mb-5 mt-4 grid grid-cols-2 gap-2" aria-live="polite">
            <Count label="Catalog documents" value={summary.data?.canonical_catalog_documents} loading={summary.loading} />
            <Count label="Pending cleanup" value={cleanup.data} loading={cleanup.loading} />
            <Count label="Unlisted editions" value={summary.data?.unlisted_editions} loading={summary.loading} />
            <Count label="Blocked editions" value={summary.data?.blocked_editions} loading={summary.loading} />
          </dl>
          <AdminLink to="admin-catalog" className="mt-auto inline-flex min-h-10 items-center gap-2 self-start rounded-lg font-semibold text-amber-700 hover:underline">
            Open Catalog <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </AdminLink>
        </section>
        <section aria-labelledby="admin-featured-picks-card" className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5">
          <h2 id="admin-featured-picks-card" className="flex items-center gap-2 text-lg font-semibold">
            <Star aria-hidden="true" className="h-5 w-5 text-amber-700" /> Featured Picks
          </h2>
          <p className="mb-5 mt-2 text-sm text-stone-600">Choose the books featured on Discover and set their display order.</p>
          <AdminLink to="admin-featured-picks" className="mt-auto inline-flex min-h-10 items-center gap-2 self-start rounded-lg font-semibold text-amber-700 hover:underline">
            Open Featured Picks <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </AdminLink>
        </section>
        <section aria-labelledby="admin-categories-card" className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5">
          <h2 id="admin-categories-card" className="flex items-center gap-2 text-lg font-semibold">
            <Tags aria-hidden="true" className="h-5 w-5 text-amber-700" /> Categories
          </h2>
          <p className="mb-5 mt-2 text-sm text-stone-600">Manage book categories and review reader requests.</p>
          <AdminLink to="admin-categories" className="mt-auto inline-flex min-h-10 items-center gap-2 self-start rounded-lg font-semibold text-amber-700 hover:underline">
            Open Categories <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </AdminLink>
        </section>
      </div>
    </AdminLayout>
  );
}
