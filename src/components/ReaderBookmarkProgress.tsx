import { useLayoutEffect, useRef, useState } from 'react';
import { Bookmark } from 'lucide-react';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';

interface ReaderBookmarkProgressProps {
  progress: number;
  markers: { bookmark: LocationBookmark; percent: number }[];
  saved: boolean;
  saving: boolean;
  ready: boolean;
  onSave: () => void;
  onJump: (bookmark: LocationBookmark) => Promise<boolean>;
}

const savedSize = 24;
const currentSize = 28;
const markerGap = 2;

const markerOffset = (percent: number) =>
  `clamp(0px, calc(${percent}% - var(--reader-marker-size) / 2), calc(100% - var(--reader-marker-size)))`;

export function ReaderBookmarkProgress({ progress, markers, saved, saving, ready, onSave, onJump }: ReaderBookmarkProgressProps) {
  const track = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  const leftAt = (percent: number, size: number) => Math.max(0, Math.min(width - size, width * percent / 100 - size / 2));
  const currentLeft = leftAt(progress, currentSize);
  const laneEnds: number[] = [];

  const label = saving ? 'Saving bookmark…' : saved ? 'Current location bookmarked' : 'Bookmark current location';

  return <div className="reader-progress" ref={track}>
    <div className="reader-progress-track" role="progressbar" aria-label="Reading progress" aria-valuenow={Math.round(progress)}>
      <div className="reader-progress-fill" style={{ width: `${progress}%` }} />
    </div>
    {markers.map(({ bookmark, percent }) => {
      const title = `Go to saved bookmark: ${locationLabel(bookmark.location)}`;
      const left = leftAt(percent, savedSize);
      const end = left + savedSize + markerGap;
      // Markers keep their progress position. Nearby marks use another lane so they remain selectable.
      const overlapsCurrent = end > currentLeft && left < currentLeft + currentSize + markerGap;
      let lane = width && overlapsCurrent ? 1 : 0;
      while (width && laneEnds[lane] > left) lane += 1;
      laneEnds[lane] = end;
      return <button type="button" key={bookmark.id} className="reader-progress-marker"
        title={title} aria-label={title} disabled={!ready}
        style={{ insetInlineStart: markerOffset(percent),
          insetBlockStart: `calc(50% + ${5 + lane * (savedSize + markerGap)}px)` }}
        onClick={() => { void onJump(bookmark).then(opened => { if (opened) current.current?.focus({ preventScroll: true }); }); }}>
        <Bookmark aria-hidden="true" fill="currentColor" />
      </button>;
    })}
    <button type="button" ref={current} className="reader-progress-marker reader-progress-dot"
      title={label} aria-label={label} aria-pressed={saved} aria-disabled={!ready || saving || saved}
      style={{ insetInlineStart: markerOffset(progress) }} onClick={() => { if (ready && !saving && !saved) onSave(); }}>
      <Bookmark aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
    </button>
  </div>;
}
