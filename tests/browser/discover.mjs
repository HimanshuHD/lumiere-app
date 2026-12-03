import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchBrowser } from './diagnostics.mjs';

const api = 'http://127.0.0.1:54321';
process.env.VITE_SUPABASE_URL = api;
process.env.VITE_SUPABASE_ANON_KEY = 'discover-test-key';
const account = '53000000-0000-4000-8000-000000000001';
const uploader = '53000000-0000-4000-8000-000000000002';
const user = { id: account, email: 'discover@example.test', user_metadata: {}, app_metadata: {}, aud: 'authenticated', role: 'authenticated' };
const session = {
  access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user,
};
const picks = [
  ['4350bfc7-cd8c-4725-9d1b-9051c7a32866', 'The Silent Observer'],
  ['e488bba3-8393-4b5b-8070-be2ac30da5ae', 'Into the Wild Green'],
  ['5f85fae3-360a-45d9-a9cb-513c302e079e', 'Beyond the Horizon'],
  ['77123519-4519-4883-9e24-b728caec341a', 'Echoes of Empire'],
  ['666d33ce-a9a8-4d2c-9d63-483188180020', 'The Mountain Within'],
].map(([id, title]) => ({
  id, title, origin: 'demo', author: 'QA Author',
  category: 'Fiction', cover_url: null, summary: 'A short synopsis.', reading_time: 2, file_format: 'txt',
}));
const demo = {
  ...picks[0], visibility: 'shared', is_featured: false, created_at: '2026-12-01T00:00:00Z',
  chapters: [{ title: 'First chapter', content: 'Discovery smoke test. '.repeat(30) }], chapter_count: 1,
};
const shared = {
  ...demo, id: '53000000-0000-4000-8000-000000000008', title: 'Shared Astronomy',
  category: 'Science', origin: 'user_upload', uploaded_by: uploader,
};
const categories = [
  { id: 'fiction', slug: 'fiction', label: 'Fiction', sort_order: 10, active: true },
  { id: 'science', slug: 'science', label: 'Science', sort_order: 20, active: true },
  { id: 'others', slug: 'others', label: 'Others', sort_order: 10000, active: true },
];

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await launchBrowser({
  ...(chromiumPath && { executablePath: chromiumPath }),
  args: ['--no-sandbox', '--disable-dev-shm-usage', ...(chromiumPath ? ['--single-process', '--no-zygote'] : [])],
});
let server;
try {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await context.addInitScript(initial => {
    if (location.origin !== 'null') localStorage.setItem('sb-127-auth-token', JSON.stringify(initial));
  }, session);

  const reads = [];
  let libraryReads = 0;
  let saved = false;
  let unavailable = false;
  let failNextList = false;
  let releaseDetails;
  await context.route(`${api}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    let response = [];
    if (path.endsWith('/user')) response = user;
    if (path.endsWith('/profiles')) response = { full_name: 'Discover reader', avatar_url: null };
    if (path.endsWith('/rpc/current_catalog_role')) response = 'user';
    if (path.endsWith('/rpc/list_book_categories')) response = categories;
    if (path.endsWith('/rpc/list_discover_featured_picks')) response = picks;
    if (path.endsWith('/rpc/list_discover_books')) {
      reads.push(body);
      if (failNextList) {
        failNextList = false;
        return route.fulfill({ status: 400, json: { message: 'Synthetic test failure' } });
      }
      const books = [shared, demo].filter(book =>
        (!body.p_category || book.category.toLowerCase() === body.p_category) &&
        (!body.p_format || book.file_format === body.p_format) &&
        (!body.p_origin || book.origin === body.p_origin) &&
        (!body.p_search || book.title.toLowerCase().includes(body.p_search.toLowerCase())),
      );
      response = books.map(({ chapters, uploaded_by, ...book }) => book);
    }
    if (path.endsWith('/rpc/get_discover_book')) {
      if (releaseDetails) await releaseDetails;
      const book = [demo, shared].find(value => value.id === body.p_id);
      if (book && (book !== shared || !unavailable)) {
        response = [{ ...book, can_save: book === shared, is_saved: book === shared && saved }];
      }
    }
    if (path.endsWith('/documents')) {
      libraryReads += 1;
      const id = new URL(request.url()).searchParams.get('id');
      response = id ? [demo, shared].filter(book => `eq.${book.id}` === id) : [demo, shared];
    }
    if (path.endsWith('/document_library_memberships')) {
      if (request.method() === 'POST') {
        assert.deepEqual(body, { user_id: account, document_id: shared.id });
        saved = true;
        return route.fulfill({ status: 204 });
      }
      if (request.method() === 'DELETE') {
        saved = false;
        return route.fulfill({ status: 204 });
      }
      response = saved ? [{ document_id: shared.id }] : [];
    }
    return route.fulfill({ json: response });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(origin);
  const discover = page.getByRole('button', { name: 'Discover', exact: true });
  await discover.waitFor();
  assert.equal(reads.length, 0);
  await discover.click();
  await page.getByRole('heading', { name: 'Featured Picks' }).waitFor();
  const coverTrack = page.getByRole('group', { name: 'Featured book covers' });
  await coverTrack.waitFor();
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const themeToggle = page.getByRole('button', { name: 'Dark theme' });
  for (const theme of ['light', 'dark']) {
    await page.waitForFunction(value => document.documentElement.dataset.appTheme === value, theme);
    await page.waitForFunction(value => {
      const node = document.querySelector('.discover-text-button');
      const expected = value === 'dark' ? 'rgb(18, 47, 34)' : 'rgb(255, 252, 243)';
      return node && getComputedStyle(node).backgroundColor === expected;
    }, theme);
    const violations = await page.evaluate(async () =>
      (await window.axe.run('.discover-page')).violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => ({ target: node.target, detail: node.failureSummary })) })),
    );
    assert.deepEqual(violations, [], `Discover accessibility in ${theme} theme`);
    await themeToggle.click();
  }
  await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).focus();
  assert.equal(await coverTrack.getByRole('button').count(), 5);
  await page.keyboard.press('ArrowRight');
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor();
  assert.equal(await coverTrack.getByRole('button', {name: picks[1].title}).evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Home');

  const science = page.getByRole('button', { name: 'Science', exact: true });
  await science.click();
  await page.waitForURL('**/discover?category=science');
  await page.getByLabel('Book origin').selectOption('user_upload');
  await page.getByLabel('Book format').selectOption('txt');
  await page.getByRole('searchbox').fill('Astronomy');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForURL('**/discover?q=Astronomy&category=science&origin=user_upload&format=txt');
  const sharedCard = page.getByRole('button', { name: /Shared Astronomy/ });
  await sharedCard.waitFor();
  const beforeReload = libraryReads;
  await page.reload();
  await page.getByRole('searchbox').waitFor();
  await sharedCard.waitFor();
  assert.equal(libraryReads, beforeReload, 'Direct Discover visits do not fetch the Library collection');
  assert.equal(await page.getByRole('searchbox').inputValue(), 'Astronomy');
  assert.equal(await science.getAttribute('aria-pressed'), 'true');
  await page.goBack();
  assert.equal(await page.getByRole('searchbox').inputValue(), '');
  await page.goForward();
  assert.equal(await page.getByRole('searchbox').inputValue(), 'Astronomy');

  let unblock;
  releaseDetails = new Promise(resolve => { unblock = resolve; });
  await sharedCard.click();
  const dialog = page.getByRole('dialog', { name: 'Book details' });
  await dialog.getByText('Loading book details…').waitFor();
  unblock();
  releaseDetails = undefined;
  await dialog.getByRole('button', { name: 'Save to My Library' }).click();
  await dialog.getByRole('button', { name: 'Remove from My Library' }).waitFor();
  assert.equal(saved, true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await sharedCard.evaluate(element => element === document.activeElement), true);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByText(shared.title, { exact: true }).first().waitFor();
  await page.goBack();
  await sharedCard.click();
  await dialog.getByRole('button', { name: 'Remove from My Library' }).click();
  await dialog.getByRole('button', { name: 'Save to My Library' }).waitFor();
  assert.equal(saved, false);
  await page.keyboard.press('Escape');

  unavailable = true;
  await sharedCard.click();
  await dialog.getByText('This book is unavailable in Discover.').waitFor();
  assert.equal(await dialog.getByText(shared.title, { exact: true }).count(), 0);
  await page.keyboard.press('Escape');

  failNextList = true;
  await page.getByRole('searchbox').fill('No matches');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByText('Could not load Discover books.').waitFor();
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.getByText('No shared books match these filters.').waitFor();
  await page.getByRole('button', { name: 'Read now' }).click();
  await page.waitForURL(`**/read/${demo.id}`);
  await page.getByRole('button', { name: 'Bookmark document' }).waitFor();

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goBack();
  await coverTrack.waitFor();
  await coverTrack.evaluate(element => element.scrollBy({ left: 180 }));
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor();
  await page.getByRole('button', { name: 'Next all categories' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await context.close();
  console.log('PASS: Discover routing, filtering, keyboard and mobile scrolling, save, open, and recovery states.');
} finally {
  await browser.close();
  await server?.close();
}
