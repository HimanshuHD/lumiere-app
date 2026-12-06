import { CollectionNotice } from '@/shared/ui/collection-notice';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Atom, BookOpen, Compass, Cpu, Grid2X2, Landmark, Lightbulb, Mountain, Search, Text, Volume2, VolumeX } from 'lucide-react';
import { useReadingProgress } from '@/hooks/useData';
import { getDiscoverChapterCounts, listBookCategories, listDiscoverFeatured } from '@/app/discover-reads';
import { DISCOVER_ORIGINS, discoverQuery, emptyDiscoverFilters, parseDiscoverFilters, type DiscoverFilters } from '@/domain/discover';
import { readingProgressPercent } from '@/lib/readingProgressPercent';
import { DOCUMENT_FORMATS } from '@/domain/documents';
import { Artwork } from './DiscoverArtwork';
import { DiscoverDetails } from './DiscoverDetails';
import { DiscoverRail } from './DiscoverRail';
import { DiscoverMembershipState } from './discover-membership-state';
import { DiscoverHomeRails, DiscoverResults } from './DiscoverResults';
import { FeaturedDiscover } from './FeaturedDiscover';
import { useDiscoverRead } from './useDiscoverRead';
import './discover.css';

const categoryArt: Record<string, number> = {
  all: 1, fiction: 5, 'non-fiction': 5, science: 2, history: 3,
  technology: 2, philosophy: 3, adventure: 4, others: 5,
};

const categoryIcons = {
  all: Grid2X2, fiction: BookOpen, 'non-fiction': Text, science: Atom, history: Landmark,
  technology: Cpu, philosophy: Lightbulb, adventure: Mountain,
};
const readCategories = (signal: AbortSignal) => listBookCategories(false, signal);

function CategoryBand({ selected, onSelect }: { selected: string; onSelect: (slug: string) => void }) {
  const { state, retry } = useDiscoverRead(readCategories);
  const categories = state.status === 'success' ? state.data : [];
  return (
    <>
      <DiscoverRail id="discover-categories" title="All Categories">
        {[{ slug: '', label: 'All' }, ...categories].map(({ slug, label }) => {
          const key = slug || 'all';
          const Icon = Object.prototype.hasOwnProperty.call(categoryIcons, key) ? categoryIcons[key as keyof typeof categoryIcons] : Compass;
          return (
            <button key={slug} type="button" className="discover-category" aria-pressed={slug === selected}
              onClick={() => onSelect(slug)}>
              <Artwork panel={Object.prototype.hasOwnProperty.call(categoryArt, key) ? categoryArt[key] : 5} />
              <span><Icon size={23} aria-hidden="true" />{label}</span>
            </button>
          );
        })}
      </DiscoverRail>
      {state.status === 'loading' && <CollectionNotice>Loading book categories…</CollectionNotice>}
      {state.status === 'error' && <CollectionNotice retry={retry}>Could not load book categories.</CollectionNotice>}
    </>
  );
}

