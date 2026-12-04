import { createContext } from 'react';

/** Changes confirmed in this Discover visit take precedence over earlier rail responses. */
export const DiscoverMembershipState = createContext<{
  started: ReadonlySet<string>;
  saved: ReadonlyMap<string, boolean>;
  record: (id: string, saved: boolean) => void;
}>({ started: new Set(), saved: new Map(), record: () => {} });
