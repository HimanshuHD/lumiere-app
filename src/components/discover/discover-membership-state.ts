import { createContext } from 'react';

/** Changes confirmed in this Discover visit take precedence over earlier rail responses. */
export const DiscoverMembershipState = createContext<{
  saved: ReadonlyMap<string, boolean>;
  record: (id: string, saved: boolean) => void;
}>({ saved: new Map(), record: () => {} });
