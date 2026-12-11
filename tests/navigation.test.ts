import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserRoutePath, parseBrowserRoute, parseRoute, routePath, safeReturnPath, normalizeBase, viewPaths } from '../src/domain/navigation.ts';
const id = '81000000-0000-4000-8000-000000000001';
test('every view and document identity round trips at root and subdirectory bases', () => {
  for (const base of ['/', '/lumiere/']) {
    for (const view of Object.keys(viewPaths) as (keyof typeof viewPaths)[]) {
      const route = { kind: 'view', view } as const;
      assert.deepEqual(parseRoute(routePath(route, base), base), route);
      const pages = new URL(browserRoutePath(route, base, true), 'https://example.test');
      assert.deepEqual(parseBrowserRoute(pages.pathname, pages.hash, base, true), route);
    }
    assert.deepEqual(parseRoute(routePath({kind:'reader',documentId:id},base),base),{kind:'reader',documentId:id});
    assert.deepEqual(parseRoute(routePath({kind:'callback'},base),base),{kind:'callback'});
  }
});
test('malformed IDs, foreign base prefixes and unknown paths cannot become reader routes', () => {
  for (const p of ['/read/bad','/read/%2F','/read/'+id+'/extra','/unknown']) assert.equal(parseRoute(p).kind,'not-found');
  assert.equal(parseRoute('/lumiere-other/bookmarks','/lumiere/').kind,'not-found');
  assert.deepEqual(parseRoute('/lumiere','/lumiere/'),{kind:'view',view:'library'});
  assert.throws(() => routePath({kind:'reader',documentId:'bad'}));
});
test('OAuth return paths accept only known same-app paths', () => {
  assert.equal(safeReturnPath('/lumiere/read/'+id,'/lumiere/'),'/lumiere/read/'+id);
  for (const p of ['https://evil.test','//evil.test','/\\evil','/lumiere/../profile','/lumiere/auth/callback','/lumiere/profile?next=https://evil.test','/profile',null]) {
    assert.equal(safeReturnPath(p,'/lumiere/'),null);
  }
  for (const base of ['https://site.test/','//site/','/a/../','/a?b','/a%2f']) assert.throws(()=>normalizeBase(base));
});

test('Discover links round trip supported filters on Pages and in local development', () => {
  const filters = { search: '50% & astronomy', category: 'non-fiction', origin: 'demo', format: 'txt' } as const;
  const route = { kind: 'view', view: 'discover', filters } as const;
  const pages = browserRoutePath(route, '/preview/', true);
  assert.equal(pages, '/preview/#/discover?q=50%25+%26+astronomy&category=non-fiction&origin=demo&format=txt');
  assert.deepEqual(parseBrowserRoute('/preview/', pages.slice(pages.indexOf('#')), '/preview/', true), route);
  const local = new URL(browserRoutePath(route, '/', false), 'https://example.test');
  assert.deepEqual(parseBrowserRoute(local.pathname, local.hash, '/', false, local.search), route);
  assert.equal(safeReturnPath('/preview/discover?origin=demo&next=https://example.test', '/preview/'), '/preview/discover?origin=demo');
  assert.equal(safeReturnPath('/preview/discover?origin=private&format=zip&category=..%2Fprofile', '/preview/'), '/preview/discover');
  assert.equal(parseBrowserRoute('/preview/', '#/profile?category=science', '/preview/', true).kind, 'not-found');
});

test('My Library status filters survive Pages and development URLs', () => {
  const route = { kind: 'view', view: 'library', status: 'to_read' } as const;
  assert.equal(browserRoutePath(route, '/preview/', true), '/preview/#/?status=to_read');
  assert.deepEqual(parseBrowserRoute('/preview/', '#/?status=to_read', '/preview/', true), route);
  assert.deepEqual(parseBrowserRoute('/', '', '/', false, '?status=to_read'), route);
  assert.deepEqual(parseRoute('/?status=invalid'), { kind: 'view', view: 'library' });
  assert.deepEqual(parseRoute('/reading-list'), { kind: 'view', view: 'reading-list' });
});

test('My Library search and category round trip without changing the reading status', () => {
  const route = { kind: 'view', view: 'library', status: 'reading', search: 'Space & time', category: 'Science' } as const;
  const pages = browserRoutePath(route, '/preview/', true);
  assert.equal(pages, '/preview/#/?status=reading&search=Space+%26+time&category=Science');
  assert.deepEqual(parseBrowserRoute('/preview/', pages.slice(pages.indexOf('#')), '/preview/', true), route);
  assert.deepEqual(parseBrowserRoute('/', '', '/', false, '?status=reading&search=Space+%26+time&category=Science'), route);
  assert.equal(safeReturnPath('/preview/?search=Space&category=unknown', '/preview/'), '/preview/?search=Space');
});

test('private bookmark routes round trip on Pages and through a safe sign-in return', () => {
  const bookmarkId = '81000000-0000-4000-8000-000000000002';
  const route = { kind: 'reader', documentId: id, bookmarkId } as const;
  const path = routePath(route);
  assert.deepEqual(parseBrowserRoute('/preview/', '#' + path, '/preview/', true), route);
  assert.deepEqual(parseRoute(path), route);
  assert.equal(safeReturnPath(path), path);
  assert.equal(parseRoute(path.replace(bookmarkId, 'invalid')).kind, 'not-found');
  assert.throws(() => routePath({ ...route, bookmarkId: '..' }));
});
