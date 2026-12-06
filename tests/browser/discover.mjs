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
  ['5f85fae3-360a-45d9-a9cb-513c302e079e', 'Beyond the Horizon and Across the Endless Sea to the Distant Mountains'],
  ['77123519-4519-4883-9e24-b728caec341a', 'Echoes of Empire'],
  ['666d33ce-a9a8-4d2c-9d63-483188180020', 'The Mountain Within'],
].map(([id, title], index) => ({
  id, title, origin: 'demo', author: 'QA Author',
  category: 'Fiction', cover_url: null, summary: index === 0 ? 'A long synopsis. '.repeat(160) : 'A short synopsis.', reading_time: 2, file_format: 'txt',
}));
const demo = {
  ...picks[0], visibility: 'shared', is_featured: false, created_at: '2026-12-01T00:00:00Z',
  chapters: [{ title: 'First chapter', content: 'Discovery smoke test. '.repeat(30) }], chapter_count: 1,
};
const shared = {
  ...demo, id: '53000000-0000-4000-8000-000000000008', title: 'Shared Astronomy',
  category: 'Science', origin: 'user_upload', uploaded_by: uploader,
};
const ownUpload = { ...shared, id: '53000000-0000-4000-8000-000000000009', title: 'My Astronomy Notes', uploaded_by: account, file_format: 'pdf' };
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
    window.hoverNotes = [];
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = createOscillator.call(this);
      const note = {};
      window.hoverNotes.push(note);
      const setFrequency = oscillator.frequency.setValueAtTime.bind(oscillator.frequency);
      oscillator.frequency.setValueAtTime = (value, time) => {
        note.pitch = value;
        return setFrequency(value, time);
      };
      return oscillator;
    };
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = createGain.call(this);
      const note = window.hoverNotes.at(-1);
      if (note) {
        const ramp = gain.gain.exponentialRampToValueAtTime.bind(gain.gain);
        gain.gain.exponentialRampToValueAtTime = (value, time) => {
          note.peak = Math.max(note.peak || 0, value);
          return ramp(value, time);
        };
      }
      return gain;
    };
  }, session);

  const reads = [];
  let libraryReads = 0;
  let saved = false;
  let demoSaved = false;
  const statuses = new Map();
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
    if (path.endsWith('/rpc/list_discover_featured_picks')) response = picks.map((book, index) => index === 3 ? shared : book);
    if (path.endsWith('/rpc/list_discover_home_rails')) {
      response = [
        { ...demo, rail_key: 'demo', rail_title: 'Demo Stories' },
        { ...shared, rail_key: 'category-science', rail_title: 'Science' },
        { ...ownUpload, rail_key: 'category-science', rail_title: 'Science' },
        { ...demo, rail_key: 'category-fiction', rail_title: 'Fiction' },
      ];
    }
    if (path.endsWith('/rpc/get_discover_save_states')) {
      response = body.p_ids.filter(id => id !== shared.id || !unavailable)
        .map(id => ({ id, can_save: id === shared.id, is_saved: id === shared.id && saved }));
    }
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
    if (path.endsWith('/reading_progress')) {
      response = [{ id: ownUpload.id, user_id: account, document_id: ownUpload.id, scroll_percent: 0.4 }];
    }
    if (path.endsWith('/document_reading_statuses')) {
      response = Array.from(statuses, ([document_id, status]) => ({ document_id, status }));
    }
    if (path.endsWith('/rpc/change_document_reading_status')) {
      const { p_user_id, p_document_id, p_action } = body;
      assert.equal(p_user_id, account);
      if (p_action === 'clear') statuses.delete(p_document_id);
      else {
        if (p_action !== 'opened' || statuses.get(p_document_id) !== 'finished') {
          statuses.set(p_document_id, p_action === 'opened' ? 'reading' : p_action);
        }
        if (p_document_id === demo.id) demoSaved = true;
        if (p_document_id === shared.id) saved = true;
      }
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/documents')) {
      const params = new URL(request.url()).searchParams;
      if (params.get('select') === 'id,chapter_count') {
        response = [{ id: ownUpload.id, chapter_count: ownUpload.chapter_count }];
      } else {
        libraryReads += 1;
        const id = params.get('id');
        response = id ? [demo, shared].filter(book => `eq.${book.id}` === id) : [demo, shared];
      }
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
      response = [saved && { document_id: shared.id }, demoSaved && { document_id: demo.id }].filter(Boolean);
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
  await coverTrack.locator('.discover-pick[data-position="0"]').hover();
  await page.waitForFunction(() => window.hoverNotes.length > 0);

  const featureTitle = page.locator('.discover-feature-title h3');
  await featureTitle.hover();
  assert.equal(await page.getByRole('tooltip').count(), 0, 'A title that fits does not show a tooltip');
  const longTitle = coverTrack.getByRole('button', { name: picks[2].title });
  await longTitle.click();
  await featureTitle.hover();
  await page.getByRole('tooltip', { name: picks[2].title }).waitFor();
  await coverTrack.getByRole('button', { name: picks[0].title }).click();
  const summary = page.locator('.discover-feature-summary');
  const layout = await summary.evaluate(node => ({
    clamp: getComputedStyle(node).webkitLineClamp,
    lines: node.clientHeight / parseFloat(getComputedStyle(node).lineHeight),
    clipped: node.scrollHeight > node.clientHeight,
  }));
  assert.equal(layout.clamp, '4');
  assert.ok(layout.clipped && Math.abs(layout.lines - 4) < 0.1);
  await page.getByRole('heading', { name: 'Demo Stories', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Science', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Fiction', exact: true }).waitFor();
  const recent = page.getByRole('region', { name: 'Recently added' });
  const categoryTile = page.locator('#discover-categories .discover-category').filter({ hasText: 'Science' });
  const firstBookTile = recent.locator('.discover-book-card').first();
  const featuredTile = coverTrack.locator('.discover-pick[data-position="0"]');
  const itemAppearance = tile => tile.evaluate(element => {
    const { backgroundColor, borderColor, boxShadow, translate } = getComputedStyle(element);
    return { backgroundColor, borderColor, boxShadow, translate };
  });
  for (const tile of [categoryTile, firstBookTile, featuredTile]) {
    await tile.waitFor();
    assert.notEqual((await itemAppearance(tile)).boxShadow, 'none');
  }
  // This document has already been clicked above. Open a fresh Discover document
  // to check that a hover alone cannot play audio.
  await page.reload();
  await categoryTile.hover();
  assert.equal(await page.evaluate(() => window.hoverNotes.length), 0);
  assert.equal((await itemAppearance(categoryTile)).translate, 'none');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const tile of [categoryTile, firstBookTile, featuredTile]) {
    const priorPops = await page.evaluate(() => window.hoverNotes.length);
    await tile.hover();
    await page.waitForFunction(() => {
      const item = [...document.querySelectorAll('.discover-pick:hover, .discover-category:hover, .discover-book-card:hover')].at(-1);
      return item && getComputedStyle(item).translate.startsWith('0px -5px');
    });
    assert.equal((await itemAppearance(tile)).borderColor, 'rgb(128, 80, 25)');
    await page.waitForFunction(previous => window.hoverNotes.length === previous + 1, priorPops);
    if (tile === categoryTile) {
      const label = tile.locator('span').last();
      await label.hover();
      assert.equal(await page.evaluate(() => window.hoverNotes.length), priorPops + 1);
    }
  }
  async function hear(tile) {
    await page.mouse.move(4, 4);
    // Allow the quiet previous note to finish before measuring another hover.
    await page.waitForTimeout(110);
    const before = await page.evaluate(() => window.hoverNotes.length);
    await tile.hover();
    await page.waitForFunction(count => window.hoverNotes.length > count, before);
    return page.evaluate(() => window.hoverNotes.at(-1));
  }
  const categoryRail = page.locator('#discover-categories');
  const lowNote = await hear(categoryRail.getByRole('button', { name: 'All', exact: true }));
  const highNote = await hear(categoryRail.getByRole('button', { name: 'Others', exact: true }));
  const buttonNote = await hear(page.getByRole('button', { name: 'Search', exact: true }));
  assert.ok(highNote.pitch > lowNote.pitch && highNote.peak > lowNote.peak);
  assert.ok(buttonNote.peak < lowNote.peak);
  assert.equal(await categoryRail.locator('.discover-rail-track').evaluate(track => parseFloat(getComputedStyle(track).gap)), 12.4);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(4, 4);
  const scienceRail = page.getByRole('region', { name: 'Science', exact: true });
  const ownedCard = scienceRail.locator('article').filter({ hasText: ownUpload.title });
  await ownedCard.getByText('My Upload', { exact: true }).waitFor();
  assert.equal(await ownedCard.locator('.discover-card-save').count(), 0);
  const saveButton = scope => scope.getByRole('button', { name: /Add to (?:My )?Library: Shared Astronomy/i });
  const removeButton = scope => scope.getByRole('button', { name: /Remove from (?:My )?Library: Shared Astronomy/i });
  const detailsTarget = recent.getByRole('button', { name: /^Shared Astronomy/ });
  await detailsTarget.hover();
  assert.equal(await page.getByRole('tooltip').count(), 0, 'Rail cards have no hover tooltip');
  const chipSurface = button => button.evaluate(node => getComputedStyle(node).backgroundColor);
  assert.equal(await chipSurface(saveButton(recent)), 'rgb(255, 252, 243)');
  await saveButton(recent).hover();
  assert.equal(await chipSurface(saveButton(recent)), 'rgb(234, 230, 215)');
  await saveButton(recent).click();
  const undo = recent.getByRole('button', { name: 'Added to library Undo: Shared Astronomy' });
  assert.equal(await chipSurface(undo), 'rgb(234, 230, 215)');
  await undo.click();
  await saveButton(recent).click();
  await undo.waitFor();
  await removeButton(recent).waitFor();
  await page.mouse.move(4, 4);
  assert.equal(await chipSurface(removeButton(recent)), 'rgb(255, 252, 243)');
  await removeButton(recent).hover();
  assert.equal(await chipSurface(removeButton(recent)), 'rgb(234, 230, 215)');
  await removeButton(scienceRail).waitFor();
  await removeButton(scienceRail).click();
  await saveButton(recent).waitFor();

  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const themeToggle = page.getByRole('button', { name: 'Dark theme' });
  const importTrigger = page.getByRole('button', { name: 'Import Books', exact: true });
  const accountTrigger = page.getByRole('button', { name: 'Discover reader', exact: true });
  const controlStyle = trigger => trigger.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { backgroundColor, borderColor, color } = getComputedStyle(element);
    return [backgroundColor, borderColor, color];
  });
  for (const theme of ['light', 'dark']) {
    await page.waitForFunction(value => document.documentElement.dataset.appTheme === value, theme);
    await page.waitForFunction(value => {
      const node = document.querySelector('.discover-text-button');
      const expected = value === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
      return node && getComputedStyle(node).backgroundColor === expected;
    }, theme);
    const violations = await page.evaluate(async () =>
      (await window.axe.run('.discover-page')).violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => ({ target: node.target, detail: node.failureSummary })) })),
    );
    assert.deepEqual(violations, [], `Discover accessibility in ${theme} theme`);
    const palette = await page.evaluate(() => {
      const color = selector => getComputedStyle(document.querySelector(selector)).backgroundColor;
      return [color('.app-header'), color('.app-footer'), color('.discover-primary')];
    });
    assert.deepEqual(palette, theme === 'dark'
      ? ['rgb(0, 0, 0)', 'rgb(0, 0, 0)', 'rgb(235, 180, 118)']
      : ['rgb(255, 255, 255)', 'rgb(255, 255, 255)', 'rgb(128, 80, 25)']);
    const categoryPalette = await itemAppearance(categoryTile);
    assert.equal(categoryPalette.backgroundColor, theme === 'dark' ? 'rgb(23, 56, 41)' : 'rgb(255, 252, 243)');
    assert.equal(categoryPalette.borderColor, theme === 'dark' ? 'rgb(83, 103, 88)' : 'rgb(215, 204, 175)');
    const readWithProgress = ownedCard.getByRole('button', { name: 'Continue Reading 40%', exact: true });
    await readWithProgress.waitFor();
    const cardPalette = await ownedCard.evaluate(card => {
      const style = (selector, pseudo) => getComputedStyle(card.querySelector(selector), pseudo);
      const read = style('.discover-book-read');
      return {
        surface: getComputedStyle(card).backgroundColor,
        border: getComputedStyle(card).borderColor,
        title: style('.discover-book-copy strong').color,
        author: style('.discover-book-author').color,
        category: style('.discover-book-meta b').color,
        fade: style('.discover-cover', '::after').backgroundImage,
        read: read.backgroundImage,
        readInk: read.color,
        badge: style('.discover-own-upload').backgroundColor,
      };
    });
    const dark = theme === 'dark';
    const surface = dark ? 'rgb(8, 39, 27)' : 'rgb(255, 252, 243)';
    assert.equal(cardPalette.surface, surface);
    assert.equal(cardPalette.border, dark ? 'rgb(231, 212, 161)' : 'rgb(215, 204, 175)');
    assert.equal(cardPalette.title, dark ? 'rgb(255, 244, 223)' : 'rgb(36, 44, 33)');
    assert.equal(cardPalette.author, dark ? 'rgb(255, 244, 223)' : 'rgb(85, 89, 75)');
    assert.equal(cardPalette.category, dark ? 'rgb(255, 209, 115)' : 'rgb(128, 80, 25)');
    assert.ok(cardPalette.fade.includes(surface));
    assert.equal(cardPalette.badge, surface);
    assert.equal(cardPalette.readInk, dark ? 'rgb(9, 39, 26)' : 'rgb(255, 255, 255)');
    assert.ok(cardPalette.read.includes(dark ? 'rgb(255, 201, 96) 40%' : 'rgb(128, 80, 25) 40%'));
    assert.ok(cardPalette.read.includes(dark ? 'rgb(248, 234, 208) 40%' : 'rgb(36, 44, 33) 40%'));
    const [chrome, , primary] = palette;
    const [border, ink, hover, activeInk] = theme === 'dark'
      ? ['rgb(54, 82, 65)', 'rgb(209, 211, 187)', 'rgb(18, 47, 34)', 'rgb(35, 25, 15)']
      : ['rgb(215, 204, 175)', 'rgb(36, 44, 33)', 'rgb(248, 244, 233)', 'rgb(255, 255, 255)'];
    for (const trigger of [themeToggle, importTrigger, accountTrigger]) {
      await page.mouse.move(4, 4);
      assert.deepEqual(await controlStyle(trigger), [chrome, border, ink]);
      await trigger.hover();
      assert.deepEqual(await controlStyle(trigger), [hover, border, ink]);
      if (trigger === themeToggle) continue;
      await trigger.click();
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(await controlStyle(trigger), [primary, primary, activeInk]);
      await page.keyboard.press('Escape');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.deepEqual(await controlStyle(trigger), [hover, border, ink]);
    }
    const caption = coverTrack.locator('[data-position="0"] .discover-pick-caption');
    const captionStyle = await caption.evaluate(element => {
      const { position, backgroundImage, boxShadow } = getComputedStyle(element);
      return { position, backgroundImage, boxShadow };
    });
    assert.equal(captionStyle.position, 'absolute');
    assert.ok(captionStyle.backgroundImage.includes(chrome));
    assert.ok(captionStyle.boxShadow.includes(chrome));
    assert.equal(await page.locator('#discover-categories').evaluate(element => getComputedStyle(element).scrollbarWidth), 'none');
    await themeToggle.click();
  }
  await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).focus();
  assert.equal(await coverTrack.locator('.discover-pick-select').count(), 5);
  await page.keyboard.press('ArrowRight');
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor();
  assert.equal(await coverTrack.getByRole('button', {name: picks[1].title}).evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Home');

  await page.getByRole('button', { name: 'Play Featured Picks autoplay' }).waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const farRightCover = coverTrack.getByRole('button', { name: picks[2].title });
  await page.evaluate(() => {
    const track = document.querySelector('.discover-feature-track');
    window.featuredTurn = new Promise(resolve => {
      const selected = new Set();
      let widest = 0;
      const sample = () => {
        selected.add(track.querySelector('[aria-pressed="true"]').closest('[data-pick]').dataset.pick);
        widest = Math.max(widest, document.documentElement.scrollWidth);
        if (!selected.has('2') || track.getAnimations({ subtree: true }).length) requestAnimationFrame(sample);
        else resolve({ selected: [...selected], widest });
      };
      requestAnimationFrame(sample);
    });
  });
  await farRightCover.click();
  await coverTrack.getByRole('button', { name: picks[2].title, pressed: true }).waitFor();
  const turn = await page.evaluate(() => window.featuredTurn);
  assert.ok(turn.selected.every(index => index === '0' || index === '2'), 'A two-place selection takes one turn');
  assert.ok(turn.widest <= 1360, 'Moving cards do not create horizontal page overflow');
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => {
    const active = document.querySelector('.discover-pick[data-position="0"]');
    return active && !active.getAnimations().length;
  });
  const geometry = await coverTrack.evaluate(track => {
    const card = track.querySelector('[data-position="0"]');
    const neighbor = track.querySelector('[data-position="1"]');
    const outer = track.querySelector('[data-position="2"]');
    const centered = card.getBoundingClientRect();
    const adjacent = neighbor.getBoundingClientRect();
    const far = outer.getBoundingClientRect();
    const stage = track.getBoundingClientRect();
    return {
      width: card.offsetWidth,
      height: card.offsetHeight,
      topSpace: centered.top - stage.top,
      bottomSpace: stage.bottom - centered.bottom,
      gutter: innerWidth - stage.right,
      adjacentHeight: adjacent.height,
      farHeight: far.height,
      adjacentVisibleWidth: adjacent.right - centered.right,
      farVisibleWidth: far.right - adjacent.right,
    };
  });
  assert.ok(geometry.width < 308 && geometry.height < 425, 'The featured card is smaller at desktop width');
  assert.ok(geometry.topSpace >= 24 && geometry.bottomSpace >= 24);
  assert.ok(Math.abs(geometry.topSpace - geometry.bottomSpace) <= 1, 'The selected cover is vertically centered');
  assert.ok(geometry.adjacentHeight < geometry.height && geometry.farHeight < geometry.adjacentHeight);
  assert.ok(geometry.adjacentVisibleWidth > 110 && geometry.farVisibleWidth > 110, 'Side covers expose enough artwork');
  assert.ok(geometry.gutter >= 40, 'The carousel retains the Discover page gutter');
  await coverTrack.locator('[data-position="0"] .discover-pick-select').focus();
  await page.keyboard.press('Home');
  await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).waitFor();

  const rightCover = coverTrack.getByRole('button', { name: picks[1].title });
  await rightCover.click();
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-pick]')).some(card => card.getAnimations().length));
  await page.keyboard.press('Home');
  await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).waitFor();

  const playAutoplay = page.getByRole('button', { name: 'Play Featured Picks autoplay' });
  const pauseAutoplay = page.getByRole('button', { name: 'Pause Featured Picks autoplay' });
  await playAutoplay.click();
  await rightCover.hover();
  await page.waitForTimeout(4300);
  assert.equal(await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).count(), 1);
  await page.mouse.move(4, 4);
  const resumedAt = Date.now();
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor({ timeout: 6500 });
  assert.ok(Date.now() - resumedAt >= 3800, 'Autoplay should give each featured book four seconds');
  await pauseAutoplay.click();
  await page.mouse.move(4, 4);
  await page.waitForTimeout(4300);
  assert.equal(await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).count(), 1);

  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).focus();
  await page.keyboard.press('Home');
  await coverTrack.getByRole('button', { name: picks[0].title, pressed: true }).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-pick]')).some(card =>
    card.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => frame.transform?.includes('-355px'))),
  ));
  await page.keyboard.press('ArrowLeft');
  const featured = page.getByRole('region', { name: 'Featured Picks' });
  await coverTrack.getByRole('button', { name: /Shared Astronomy/, pressed: true }).waitFor();
  await saveButton(featured).first().click();
  await removeButton(recent).waitFor();
  await removeButton(featured).first().click();
  await saveButton(recent).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await coverTrack.getByRole('button', { name: /Shared Astronomy/, pressed: true }).focus();
  await page.keyboard.press('Home');

  const science = page.getByRole('button', { name: 'Science', exact: true });
  await science.click();
  await page.waitForURL('**/discover?category=science');
  await page.getByLabel('Book origin').selectOption('user_upload');
  await page.getByLabel('Book format').selectOption('txt');
  await page.getByRole('searchbox').fill('Astronomy');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForURL('**/discover?q=Astronomy&category=science&origin=user_upload&format=txt');
  const sharedCard = page.getByRole('region', { name: 'Discover results' }).getByRole('button', { name: /^Shared Astronomy/ });
  await sharedCard.waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Demo Stories', exact: true }).count(), 0);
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
  assert.equal(statuses.has(shared.id), false, 'Opening details leaves reading status unset');
  await dialog.getByRole('button', { name: 'Want to Read', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove from My Library' }).waitFor();
  assert.equal(saved, true);
  assert.equal(statuses.get(shared.id), 'to_read');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await sharedCard.evaluate(element => element === document.activeElement), true);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByText(shared.title, { exact: true }).first().waitFor();
  await page.goBack();
  await sharedCard.click();
  await dialog.getByRole('button', { name: 'Remove from My Library' }).click();
  await dialog.getByRole('button', { name: 'Add to My Library' }).waitFor();
  assert.equal(saved, false);
  await page.keyboard.press('Escape');

  unavailable = true;
  const filtered = page.getByRole('region', { name: 'Discover results' });
  await saveButton(filtered).click();
  await filtered.getByRole('alert').getByText('Could not update My Library. Please try again.').waitFor();
  assert.equal(saved, false);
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
  await page.locator('.discover-feature-copy').getByRole('button', { name: 'Read now' }).click();
  await page.waitForURL(`**/read/${demo.id}`);
  await page.getByRole('button', { name: 'Bookmark document' }).waitFor();
  const bookActions = page.getByRole('button', { name: 'Book actions', exact: true });
  await bookActions.click();
  const readerStatus = page.getByRole('combobox', { name: `Reading status for ${demo.title}` });
  await page.waitForFunction(label => document.querySelector(`select[aria-label="${label}"]`)?.value === 'reading',
    `Reading status for ${demo.title}`);
  await readerStatus.selectOption('finished');
  await page.waitForFunction(label => document.querySelector(`select[aria-label="${label}"]`)?.value === 'finished',
    `Reading status for ${demo.title}`);

  await page.getByRole('button', { name: 'Close book actions', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Discover', exact: true }).click();
  await page.waitForURL('**/discover?q=No+matches&category=science&origin=user_upload&format=txt');
  await page.locator('.discover-feature-copy').getByRole('button', { name: 'Read now' }).click();
  await page.waitForURL(`**/read/${demo.id}`);
  await bookActions.click();
  await readerStatus.waitFor();
  await page.waitForFunction(label => document.querySelector(`select[aria-label="${label}"]`)?.value === 'finished',
    `Reading status for ${demo.title}`);
  await page.goBack();
  await page.waitForURL('**/discover?q=No+matches&category=science&origin=user_upload&format=txt');
  await page.setViewportSize({ width: 375, height: 800 });
  await coverTrack.waitFor();
  await coverTrack.evaluate(element => element.scrollBy({ left: 180 }));
  await coverTrack.getByRole('button', { name: picks[1].title, pressed: true }).waitFor();
  await page.getByRole('button', { name: 'Next all categories' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await context.close();
  console.log('PASS: Discover palette, carousel clicks and autoplay, filtering, keyboard and mobile scrolling, save, open, and recovery states.');
} finally {
  await browser.close();
  await server?.close();
}
