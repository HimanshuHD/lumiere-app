import { useSyncExternalStore } from 'react';
import { normalizeBase, parseBrowserRoute, browserRoutePath, type AppRoute } from '@/domain/navigation';

import { beginPageTransition } from '@/shared/transitions';

export const appBase = normalizeBase(import.meta.env.BASE_URL);
const hashRoutes = import.meta.env.MODE === 'pages';
const changed = 'lumiere:navigation';
function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener); window.addEventListener(changed, listener);
  return () => { window.removeEventListener('hashchange', listener); window.removeEventListener('popstate', listener); window.removeEventListener(changed, listener); };
}
const snapshot = () => window.location.pathname + window.location.search + window.location.hash;
export function useAppRoute() {
  useSyncExternalStore(subscribe, snapshot);
  return parseBrowserRoute(window.location.pathname, window.location.hash, appBase, hashRoutes, window.location.search);
}
export function navigate(route: Exclude<AppRoute, {kind: 'not-found'}>, options: {replace?: boolean; transition?: boolean} = {}) {
  const path = browserRoutePath(route, appBase, hashRoutes);
  if (snapshot() !== path) {
    if (options.transition !== false) beginPageTransition();
    const current = parseBrowserRoute(window.location.pathname, window.location.hash, appBase, hashRoutes, window.location.search);
    const fromFilteredLibrary = !options.replace && route.kind === 'reader' && current.kind === 'view' &&
      (current.view === 'reading-list' || (current.view === 'library' && !!current.status && current.status !== 'all'));
    const fromDiscover = !options.replace && route.kind === 'reader' && current.kind === 'view' && current.view === 'discover';
    window.history[options.replace ? 'replaceState' : 'pushState'](fromDiscover || fromFilteredLibrary ? { fromDiscover, fromFilteredLibrary } : null, '', path);
    window.dispatchEvent(new Event(changed));
  }
}

export function readerReturnDestination() {
  return window.history.state?.fromDiscover === true ? 'Discover' : 'library';
}

export function readerReturnsByHistory() {
  return window.history.state?.fromDiscover === true || window.history.state?.fromFilteredLibrary === true;
}
