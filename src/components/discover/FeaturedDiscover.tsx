import { useDiscoverTooltip } from './useDiscoverTooltip';
import { DiscoverMembershipState } from './discover-membership-state';
import { useContext, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Pause, Play } from 'lucide-react';
import { DISCOVER_ORIGINS, type FeaturedBook } from '@/domain/discover';
import { DiscoverSaveButton } from './DiscoverSaveButton';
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

const turnDuration = 440;
const autoplayDelay = 4000;
const desktop = () => matchMedia('(min-width: 761px)').matches;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function pose(position: number) {
  const slot = Math.min(3, Math.abs(position));
  const side = Math.sign(position);
  const x = [0, 68, 134, 160][slot] * side;
  const depth = [18, -78, -125, -290][slot];
  const tilt = [0, -26, -37, -55][slot] * side;
  const scale = [1, 0.94, 0.87, 0.6][slot];
  return `translate3d(calc(-50% + ${x}%), -50%, ${depth}px) rotateY(${tilt}deg) scale(${scale})`;
}

function frame(position: number): Keyframe {
  const visible = Math.abs(position) <= 2;
  return { transform: pose(position), opacity: visible ? 1 : 0, visibility: visible ? 'visible' : 'hidden' };
}

function turnFrames(start: Keyframe, from: number, to: number, distance: number): Keyframe[] {
  const crossesBack = Math.sign(from) !== Math.sign(to) && Math.abs(to - from) > distance;
  return crossesBack ? [
    start,
    { transform: 'translate3d(-50%, -50%, -355px) rotateY(0deg) scale(0.64)', opacity: 0.75, visibility: 'visible', offset: 0.5 },
    frame(to),
  ] : [start, frame(to)];
}

