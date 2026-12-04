import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function DiscoverRail({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ previous: false, next: false });

  useEffect(() => {
    const element = viewport.current!;
    const update = () => {
      const previous = element.scrollLeft > 2;
      const next = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
      setEdges(current => current.previous === previous && current.next === next ? current : { previous, next });
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(track.current!);
    element.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, []);

  function scroll(direction: number) {
    const element = viewport.current!;
    // CSS sets the scroll behavior and honors reduced motion.
    element.scrollBy({ left: direction * Math.max(element.clientWidth * 0.8, 1) });
  }

  return (
    <section className="discover-band" aria-labelledby={`${id}-heading`}>
      <div className="discover-band-heading">
        <h2 id={`${id}-heading`}>{title}</h2>
        {(edges.previous || edges.next) && (
          <div className="discover-rail-controls">
            <button type="button" aria-label={`Previous ${title.toLowerCase()}`} aria-controls={id} disabled={!edges.previous} onClick={() => scroll(-1)}>
              <ChevronLeft size={19} aria-hidden="true" />
            </button>
            <button type="button" aria-label={`Next ${title.toLowerCase()}`} aria-controls={id} disabled={!edges.next} onClick={() => scroll(1)}>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div ref={viewport} id={id} className="discover-rail">
        <div ref={track} className="discover-rail-track">{children}</div>
      </div>
    </section>
  );
}
