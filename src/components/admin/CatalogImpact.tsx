import { useCallback, useEffect, useState } from 'react';
import { inspectCatalogDeletionImpact } from '@/app/document-operations';
import { useCatalogDocuments } from '@/hooks/useData';
import { Modal, QueryNotice } from '@/shared/ui';
import { AdminLayout } from './AdminLayout';
import { useAdminRead } from './useAdminRead';

function CatalogImpactDetails({ id, title, close }: { id: string; title: string; close: () => void }) {
  const read = useCallback(() => inspectCatalogDeletionImpact(id), [id]);
  const { data: impact, loading, error, retry } = useAdminRead(read, true);
  return <Modal label="Deletion impact" onClose={close}
    className="theme-scope fixed inset-0 z-[70] flex items-center justify-center p-4">
    <div className="w-full max-w-lg rounded-2xl bg-white p-5" onClick={event => event.stopPropagation()}>
      <h2 className="text-xl font-serif font-bold">Deletion impact</h2>
      <p className="mt-1 break-words text-sm text-stone-600">{title}</p>
      <QueryNotice label="deletion impact" error={error} loading={loading} retry={retry} />
      {impact && <ul className="my-4 space-y-2 text-sm">
        <li>{impact.bookmarkUsers} users with bookmarks</li>
        <li>{impact.readingUsers} users with reading progress</li>
        <li>{impact.readingListUsers} users with Read Later entries</li>
      </ul>}
      <button type="button" className="mt-4 min-h-10 rounded-lg border border-stone-200 px-4 text-sm" onClick={close}>Close</button>
    </div>
  </Modal>;
}

export function CatalogImpact() {
  const { data, loading, error, refetch } = useCatalogDocuments(false);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let active = true;
    void refetch().then(() => { if (active) setChecked(true); });
    return () => { active = false; };
  }, [refetch]);
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<{ id: string; title: string }>();
  const term = search.trim().toLowerCase();
  const pending = !checked || loading;
  const matches = pending || error ? [] : data.filter(book => book.title.toLowerCase().includes(term) || book.author.toLowerCase().includes(term));
  return <AdminLayout title="Catalog management" description="Inspect how deleting a catalog edition would affect readers." back="library">
    <label className="block max-w-lg text-sm font-medium">
      Search catalog by title or author
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        className="mt-1 block min-h-11 w-full rounded-lg border border-stone-200 bg-white px-3" />
    </label>
    <QueryNotice loading={pending} error={checked ? error : null} retry={refetch} label="catalog documents" />
    {!pending && !error && !matches.length && <p role="status" className="mt-4 text-sm text-stone-600">No catalog editions found.</p>}
    {!!matches.length && <ul className="mt-4 divide-y divide-[var(--app-border)] rounded-xl border border-stone-200 bg-white">
      {matches.map(book => <li key={book.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="min-w-0">
          <p className="break-words font-semibold">{book.title}</p>
          <p className="break-words text-sm text-stone-600">{book.author}</p>
        </div>
        <button type="button" className="min-h-10 rounded-lg border border-stone-200 px-3 text-sm hover:bg-stone-100"
          aria-label={'Inspect deletion impact for ' + book.title} onClick={() => setTarget(book)}>Inspect deletion impact</button>
      </li>)}
    </ul>}
    {target && <CatalogImpactDetails key={target.id} id={target.id} title={target.title} close={() => setTarget(undefined)} />}
  </AdminLayout>;
}
