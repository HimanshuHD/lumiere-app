import { useEffect, useRef, useState } from 'react';
import { listFeaturedPickOptions, saveFeaturedPicks } from '@/app/document-operations';

type Option = Awaited<ReturnType<typeof listFeaturedPickOptions>>[number];
const minimum = 5;
const maximum = 20;
const action = 'rounded-lg border border-stone-200 px-2.5 py-1 text-sm hover:bg-stone-100 disabled:opacity-50';

export function FeaturedPicksAdmin() {
  const [options, setOptions] = useState<Option[]>([]);
  const [original, setOriginal] = useState<string[]>([]);
  const [picks, setPicks] = useState<Option[]>([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const loadedVersion = useRef(-1);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void listFeaturedPickOptions(query).then(rows => {
      if (!current) return;
      setOptions(rows);
      // Search updates the choices. An explicit reload also replaces the draft.
      if (loadedVersion.current !== version) {
        const existing = rows.filter(row => row.position !== null)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        setOriginal(existing.map(row => row.id));
        setPicks(existing);
        loadedVersion.current = version;
      }
    }, cause => {
      if (current) setError(cause instanceof Error ? cause.message : 'Could not load featured books.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [query, version]);

  const ids = picks.map(row => row.id);
  const changed = ids.length !== original.length || ids.some((id, index) => id !== original[index]);
  const busy = loading || saving;
  const canSave = changed && !busy && picks.length >= minimum && picks.every(pick => pick.eligible);

  function move(index: number, next: number) {
    setPicks(rows => {
      const updated = rows.slice();
      [updated[index], updated[next]] = [updated[next], updated[index]];
      return updated;
    });
  }

  async function publish() {
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await saveFeaturedPicks(original, ids);
      setOriginal(ids);
      setFeedback('Featured picks published.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not publish featured picks.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-stone-200 p-4" aria-labelledby="featured-picks-admin-heading">
      <h2 id="featured-picks-admin-heading" className="font-semibold text-stone-800">Featured Picks</h2>
      <p className="mt-1 text-sm text-stone-600">Choose 5 to 20 eligible books and set their display order.</p>
      {error && <p className="my-2 text-sm text-red-700" role="alert">{error}</p>}
      {feedback && <p className="my-2 text-sm text-stone-700" role="status">{feedback}</p>}
      <ol className="my-3 space-y-2">
        {picks.map((pick, index) => (
          <li key={pick.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 py-2">
            <span className="text-sm text-stone-800">{index + 1}. {pick.title}{!pick.eligible && ' · Replace this book'}</span>
            <span className="flex flex-wrap gap-1">
              <button type="button" className={action} disabled={busy || index === 0}
                aria-label={`Move pick ${index + 1} up`} onClick={() => move(index, index - 1)}>Up</button>
              <button type="button" className={action} disabled={busy || index === picks.length - 1}
                aria-label={`Move pick ${index + 1} down`} onClick={() => move(index, index + 1)}>Down</button>
              <button type="button" className={action} disabled={busy}
                aria-label={`Remove pick ${index + 1}`} onClick={() => setPicks(rows => rows.filter(row => row.id !== pick.id))}>Remove</button>
            </span>
          </li>
        ))}
      </ol>
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={action} disabled={!canSave} onClick={() => void publish()}>Publish picks</button>
        <button type="button" className={action} disabled={busy} onClick={() => {
          setLoading(true);
          setFeedback('');
          setVersion(value => value + 1);
        }}>Reload saved picks</button>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        setQuery(search.trim());
      }}>
        <input className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-sm text-stone-800"
          aria-label="Search eligible books" value={search} onChange={event => setSearch(event.target.value)} />
        <button className={action} disabled={busy}>Search books</button>
      </form>
      {loading ? <p className="mt-2 text-sm" role="status">Loading books…</p> : (
        <ul className="mt-2 max-h-60 divide-y divide-stone-200 overflow-y-auto">
          {options.filter(row => row.eligible && !ids.includes(row.id)).map(row => (
            <li key={row.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span>{row.title}{row.author && ` · ${row.author}`}</span>
              <button type="button" className={action} disabled={busy || picks.length >= maximum}
                aria-label={`Add ${row.title} to featured picks`} onClick={() => setPicks(selected => [...selected, row])}>Add</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
