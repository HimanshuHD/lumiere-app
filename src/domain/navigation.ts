import { DOCUMENT_CATEGORIES } from './documents.ts';
import { isReadingStatus, type ReadingStatusFilter } from './reading-status.ts';
import { discoverQuery, parseDiscoverFilters, type DiscoverFilters } from './discover.ts';

export const viewPaths = {
  library: '/', discover: '/discover', bookmarks: '/bookmarks', 'reading-list': '/reading-list', upload: '/upload',
  profile: '/profile', 'my-uploads': '/my-uploads', 'all-documents': '/documents',
  admin: '/admin', 'admin-users': '/admin/users', 'admin-catalog': '/admin/catalog', 'admin-import-controls': '/admin/catalog/import-controls',
  'admin-featured-picks': '/admin/featured-picks', 'admin-categories': '/admin/categories',
} as const;
export type View = keyof typeof viewPaths;
export interface LibraryFilters {
  status?: ReadingStatusFilter;
  search?: string;
  category?: string;
}
export type AppRoute = { kind: 'view'; view: Exclude<View, 'discover' | 'library'> }
  | ({ kind: 'view'; view: 'library' } & LibraryFilters)
  | { kind: 'view'; view: 'discover'; filters?: DiscoverFilters } | { kind: 'reader'; documentId: string; bookmarkId?: string }
  | { kind: 'callback' } | { kind: 'not-found' };
const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isDocumentId(id: string) { return documentIdPattern.test(id); }
/** Path-only bases keep links and OAuth returns on the current origin. */
export function normalizeBase(base: string): string {
  if (!base.startsWith('/') || base.startsWith('//') || /[?#\\%]/.test(base) || base.split('/').some(p => p === '.' || p === '..')) {
    throw new Error('The application base must be an absolute path such as / or /lumiere/.');
  }
  return base === '/' ? '/' : base.replace(/\/+$/, '') + '/';
}
export function routePath(route: Exclude<AppRoute, {kind: 'not-found'}>, base = '/'): string {
  const root = normalizeBase(base);
  const path = route.kind === 'view' ? viewPaths[route.view] : route.kind === 'callback' ? '/auth/callback' : `/read/${route.documentId}${route.bookmarkId ? `/bookmark/${route.bookmarkId}` : ''}`;
  if (route.kind === 'reader' && (!isDocumentId(route.documentId) ||
      (route.bookmarkId !== undefined && !isDocumentId(route.bookmarkId)))) throw new Error('Invalid reader identity.');
  if (route.kind === 'view' && route.view === 'library') {
    const params = new URLSearchParams();
    if (route.status && route.status !== 'all') params.set('status', route.status);
    if (route.search) params.set('search', route.search);
    if (route.category && DOCUMENT_CATEGORIES.some(category => category === route.category)) params.set('category', route.category);
    return params.size ? root + '?' + params : root;
  }
  return root + path.slice(1) + (route.kind === 'view' && route.view === 'discover' ? discoverQuery(route.filters) : '');
}
export function parseRoute(location: string, base = '/'): AppRoute {
  const queryStart = location.indexOf('?');
  const pathname = queryStart === -1 ? location : location.slice(0, queryStart);
  const root = normalizeBase(base);
  if (!pathname.startsWith(root) && pathname !== root.slice(0, -1)) return {kind: 'not-found'};
  const path = '/' + pathname.slice(root.length).replace(/\/+$/, '');
  if (pathname === root.slice(0, -1) || path === '/') {
    const params = new URLSearchParams(queryStart === -1 ? '' : location.slice(queryStart + 1));
    const status = params.get('status');
    const search = params.get('search');
    const category = params.get('category');
    return {
      kind: 'view', view: 'library',
      ...(isReadingStatus(status) && { status }),
      ...(search && { search }),
      ...(category && DOCUMENT_CATEGORIES.some(value => value === category) && { category }),
    };
  }
  if (path === '/auth/callback') return {kind: 'callback'};
  if (path === '/discover' && queryStart !== -1) {
    return {kind: 'view', view: 'discover', filters: parseDiscoverFilters(location.slice(queryStart + 1))};
  }
  for (const [view, value] of Object.entries(viewPaths)) if (path === value) return {kind: 'view', view: view as View};
  const match = /^\/read\/([^/]+)(?:\/bookmark\/([^/]+))?$/.exec(path);
  return match && isDocumentId(match[1]) && (!match[2] || isDocumentId(match[2]))
    ? {kind: 'reader', documentId: match[1], ...(match[2] && { bookmarkId: match[2] })} : {kind: 'not-found'};
}
/** Carry only typed Discover and Library filters through sign-in. */
export function safeReturnPath(value: unknown, base = '/'): string | null {
  if (typeof value !== 'string' || /[#\\]/.test(value) || !value.startsWith('/') || value.startsWith('//')) return null;
  const route = parseRoute(value, base);
  if (value.includes('?') && !(route.kind === 'view' && (route.view === 'discover' || route.view === 'library'))) return null;
  return route.kind === 'view' || route.kind === 'reader' ? routePath(route, base) : null;
}

export function browserRoutePath(route: Exclude<AppRoute, {kind: 'not-found'}>, base: string, hashRoutes: boolean): string {
  if (!hashRoutes) return routePath(route, base);
  if (route.kind === 'callback') return routePath(route, base) + '/';
  return normalizeBase(base) + '#' + routePath(route);
}

export function parseBrowserRoute(pathname: string, hash: string, base: string, hashRoutes: boolean, search = ''): AppRoute {
  const route = parseRoute(pathname, base);
  if (!hashRoutes) return route.kind === 'view' && (route.view === 'discover' || route.view === 'library') ? parseRoute(pathname + search, base) : route;
  if (route.kind === 'callback') return route;
  const root = normalizeBase(base);
  if (pathname !== root && pathname !== root.slice(0, -1)) return {kind: 'not-found'};
  if (!hash || hash === '#') return route;
  const path = safeReturnPath(hash.slice(1));
  return path ? parseRoute(path) : {kind: 'not-found'};
}
