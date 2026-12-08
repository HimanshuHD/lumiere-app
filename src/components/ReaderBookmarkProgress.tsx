import { useRef } from 'react';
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

const markerOffset = (percent: number) =>
  `clamp(0px, calc(${percent}% - var(--reader-marker-size) / 2), calc(100% - var(--reader-marker-size)))`;

export function ReaderBookmarkProgress({ progress, markers, saved, saving, ready, onSave, onJump }: ReaderBookmarkProgressProps) {
  const current = useRef<HTMLButtonElement>(null);
  const label = saving ? 'Saving bookmark…' : saved ? 'Current location bookmarked' : 'Bookmark current location';

  return <div className="reader-progress">
    <div className="reader-progress-track" role="progressbar" aria-label="Reading progress" aria-valuenow={Math.round(progress)}>
      <div className="reader-progress-fill" style={{ width: `${progress}%` }} />
    </div>
    {markers.map(({ bookmark, percent }) => {
      const title = `Go to saved bookmark: ${locationLabel(bookmark.location)}`;
      return <button type="button" key={bookmark.id} className="reader-progress-marker"
        title={title} aria-label={title} disabled={!ready}
        style={{ insetInlineStart: markerOffset(percent) }}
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
