import { useEffect, useRef, useState } from 'react';
import { FeaturedPicksPublishError, listFeaturedPickOptions, saveFeaturedPicks } from '@/app/document-operations';
import { BookCoverImage } from '@/components/DocumentCover';
import { useDocumentStorageUrl } from '@/hooks/useDocumentStorageUrl';
import { QueryNotice, useToast } from '@/shared/ui';
import { AdminLayout } from './admin/AdminLayout';

type Option = Awaited<ReturnType<typeof listFeaturedPickOptions>>[number];
const minimum = 5;
const maximum = 20;
const action = 'min-h-10 rounded-lg border border-stone-200 px-3 text-sm hover:bg-stone-100 disabled:opacity-50';
const rowAction = 'min-h-10 rounded-lg border border-stone-200 px-1 text-xs hover:bg-stone-100 disabled:opacity-50 sm:px-2';

function PickBook({ book }: { book: Option }) {
  const { url } = useDocumentStorageUrl(book.coverStoragePath, book.coverUrl, book.eligible);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <BookCoverImage url={url} title={book.title} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded object-cover" />
      <div className="min-w-0 break-words">
        <p className="font-medium text-stone-800">{book.title}</p>
        {book.author && <p className="text-sm text-stone-600">{book.author}</p>}
      </div>
    </div>
  );
}