function DiscoverFilterForm({ filters, onChange }: { filters: DiscoverFilters; onChange: (filters: DiscoverFilters) => void }) {
  const [search, setSearch] = useState(filters.search);
  useEffect(() => setSearch(filters.search), [filters.search]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = parseDiscoverFilters(new URLSearchParams({ q: search }).toString()).search;
    setSearch(normalized);
    onChange({ ...filters, search: normalized });
  }

  return (
    <form className="discover-filters" aria-label="Filter Discover books" onSubmit={submit}>
      <label>
        <span className="sr-only">Search title or author</span>
        <input className="collection-filter-control" type="search" value={search} maxLength={100} placeholder="Search title or author" onChange={event => setSearch(event.target.value)} />
      </label>
      <button type="submit" className="discover-text-button app-action-secondary"><Search size={16} aria-hidden="true" /> Search</button>
      <label>
        <span className="sr-only">Book origin</span>
        <select className="collection-filter-control" value={filters.origin} onChange={event => onChange({ ...filters, origin: event.target.value as DiscoverFilters['origin'] })}>
          <option value="">All origins</option>
          {Object.entries(DISCOVER_ORIGINS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        <span className="sr-only">Book format</span>
        <select className="collection-filter-control" value={filters.format} onChange={event => onChange({ ...filters, format: event.target.value as DiscoverFilters['format'] })}>
          <option value="">All formats</option>
          {DOCUMENT_FORMATS.map(format => <option key={format} value={format}>{format.toUpperCase()}</option>)}
        </select>
      </label>
      {discoverQuery(filters) && (
        <button type="button" className="discover-text-button app-action-secondary" onClick={() => {
          setSearch('');
          onChange(emptyDiscoverFilters);
        }}>Clear filters</button>
      )}
    </form>
  );
}

export function DiscoverPage({ filters, onChange, onRead, musicPlaying, onToggleMusic }: {
  filters: DiscoverFilters;
  onChange: (filters: DiscoverFilters) => void;
  onRead: (id: string) => void;
  musicPlaying: boolean;
  onToggleMusic: () => void;
}) {
  const { progress } = useReadingProgress();
  const progressById = new Map(progress.map(row => [row.document_id, row]));
  const progressIds = [...progressById.keys()].sort().join(',');
  const readCounts = useCallback(
    (signal: AbortSignal) => getDiscoverChapterCounts(progressIds ? progressIds.split(',') : [], signal),
    [progressIds],
  );
  const chapterCounts = useDiscoverRead(readCounts).state;
  const filterKey = discoverQuery(filters);
  const stableFilters = useMemo(() => parseDiscoverFilters(filterKey), [filterKey]);
  const featured = useDiscoverRead(listDiscoverFeatured);
  const [saved, setSaved] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [detailId, setDetailId] = useState<string>();
  return (
    <DiscoverMembershipState.Provider value={{
      started: new Set(progressById.keys()),
      percent: book => {
        const row = progressById.get(book.id);
        if (!row) return undefined;
        const chapter_count = chapterCounts.status === 'success' ? chapterCounts.data.get(book.id) : undefined;
        if (!chapter_count && book.format !== 'epub' && book.format !== 'pdf') return undefined;
        return readingProgressPercent({ chapter_count: chapter_count ?? 1, file_format: book.format }, row);
      },
      saved,
      record: (id, value) => setSaved(current => new Map(current).set(id, value)),
    }}>
      <div className="collection-shell discover-page">
        <h1 className="sr-only">Discover</h1>
        <button type="button" data-discover-music className="discover-music app-action-secondary"
          aria-label={musicPlaying ? 'Mute Discover music' : 'Play Discover music'}
          title={musicPlaying ? 'Mute Discover music' : 'Play Discover music'} onClick={onToggleMusic}>
          {musicPlaying ? <Volume2 size={19} aria-hidden="true" /> : <VolumeX size={19} aria-hidden="true" />}
        </button>
        {featured.state.status === 'success' && featured.state.data.length ? (
          <FeaturedDiscover books={featured.state.data} paused={Boolean(detailId)} onDetails={setDetailId} onRead={onRead} />
        ) : (
          <section className="discover-feature discover-feature-status" aria-labelledby="featured-heading">
            <h2 id="featured-heading">Featured Picks</h2>
            {featured.state.status === 'loading' && <CollectionNotice>Loading featured picks…</CollectionNotice>}
            {featured.state.status === 'error' && <CollectionNotice retry={featured.retry}>Could not load featured picks.</CollectionNotice>}
            {featured.state.status === 'success' && <CollectionNotice>No featured picks are available.</CollectionNotice>}
          </section>
        )}
        <CategoryBand selected={stableFilters.category} onSelect={category => onChange({ ...stableFilters, category })} />
        <DiscoverFilterForm filters={stableFilters} onChange={onChange} />
        <DiscoverResults key={filterKey} filters={stableFilters} onDetails={setDetailId} onRead={onRead} />
        {!filterKey && <DiscoverHomeRails onDetails={setDetailId} onRead={onRead} />}
        {detailId && <DiscoverDetails key={detailId} id={detailId} onClose={() => setDetailId(undefined)} onRead={onRead} />}
      </div>
    </DiscoverMembershipState.Provider>
  );
}
