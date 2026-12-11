import { useState } from 'react';

export function usePageCursor<T>() {
  const [cursors, setCursors] = useState<(T | undefined)[]>([undefined]);
  return {
    cursor: cursors[cursors.length - 1], page: cursors.length,
    previous: () => setCursors(current => current.length > 1 ? current.slice(0, -1) : current),
    next: (value: T) => setCursors(current => [...current, value]),
    reset: () => setCursors([undefined]),
  };
}
