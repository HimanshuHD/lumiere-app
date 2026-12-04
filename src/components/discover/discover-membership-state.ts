import { createContext } from 'react';
import type { DiscoverBook } from '@/domain/discover';

/** Changes confirmed in this Discover visit take precedence over earlier rail responses. */
export const DiscoverMembershipState = createContext<{
  percent: (book: DiscoverBook) => number | undefined;
  started: ReadonlySet<string>;
  saved: ReadonlyMap<string, boolean>;
  record: (id: string, saved: boolean) => void;
}>({ percent: () => undefined, started: new Set(), saved: new Map(), record: () => {} });
