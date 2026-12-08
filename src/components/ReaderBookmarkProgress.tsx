import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Bookmark } from 'lucide-react';
import { Tooltip } from '@/shared/ui/tooltip';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';

interface SavedMarker {
  bookmark: LocationBookmark;
  percent: number;
  isCurrent: boolean;
}

interface ReaderBookmarkProgressProps {
  progress: number;
  markers: SavedMarker[];
  saved: boolean;
  saving: boolean;
  ready: boolean;
  onSave: () => void;
  onJump: (bookmark: LocationBookmark) => Promise<boolean>;
}

const markerClearance = 12;
const markerSpacing = 26;
const currentLabel = 'Current location bookmarked';

function markerCenter(percent: number, width: number) {
  return Math.min(Math.max(markerClearance, width * percent / 100), Math.max(markerClearance, width - markerClearance));
}

function groupMarkers(markers: SavedMarker[], width: number) {
  const groups: { center: number; markers: [SavedMarker, ...SavedMarker[]] }[] = [];
  for (const marker of markers) {
    const center = markerCenter(marker.percent, width);
    const previous = groups[groups.length - 1];
    if (previous && center - previous.center < markerSpacing) {
      previous.markers.push(marker);
    } else {
      groups.push({ center, markers: [marker] });
    }
  }
  return groups;
}

function freeCurrentCenter(center: number, savedCenters: number[], width: number) {
  const candidates = [center, ...savedCenters.flatMap(savedCenter => [savedCenter - markerSpacing, savedCenter + markerSpacing])];
  return candidates
    .filter(candidate => candidate >= markerClearance && candidate <= width - markerClearance
      && savedCenters.every(savedCenter => Math.abs(savedCenter - candidate) >= markerSpacing))
    .sort((a, b) => Math.abs(a - center) - Math.abs(b - center))[0] ?? center;
}

function BookmarkCluster({ center, width, markers, ready, currentRef, onJump }: {
  center: number;
  width: number;
  markers: SavedMarker[];
  ready: boolean;
  currentRef?: Ref<HTMLButtonElement>;
  onJump: (bookmark: LocationBookmark) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const label = `${markers.length} overlapping bookmarks${currentRef ? ` · ${currentLabel}` : ''}`;

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const panelWidth = Math.min(216, Math.max(0, width - 8));
  const panelOffset = Math.min(Math.max(4, center - panelWidth / 2), width - panelWidth - 4) - center + markerClearance;
  return <div className="reader-progress-cluster" ref={root} style={{ insetInlineStart: center }} data-open={open}
    onPointerEnter={event => { if (event.pointerType === 'mouse' && ready) setOpen(true); }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) setOpen(false);
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    }}>
    <button type="button" ref={currentRef} className="reader-progress-marker"
      aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={!ready} onClick={event => {
        if (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'mouse') setOpen(true);
        else setOpen(!open);
      }}>
      <span aria-hidden="true" className="reader-progress-marker-face">{markers.length}</span>
    </button>
    {open && <div className="reader-progress-popover" id={id} style={{ insetInlineStart: panelOffset, inlineSize: panelWidth }}>
      <div className="reader-progress-popover-body" role="group" aria-label={label}>
        {markers.map(({ bookmark, isCurrent }) => <button type="button" key={bookmark.id}
          aria-current={isCurrent ? 'location' : undefined}
          onClick={async () => { if (await onJump(bookmark)) setOpen(false); }}>
          {locationLabel(bookmark.location)}
          {isCurrent && <small>{currentLabel}</small>}
        </button>)}
      </div>
    </div>}
  </div>;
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

  const groups = width ? groupMarkers(markers, width) : [];
  const hasCurrentMarker = groups.some(group => group.markers.some(marker => marker.isCurrent));
  const currentCenter = freeCurrentCenter(markerCenter(progress, width), groups.map(group => group.center), width);
  const label = saving ? 'Saving bookmark…' : saved ? currentLabel : 'Bookmark current location';
  const tooltipAlign = (center: number) => center < 96 ? 'start' : width - center < 96 ? 'end' : 'center';

  async function jump(bookmark: LocationBookmark) {
    const opened = await onJump(bookmark);
    if (opened) requestAnimationFrame(() => current.current?.focus({ preventScroll: true }));
    return opened;
  }

  return <div className="reader-progress" ref={track}>
    <div className="reader-progress-track" role="progressbar" aria-label="Reading progress" aria-valuenow={Math.round(progress)}>
      <div className="reader-progress-fill" style={{ width: `${progress}%` }} />
    </div>
    {!hasCurrentMarker && <button type="button" ref={current}
      className="reader-progress-marker reader-progress-dot"
      aria-label={label} aria-pressed={saved} aria-disabled={!ready || saving || saved}
      style={{ insetInlineStart: width ? currentCenter : `${progress}%` }}
      onClick={() => { if (ready && !saving && !saved) onSave(); }}>
      <span className="reader-progress-marker-face">
        <Bookmark aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
      </span>
      <Tooltip label={label} placement="below" align={tooltipAlign(currentCenter)} />
    </button>}
    {groups.map(({ center, markers: grouped }) => {
      const [{ bookmark, isCurrent }] = grouped;
      if (grouped.length > 1) return <BookmarkCluster key={bookmark.id} center={center} width={width}
        markers={grouped} ready={ready} currentRef={grouped.some(marker => marker.isCurrent) ? current : undefined} onJump={jump} />;

      const location = locationLabel(bookmark.location);
      const title = isCurrent ? currentLabel : `Go to saved bookmark: ${location}`;
      return <button type="button" key={bookmark.id} ref={isCurrent ? current : undefined}
        className={`reader-progress-marker${isCurrent ? ' reader-progress-dot' : ''}`}
        aria-label={title} aria-pressed={isCurrent || undefined} aria-disabled={isCurrent || undefined}
        disabled={!ready} style={{ insetInlineStart: center }}
        onClick={() => { if (!isCurrent) void jump(bookmark); }}>
        <span className="reader-progress-marker-face"><Bookmark aria-hidden="true" fill="currentColor" /></span>
        <Tooltip label={isCurrent ? `${title} · ${location}` : title} placement="below" align={tooltipAlign(center)} />
      </button>;
    })}
  </div>;
}
