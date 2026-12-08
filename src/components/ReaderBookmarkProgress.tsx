import { useLayoutEffect, useRef, useState } from 'react';
import { Bookmark } from 'lucide-react';
import { Tooltip } from '@/shared/ui/tooltip';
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

const markerClearance = 12;
const markerSpacing = 26;

function markerCenters(percentages: number[], width: number) {
  const available = Math.max(0, width - markerClearance * 2);
  const spacing = Math.min(markerSpacing, available / Math.max(1, percentages.length - 1));
  let previous = markerClearance - spacing;
  return percentages.map((percent, index) => {
    const right = width - markerClearance - (percentages.length - 1 - index) * spacing;
    const center = Math.max(previous + spacing, Math.min(width * percent / 100, right));
    previous = center;
    return center;
  });
}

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

  const ordered = [...markers, { bookmark: null, percent: progress }].sort((a, b) => a.percent - b.percent);
  const centers = markerCenters(ordered.map(marker => marker.percent), width);

  const label = saving ? 'Saving bookmark…' : saved ? 'Current location bookmarked' : 'Bookmark current location';

  return <div className="reader-progress" ref={track}>
    <div className="reader-progress-track" role="progressbar" aria-label="Reading progress" aria-valuenow={Math.round(progress)}>
      <div className="reader-progress-fill" style={{ width: `${progress}%` }} />
    </div>
    {ordered.map(({ bookmark, percent }, index) => {
      const center = centers[index];
      const align = center < 96 ? 'start' : width - center < 96 ? 'end' : 'center';
      const style = { insetInlineStart: width ? `${center}px` : `${percent}%` };
      if (!bookmark) return <button type="button" key="current" ref={current}
        className="reader-progress-marker reader-progress-dot"
        aria-label={label} aria-pressed={saved} aria-disabled={!ready || saving || saved}
        style={style} onClick={() => { if (ready && !saving && !saved) onSave(); }}>
        <span className="reader-progress-marker-face">
          <Bookmark aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
        </span>
        <Tooltip label={label} placement="below" align={align} />
      </button>;

      const title = `Go to saved bookmark: ${locationLabel(bookmark.location)}`;
      return <button type="button" key={bookmark.id} className="reader-progress-marker"
        aria-label={title} disabled={!ready} style={style}
        onClick={() => { void onJump(bookmark).then(opened => { if (opened) current.current?.focus({ preventScroll: true }); }); }}>
        <span className="reader-progress-marker-face"><Bookmark aria-hidden="true" fill="currentColor" /></span>
        <Tooltip label={title} placement="below" align={align} />
      </button>;
    })}
  </div>;
}
