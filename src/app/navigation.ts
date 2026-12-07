import { useSyncExternalStore } from 'react';
import { normalizeBase, parseBrowserRoute, browserRoutePath, type AppRoute, type View } from '@/domain/navigation';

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
    const readerOrigin = !options.replace && route.kind === 'reader' && current.kind === 'view' ? current.view : null;
    window.history[options.replace ? 'replaceState' : 'pushState'](readerOrigin ? { readerOrigin } : null, '', path);
    window.dispatchEvent(new Event(changed));
  }
}

const readerOriginLabels: Partial<Record<View, string>> = {
  discover: 'Discover',
  library: 'library',
  'reading-list': 'Reading List',
  bookmarks: 'Bookmarks',
  'all-documents': 'All Documents',
};

function readerOriginLabel() {
  const state = window.history.state;
  const origin = state?.readerOrigin;
  if (typeof origin === 'string' && Object.prototype.hasOwnProperty.call(readerOriginLabels, origin)) return readerOriginLabels[origin as View];
  if (state?.fromDiscover === true) return 'Discover';
  if (state?.fromFilteredLibrary === true) return 'library';
}

export function readerReturnDestination() {
  return readerOriginLabel() ?? 'library';
}

export function returnFromReader() {
  if (readerOriginLabel()) window.history.back();
  else navigate({ kind: 'view', view: 'library' }, { replace: true });
}
