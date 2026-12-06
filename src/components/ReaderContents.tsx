import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';

export interface ReaderContentsEntry {
  title: string;
  target: string | number | null;
  page?: number;
  children?: ReaderContentsEntry[];
}

export function ReaderContents({ entries, score, onNavigate, open }: {
  entries: ReaderContentsEntry[];
  score: (entry: ReaderContentsEntry) => number;
  onNavigate: (target: string | number) => void;
  open: boolean;
}) {
  const id = useId();
  const hasBranches = entries.some(entry => Boolean(entry.children?.length));
  const scrollport = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  let active = '';
  let bestScore = 0;
  let bestDepth = 0;

  function findActive(nodes: ReaderContentsEntry[], parent: string, depth: number) {
    nodes.forEach((entry, index) => {
      const path = `${parent}${index}`;
      const rank = score(entry);
      if (rank > bestScore || (rank > 0 && rank === bestScore && depth > bestDepth)) {
        active = path;
        bestScore = rank;
        bestDepth = depth;
      }
      if (entry.children) findActive(entry.children, `${path}.`, depth + 1);
    });
  }
  findActive(entries, '', 0);

  useEffect(() => {
    if (!active) return;
    // Reopen a manually collapsed ancestor when navigation moves to a new entry.
    setExpanded(current => {
      const closedAncestors = Object.keys(current).filter(path => !current[path] && (active === path || active.startsWith(`${path}.`)));
      if (!closedAncestors.length) return current;
      const next = { ...current };
      closedAncestors.forEach(path => { delete next[path]; });
      return next;
    });
  }, [active]);

  useLayoutEffect(() => {
    if (!open || !scrollport.current) return;
    const viewport = scrollport.current;
    const item = viewport.querySelector('[aria-current="location"]');
    if (!item?.getClientRects().length) return;
    const area = viewport.getBoundingClientRect();
    const bounds = item.getBoundingClientRect();
    if (bounds.top < area.top) viewport.scrollTop += bounds.top - area.top;
    else if (bounds.bottom > area.bottom) viewport.scrollTop += bounds.bottom - area.bottom;
  }, [active, expanded, open]);

  function renderList(nodes: ReaderContentsEntry[], parent = '') {
    return <ol className={parent ? 'reader-contents-list reader-contents-nested' : 'reader-contents-list'}>
      {nodes.map((entry, index) => {
        const path = `${parent}${index}`;
        const children = entry.children ?? [];
        const isExpanded = expanded[path] ?? (active === path || active.startsWith(`${path}.`));
        const branchId = `${id}-${path}`;
        return (
          <li key={path}>
            <div className="reader-contents-row">
              {children.length > 0 ? (
                <button type="button" className="reader-contents-disclosure"
                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${entry.title}`}
                  aria-expanded={isExpanded} aria-controls={branchId}
                  onClick={() => setExpanded(current => ({ ...current, [path]: !isExpanded }))}>
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
              ) : hasBranches && <span className="reader-contents-disclosure-space" />}
              <button type="button" className="reader-contents-location" disabled={entry.target === null}
                aria-current={active === path ? 'location' : undefined}
                onClick={() => { if (entry.target !== null) onNavigate(entry.target); }}>
                <span>{entry.title}</span>
                {entry.page !== undefined && <span>{entry.page}</span>}
              </button>
            </div>
            {children.length > 0 && <div id={branchId} hidden={!isExpanded}>{isExpanded && renderList(children, `${path}.`)}</div>}
          </li>
        );
      })}
    </ol>;
  }

  return <div className="reader-contents-scrollport" ref={scrollport} tabIndex={open ? 0 : -1}
    role="region" aria-label="Contents entries">
    {entries.length ? renderList(entries) : <p className="p-2 text-sm">No contents available for this book.</p>}
  </div>;
}