export function FeaturedPicksAdmin() {
  const { showToast } = useToast();
  const [options, setOptions] = useState<Option[]>([]);
  const [original, setOriginal] = useState<string[]>([]);
  const [picks, setPicks] = useState<Option[]>([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [readError, setReadError] = useState('');
  const [stale, setStale] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [replacement, setReplacement] = useState<Option | null>(null);
  const loadedVersion = useRef(-1);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    void listFeaturedPickOptions(query).then(rows => {
      if (!current) return;
      setOptions(rows);
      if (loadedVersion.current !== version) {
        const existing = rows.filter(row => row.position !== null)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        setOriginal(existing.map(row => row.id));
        setPicks(existing);
        setStale(false);
        setReplacement(null);
        loadedVersion.current = version;
      }
    }, cause => {
      if (current) setReadError(cause instanceof Error ? cause.message : 'Try again.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [query, version, attempt]);

  const ids = picks.map(row => row.id);
  const changed = ids.length !== original.length || ids.some((id, index) => id !== original[index]);
  const busy = loading || saving;
  const unavailable = picks.some(pick => !pick.eligible);
  const canSave = changed && !busy && !stale && loadedVersion.current === version
    && picks.length >= minimum && !unavailable;
  const normalizedQuery = query.toLowerCase();
  const candidates = options.filter(row => row.eligible && !ids.includes(row.id)
    && (row.position === null || [row.title, row.author].some(value => value?.toLowerCase().includes(normalizedQuery))));

  function readAgain() {
    setLoading(true);
    setReadError('');
    setAttempt(value => value + 1);
  }

  function reload() {
    setFeedback('');
    setVersion(value => value + 1);
    readAgain();
  }

  function move(index: number, next: number, row: HTMLLIElement | null) {
    row?.focus();
    setPicks(rows => {
      const updated = rows.slice();
      [updated[index], updated[next]] = [updated[next], updated[index]];
      return updated;
    });
    setFeedback(`${picks[index].title} moved to position ${next + 1} of ${picks.length}.`);
  }

  function select(book: Option) {
    setPicks(rows => replacement ? rows.map(row => row.id === replacement.id ? book : row) : [...rows, book]);
    setFeedback(replacement ? `Replaced ${replacement.title} with ${book.title}.` : `Added ${book.title}.`);
    setReplacement(null);
    searchInput.current?.focus();
  }

  async function publish() {
    setSaving(true);
    setFeedback('');
    try {
      await saveFeaturedPicks(original, ids);
      setOriginal(ids);
      showToast('Featured picks published.');
    } catch (cause) {
      if (cause instanceof FeaturedPicksPublishError && cause.code === '40001') {
        setStale(true);
        showToast('Published picks changed. Reload the saved picks to continue.', 'error');
      } else {
        showToast(cause instanceof Error ? cause.message : 'Could not publish featured picks.', 'error');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminLayout title="Featured Picks" description="Choose 5 to 20 eligible books and set their display order on Discover.">
      <p className="mb-3 text-sm text-stone-700" role="status">{feedback}</p>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4" aria-labelledby="featured-selection">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="featured-selection" className="text-lg font-semibold">Display order</h2>
            <p className="text-sm text-stone-600">{picks.length} of {maximum} selected{changed ? ' · Unpublished changes' : ''}</p>
          </div>
          {unavailable && <p className="my-2 text-sm text-stone-700">Replace or remove unavailable picks before publishing.</p>}
          {loadedVersion.current === -1 && !readError && <p className="my-3 text-sm text-stone-600">Loading saved picks…</p>}
          {loadedVersion.current !== -1 && picks.length === 0 && <p className="my-3 text-sm text-stone-600">No picks selected.</p>}
          <ol className="my-3 divide-y divide-stone-200" aria-labelledby="featured-selection">
            {picks.map((pick, index) => (
              <li key={pick.id} tabIndex={-1} aria-label={`Position ${index + 1}: ${pick.title}`}
                className="grid items-center gap-2 rounded-sm py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-2">
                  <span className="text-right text-sm tabular-nums text-stone-600" aria-hidden="true">{index + 1}.</span>
                  <PickBook book={pick} />
                </div>
                <div className="grid grid-cols-4 gap-1 pl-8 sm:pl-0">
                  <button type="button" className={rowAction} disabled={busy || index === 0}
                    aria-label={`Move ${pick.title} up`} onClick={event => move(index, index - 1, event.currentTarget.closest('li'))}>Up</button>
                  <button type="button" className={rowAction} disabled={busy || index === picks.length - 1}
                    aria-label={`Move ${pick.title} down`} onClick={event => move(index, index + 1, event.currentTarget.closest('li'))}>Down</button>
                  <button type="button" className={rowAction} disabled={busy} aria-label={`Replace pick ${index + 1}: ${pick.title}`}
                    onClick={() => { setReplacement(pick); searchInput.current?.focus(); }}>Replace</button>
                  <button type="button" className={rowAction} disabled={busy} aria-label={`Remove pick ${index + 1}: ${pick.title}`}
                    onClick={() => {
                      setPicks(rows => rows.filter(row => row.id !== pick.id));
                      if (replacement?.id === pick.id) setReplacement(null);
                      setFeedback(`Removed ${pick.title}.`);
                      searchInput.current?.focus();
                    }}>Remove</button>
                </div>
              </li>
            ))}
          </ol>
          {stale && <p id="featured-reload-help" className="mb-3 text-sm text-stone-700">
            Reload saved picks to continue. This replaces your current draft with the published order.
          </p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={action} disabled={!canSave} onClick={() => void publish()}>Publish picks</button>
            <button type="button" className={action} disabled={busy} aria-describedby={stale ? 'featured-reload-help' : undefined} onClick={reload}>Reload saved picks</button>
          </div>
        </section>

        <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4" aria-labelledby="featured-candidates">
          <h2 id="featured-candidates" className="text-lg font-semibold">Eligible books</h2>
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => {
            event.preventDefault();
            if (busy) return;
            setQuery(search.trim());
            readAgain();
          }}>
            <input ref={searchInput} type="search" className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-800"
              aria-label="Search eligible books" placeholder="Title or author" maxLength={100}
              value={search} onChange={event => setSearch(event.target.value)} />
            <button className={action} disabled={busy}>Search books</button>
          </form>
          {replacement && <div className="mt-3 flex flex-wrap items-center gap-2">
            <p role="status" className="text-sm text-stone-700">Choose a replacement for {replacement.title}.</p>
            <button type="button" className={action} onClick={() => { setReplacement(null); searchInput.current?.focus(); }}>Cancel replacement</button>
          </div>}
          <QueryNotice error={readError} loading={loading} retry={readAgain} label="eligible books" />
          {!loading && !readError && (candidates.length ? (
            <ul className="mt-3 divide-y divide-stone-200">
              {candidates.map(book => (
                <li key={book.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <PickBook book={book} />
                  <button type="button" className={action} disabled={saving || (!replacement && picks.length >= maximum)}
                    aria-label={replacement ? `Use ${book.title} as replacement` : `Add ${book.title} to featured picks`}
                    onClick={() => select(book)}>{replacement ? 'Use as replacement' : 'Add'}</button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-stone-600">No eligible books match this search.</p>)}
        </section>
      </div>
    </AdminLayout>
  );
}
