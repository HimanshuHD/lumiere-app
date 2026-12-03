import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Play } from 'lucide-react';
import { DISCOVER_ORIGINS, type FeaturedBook } from '@/domain/discover';
import { DiscoverCover } from './DiscoverArtwork';

export function BookMetadata({ book }: { book: Pick<FeaturedBook, 'category' | 'readingTime' | 'origin' | 'format'> }) {
  return (
    <span className="discover-metadata">
      {book.category && <span>{book.category}</span>}
      <span>{DISCOVER_ORIGINS[book.origin]}</span>
      {book.format && <span>{book.format.toUpperCase()}</span>}
      {!!book.readingTime && <span>{book.readingTime} min</span>}
    </span>
  );
}

function relativePosition(index: number, selected: number, count: number) {
  const distance = (index - selected + count) % count;
  return distance > Math.floor(count / 2) ? distance - count : distance;
}

export function FeaturedDiscover({ books, opening, onRead, onDetails }: {
  books: FeaturedBook[];
  opening: boolean;
  onRead: (id: string) => void;
  onDetails: (id: string) => void;
}) {
  const [selected, setSelected] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>();
  const current = books[selected] ?? books[0];

  useLayoutEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    track.current?.querySelector<HTMLButtonElement>(`[data-pick="${index}"]`)?.focus({ preventScroll: true });
  }, [selected]);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);

  function center(index: number) {
    const viewport = track.current!;
    const card = viewport.querySelector<HTMLElement>(`[data-pick="${index}"]`)!;
    if (viewport.scrollWidth <= viewport.clientWidth) return;
    const cardCenter = card.getBoundingClientRect().left + card.offsetWidth / 2;
    const midpoint = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
    viewport.scrollBy({ left: cardCenter - midpoint });
  }

  function choose(index: number, focus = false) {
    if (focus && index !== selected) focusIndex.current = index;
    setSelected(index);
    center(index);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let index: number;
    switch (event.key) {
      case 'ArrowRight': index = (selected + 1) % books.length; break;
      case 'ArrowLeft': index = (selected - 1 + books.length) % books.length; break;
      case 'Home': index = 0; break;
      case 'End': index = books.length - 1; break;
      default: return;
    }
    event.preventDefault();
    choose(index, true);
  }

  function onScroll() {
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const viewport = track.current;
      if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
      const center = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
      let closest = 0;
      let distance = Infinity;
      for (const [index, card] of Array.from(viewport.querySelectorAll('button')).entries()) {
        const rect = card.getBoundingClientRect();
        const offset = Math.abs(rect.left + rect.width / 2 - center);
        if (offset < distance) { distance = offset; closest = index; }
      }
      setSelected(closest);
    }, 120);
  }

  return (
    <section className="discover-feature" aria-labelledby="featured-heading">
      <div className="discover-feature-copy">
        <h2 id="featured-heading">Featured Picks</h2>
        <div aria-live="polite">
          <h3>{current.title}</h3>
          {current.author && <p className="discover-feature-author">{current.author}</p>}
          {current.summary && <p className="discover-feature-summary">{current.summary}</p>}
          <BookMetadata book={current} />
        </div>
        <div className="discover-actions">
          <button type="button" className="discover-primary" disabled={opening} onClick={() => onRead(current.id)}>
            <Play size={16} aria-hidden="true" /> Read now
          </button>
          <button type="button" className="discover-text-button" onClick={() => onDetails(current.id)}>Book details</button>
        </div>
      </div>

      <div ref={track} className="discover-feature-track" role="group" aria-label="Featured book covers"
        onKeyDown={onKeyDown} onScroll={onScroll}>
        {books.map((book, index) => {
          const position = relativePosition(index, selected, books.length);
          return (
            <button type="button" key={book.id} data-pick={index} data-position={position}
              className="discover-pick" style={{ '--pick-order': position } as CSSProperties}
              tabIndex={index === selected ? 0 : -1} aria-label={book.title} aria-pressed={index === selected}
              onClick={() => choose(index, true)}>
              <DiscoverCover book={book} eager={index === selected} />
              <span className="discover-pick-caption">
                <strong>{book.title}</strong>
                {book.author && <span>{book.author}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