export function FeaturedDiscover({ books, opening, paused, onRead, onDetails }: {
  books: FeaturedBook[];
  opening: boolean;
  paused: boolean;
  onRead: (id: string) => void;
  onDetails: (id: string) => void;
}) {
  const { started } = useContext(DiscoverMembershipState);
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const track = useRef<HTMLDivElement>(null);
  const selectedIndex = useRef(0);
  const previousIndex = useRef(0);
  const interruptedFrames = useRef(new Map<HTMLElement, Keyframe>());
  const focusAfterTurn = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>();
  const current = books[selected] ?? books[0];
  const title = useRef<HTMLHeadingElement>(null);
  const [titleClipped, setTitleClipped] = useState(false);
  const titleTooltip = useDiscoverTooltip(current.title, titleClipped);
  useLayoutEffect(() => {
    const node = title.current!;
    const measure = () => {
      // Measure the unclamped line boxes. Glyphs can overflow a tight line height
      // even when the entire title fits.
      const display = node.style.display;
      node.style.display = 'block';
      const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
      const clipped = node.getBoundingClientRect().height > 2 * lineHeight + 0.5;
      node.style.display = display;
      setTitleClipped(clipped);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    document.fonts.addEventListener('loadingdone', measure);
    measure();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [current.title]);
  const canRotate = books.length > 1;
  const autoplay = canRotate && playing && !hovered && !keyboardFocus && pageVisible && !paused && !opening;

  useLayoutEffect(() => {
    const previous = previousIndex.current;
    previousIndex.current = selected;
    const cards = Array.from(track.current!.querySelectorAll<HTMLElement>('[data-pick]'));
    const animations: Animation[] = [];
    const starts = interruptedFrames.current;
    interruptedFrames.current = new Map();

    if (desktop() && !reducedMotion() && previous !== selected) {
      const distance = Math.abs(relativePosition(selected, previous, books.length));
      for (const [index, card] of cards.entries()) {
        const from = relativePosition(index, previous, books.length);
        const to = relativePosition(index, selected, books.length);
        const start = starts.get(card);
        if (!start && Math.abs(from) > 2 && Math.abs(to) > 2) continue;
        animations.push(card.animate(turnFrames(start ?? frame(from), from, to, distance), {
          duration: turnDuration,
          easing: 'cubic-bezier(.32, .12, .24, 1)',
        }));
      }
    }
    if (focusAfterTurn.current && track.current?.contains(document.activeElement)) {
      cards[selected]?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    }
    return () => animations.forEach(animation => animation.cancel());
  }, [selected, books.length]);

  useEffect(() => () => clearTimeout(scrollTimer.current), []);

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = () => { if (motion.matches) setPlaying(false); };
    const onVisibilityChange = () => setPageVisible(!document.hidden);
    motion.addEventListener('change', onMotionChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      motion.removeEventListener('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const center = useCallback((index: number) => {
    const viewport = track.current!;
    const card = viewport.querySelector<HTMLElement>(`[data-pick="${index}"]`)!;
    if (desktop() || viewport.scrollWidth <= viewport.clientWidth) return;
    const cardCenter = card.getBoundingClientRect().left + card.offsetWidth / 2;
    const midpoint = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
    viewport.scrollBy({ left: cardCenter - midpoint });
  }, []);

  const select = useCallback((index: number) => {
    selectedIndex.current = index;
    setSelected(index);
  }, []);

  const choose = useCallback((index: number, focus = false) => {
    focusAfterTurn.current = focus;
    if (desktop() && !reducedMotion() && index !== selectedIndex.current) {
      // Retarget from the on-screen pose if the user interrupts a turn.
      for (const card of track.current!.querySelectorAll<HTMLElement>('[data-pick]')) {
        if (!card.getAnimations().some(animation => animation.playState === 'running')) continue;
        const { transform, opacity, visibility } = getComputedStyle(card);
        interruptedFrames.current.set(card, { transform, opacity, visibility });
      }
    }
    select(index);
    center(index);
  }, [center, select]);

  useEffect(() => {
    if (!autoplay) return;
    const timer = setTimeout(() => choose((selected + 1) % books.length), autoplayDelay);
    return () => clearTimeout(timer);
  }, [autoplay, books.length, choose, selected]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let index: number;
    const intended = selectedIndex.current;
    switch (event.key) {
      case 'ArrowRight': index = (intended + 1) % books.length; break;
      case 'ArrowLeft': index = (intended - 1 + books.length) % books.length; break;
      case 'Home': index = 0; break;
      case 'End': index = books.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setKeyboardFocus(true);
    choose(index, true);
  }

  function onScroll() {
    if (desktop()) return;
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const viewport = track.current;
      if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
      const center = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
      let closest = 0;
      let distance = Infinity;
      for (const [index, card] of Array.from(viewport.querySelectorAll('[data-pick]')).entries()) {
        const rect = card.getBoundingClientRect();
        const offset = Math.abs(rect.left + rect.width / 2 - center);
        if (offset < distance) { distance = offset; closest = index; }
      }
      if (focusAfterTurn.current && !viewport.contains(document.activeElement)) focusAfterTurn.current = false;
      select(closest);
    }, 120);
  }

  return (
    <section className="discover-feature" aria-labelledby="featured-heading"
      onPointerEnter={event => { if (event.pointerType !== 'touch') setHovered(true); }}
      onPointerLeave={() => setHovered(false)}>
      {canRotate && (
        <button type="button" className="discover-autoplay discover-text-button app-action-secondary"
          aria-label={playing ? 'Pause Featured Picks autoplay' : 'Play Featured Picks autoplay'}
          onClick={() => setPlaying(current => !current)}>
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </button>
      )}
      <div className="discover-feature-copy">
        <h2 id="featured-heading">Featured Picks</h2>
        <div aria-live={autoplay ? 'off' : 'polite'}>
          <div className="discover-feature-title">
            <h3 ref={title} tabIndex={titleClipped ? 0 : undefined} {...titleTooltip.trigger}>{current.title}</h3>
            {titleTooltip.tooltip}
          </div>
          {current.author && <p className="discover-feature-author">{current.author}</p>}
          {current.summary && <p className="discover-feature-summary">{current.summary}</p>}
          <BookMetadata book={current} />
        </div>
        <div className="discover-actions">
          <button type="button" className="discover-primary app-action-primary" disabled={opening} onClick={() => onRead(current.id)}>
            <Play size={16} aria-hidden="true" /> {started.has(current.id) ? 'Continue Reading' : 'Read now'}
          </button>
          <DiscoverSaveButton key={current.id} book={current} />
          <button type="button" className="discover-text-button app-action-secondary" onClick={() => onDetails(current.id)}>Book details</button>
        </div>
      </div>

      <div className="discover-feature-viewport">
        <div ref={track} className="discover-feature-track" role="group" aria-label="Featured book covers"
          onFocus={event => { if (event.target.matches(':focus-visible')) setKeyboardFocus(true); }}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardFocus(false); }}
          onKeyDown={onKeyDown} onScroll={onScroll}>
          {books.map((book, index) => {
            const position = relativePosition(index, selected, books.length);
            return (
              <div key={book.id} data-pick={index} data-position={position}
                className="discover-pick" style={{ '--pick-pose': pose(position) } as CSSProperties}>
                <button type="button" className="discover-pick-select" tabIndex={index === selected ? 0 : -1} aria-pressed={index === selected}
                onClick={() => choose(index, true)}>
                <DiscoverCover book={book} eager={index === selected} />
                <span className="discover-pick-caption">
                  <strong>{book.title}</strong>
                  {book.author && <span>{book.author}</span>}
                  <span className="discover-pick-meta">
                    {book.category && <span>{book.category}</span>}
                    {!!book.readingTime && <span>{book.readingTime} min read</span>}
                  </span>
                </span>
                </button>
                {index === selected && <div className="discover-pick-actions">
                  <button type="button" className="discover-primary app-action-primary" disabled={opening} onClick={() => onRead(book.id)}>
                    {started.has(book.id) ? 'Continue Reading' : 'Read now'}
                  </button>
                  <DiscoverSaveButton book={book} />
                </div>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
