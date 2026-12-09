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
const savedLabel = 'Saved Bookmark';

function markerCenter(percent: number, width: number) {
  return Math.max(markerClearance, Math.min(width - markerClearance, width * percent / 100));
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

function BookmarkCluster({ progress, width, markers, maxCenter, ready, currentRef, onJump }: {
  progress: number;
  width: number;
  markers: SavedMarker[];
  maxCenter: number;
  ready: boolean;
  currentRef?: Ref<HTMLButtonElement>;
  onJump: (bookmark: LocationBookmark) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [lastCurrentId, setLastCurrentId] = useState<string>();
  const activeId = markers.find(marker => marker.isCurrent)?.bookmark.id;
  useLayoutEffect(() => {
    if (activeId) setLastCurrentId(activeId);
  }, [activeId]);

  const anchor = markers.find(marker => marker.bookmark.id === lastCurrentId) ?? markers[0];
  const center = Math.min(maxCenter, markerCenter(activeId ? progress : anchor.percent, width));
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const label = `${markers.length} overlapping bookmarks${currentRef ? ` · ${savedLabel}` : ''}`;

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
      data-current={!!currentRef} disabled={!ready} onClick={event => {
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
          {isCurrent && `${savedLabel} · `}{locationLabel(bookmark.location)}
        </button>)}
      </div>
    </div>}
  </div>;
}

function ProgressPulse() {
  return <span className="reader-progress-pulse" aria-hidden="true">
    <i /><i /><i /><i />
  </span>;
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
  const currentMarker = markers.find(marker => marker.isCurrent);
  const currentCenter = `clamp(${markerClearance}px, ${progress}%, 100% - ${markerClearance}px)`;
  const savedTitle = currentMarker ? `${savedLabel} · ${locationLabel(currentMarker.bookmark.location)}` : savedLabel;
  const label = saving ? 'Saving bookmark…' : saved ? savedTitle : 'Bookmark current location';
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
    <button type="button" ref={currentMarker ? undefined : current}
      className="reader-progress-marker reader-progress-dot"
      data-current="true"
      aria-label={saved ? `Current position · ${label}` : label} aria-pressed={saved} aria-disabled={!ready || saving || saved}
      style={{ insetInlineStart: currentCenter }}
      onClick={() => { if (ready && !saving && !saved) onSave(); }}>
      <ProgressPulse />
      <span className="reader-progress-marker-face">
        <Bookmark aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
      </span>
      <Tooltip label={label} placement="below" align={tooltipAlign(width * progress / 100)} />
    </button>
    {groups.map(({ center, markers: grouped }, index) => {
      const [{ bookmark, isCurrent }] = grouped;
      if (grouped.length > 1) return <BookmarkCluster key={bookmark.id} progress={progress} width={width}
        markers={grouped} maxCenter={(groups[index + 1]?.center ?? Infinity) - 24} ready={ready} currentRef={grouped.some(marker => marker.isCurrent) ? current : undefined} onJump={jump} />;

      const location = locationLabel(bookmark.location);
      const title = `${isCurrent ? savedLabel : 'Go to saved bookmark'} · ${location}`;
      return <button type="button" key={bookmark.id} ref={isCurrent ? current : undefined}
        className="reader-progress-marker reader-progress-saved"
        data-current={isCurrent} aria-label={title} aria-pressed={isCurrent || undefined} aria-disabled={isCurrent || undefined}
        disabled={!ready} style={{ insetInlineStart: center }}
        onClick={() => { if (!isCurrent) void jump(bookmark); }}>
        <span className="reader-progress-marker-face"><Bookmark aria-hidden="true" fill="currentColor" /></span>
        <Tooltip label={title} placement="below" align={tooltipAlign(center)} />
      </button>;
    })}
  </div>;
}

export function ReaderProgressRail({ progress, markers, ready, onSeek, onJump }: {
  progress: number;
  markers: SavedMarker[];
  ready: boolean;
  onSeek: (percent: number) => void;
  onJump: (bookmark: LocationBookmark) => Promise<boolean>;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const dragging = useRef(false);
  const [open, setOpen] = useState<string | null>(null);
  useLayoutEffect(() => {
    const element = rail.current;
    if (!element) return;
    const measure = () => setHeight(element.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  const value = preview ?? progress;
  return <div ref={rail} className="reader-progress-rail" aria-label="Reading navigation">
    <div className="reader-progress-rail-track" aria-hidden="true">
      <div style={{ blockSize: `${value}%` }} />
    </div>
    <input type="range" min={0} max={100} step={0.1} value={value}
      aria-label="Seek reading progress" aria-orientation="vertical" aria-valuetext={`${Math.round(value)}% read`} disabled={!ready}
      onPointerDown={() => { dragging.current = true; }}
      onPointerUp={event => {
        if (!dragging.current) return;
        dragging.current = false;
        setPreview(null);
        onSeek(event.currentTarget.valueAsNumber);
      }}
      onPointerCancel={() => { dragging.current = false; setPreview(null); }}
      onBlur={() => { dragging.current = false; setPreview(null); }}
      onChange={event => {
        const next = event.currentTarget.valueAsNumber;
        if (dragging.current) setPreview(next);
        else onSeek(next);
      }} />
    {height > 0 && groupMarkers(markers, height).map(({ center, markers: group }) => {
      const [{ bookmark, isCurrent }] = group;
      const clustered = group.length > 1;
      const expanded = open === bookmark.id;
      const label = clustered ? `${group.length} nearby bookmarks`
        : `Jump from progress rail · ${locationLabel(bookmark.location)}`;
      return <div key={bookmark.id} className="reader-progress-rail-marker" style={{ insetBlockStart: center }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null); }}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !expanded) return;
          event.stopPropagation();
          setOpen(null);
          event.currentTarget.querySelector('button')?.focus();
        }}>
        <button type="button" aria-label={label} title={label} disabled={!ready}
          aria-current={!clustered && isCurrent ? 'location' : undefined}
          aria-expanded={clustered ? expanded : undefined}
          onClick={() => clustered ? setOpen(expanded ? null : bookmark.id) : void onJump(bookmark)}>
          <span aria-hidden="true" className="reader-progress-marker-face">
            {clustered ? group.length : <Bookmark aria-hidden="true" fill="currentColor" />}
          </span>
        </button>
        {expanded && <div className="reader-progress-popover-body" role="group" aria-label={label}
          data-align={center > height / 2 ? 'end' : 'start'}>
          {group.map(marker => <button key={marker.bookmark.id} type="button"
            onClick={async () => {
              if (await onJump(marker.bookmark)) {
                setOpen(null);
                rail.current?.querySelector('input')?.focus({ preventScroll: true });
              }
            }}>{locationLabel(marker.bookmark.location)}</button>)}
        </div>}
      </div>;
    })}
  </div>;
}
