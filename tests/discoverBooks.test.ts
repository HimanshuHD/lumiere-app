import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const owner = '53000000-0000-4000-8000-000000000001';
const reader = '53000000-0000-4000-8000-000000000002';
const admin = '53000000-0000-4000-8000-000000000003';
const id = (number: number) => `53000000-0000-4000-8000-${String(100 + number).padStart(12, '0')}`;

test('Discover filters and paginates eligible metadata, even for an administrator', async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const file of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
    }
    await db.exec(readFileSync(new URL('../supabase/seeds/demo.sql', import.meta.url), 'utf8'));
    await db.query(
      "INSERT INTO auth.users (id, raw_app_meta_data) VALUES ($1, '{}'), ($2, '{}'), ($3, '{\"role\":\"admin\"}')",
      [owner, reader, admin],
    );
    await db.query(`
      INSERT INTO public.documents
        (id, title, author, category, uploaded_by, origin, visibility, source_identity, file_storage_path, file_format, created_at)
      SELECT id, 'Galaxy atlas ' || n || CASE WHEN n = 4 THEN ' %' ELSE '' END,
        'Sample Author', 'Science', CASE WHEN n > 3 THEN $2::uuid END,
        CASE WHEN n <= 3 THEN 'catalog_import' ELSE 'user_upload' END,
        CASE WHEN n = 5 THEN 'private' ELSE 'shared' END,
        CASE WHEN n <= 3 THEN 'test:discover-' || n END,
        CASE WHEN n <= 3 THEN 'catalog/' ELSE $2::text || '/' END || n || '.epub',
        'epub', CASE WHEN n = 25 THEN NULL ELSE '2026-12-03'::timestamptz END
      FROM unnest($1::uuid[]) WITH ORDINALITY AS entry(id, n)
    `, [Array.from({ length: 25 }, (_, index) => id(index + 1)), owner]);

    async function signIn(account: string) {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [account]);
      await db.exec('SET ROLE authenticated');
    }
    async function list(...filters: [string, string, string, string]) {
      return (await db.query<{id: string; created_at: string}>(
        'SELECT id, created_at::text FROM public.list_discover_books($1, $2, $3, $4)', filters,
      )).rows;
    }
    async function details(bookId: string) {
      return (await db.query<{id: string; can_save: boolean; is_saved: boolean}>(
        'SELECT * FROM public.get_discover_book($1)', [bookId],
      )).rows;
    }

    const rails = () => db.query<{ rail_key: string; id: string; origin: string }>('SELECT * FROM public.list_discover_home_rails()');
    const saveStates = (ids: string[]) => db.query<{ id: string; can_save: boolean; is_saved: boolean }>(
      'SELECT * FROM public.get_discover_save_states($1)', [ids],
    );

    await db.exec('SET ROLE anon');
    await assert.rejects(list('', '', '', ''), { code: '42501' });
    await assert.rejects(details(id(4)), { code: '42501' });

    await assert.rejects(rails(), { code: '42501' });
    await assert.rejects(saveStates([id(4)]), { code: '42501' });

    await signIn(reader);
    const before = await details(id(2));
    assert.equal(before[0].id, id(2));
    await signIn(admin);
    await db.exec(`
      SELECT public.set_catalog_edition_state('test:discover-2', 'active', 'unlisted', 'Unlisted test');
      SELECT public.set_catalog_edition_state('test:discover-3', 'active', 'blocked', 'Blocked test');
    `);

    for (const account of [owner, reader, admin]) {
      await signIn(account);
      assert.deepEqual(await details(id(2)), []);
      assert.deepEqual(await details(id(3)), []);
      assert.deepEqual(await details(id(5)), []);
      const { rows } = await rails();
      const demo = rows.filter(row => row.rail_key === 'demo');
      assert.ok(demo.length > 0 && demo.every(row => row.origin === 'demo'));
      assert.equal(new Set(rows.map(row => row.rail_key)).size, 3);
      const science = rows.filter(row => row.rail_key === 'category-science');
      assert.deepEqual(science.map(row => row.id), Array.from({ length: 12 }, (_, index) => id(24 - index)));
      const hidden = new Set([id(2), id(3), id(5)]);
      assert.ok(rows.every(row => !hidden.has(row.id)));
      const states = (await saveStates([id(2), id(3), id(4), id(5)])).rows;
      assert.deepEqual(states, [{ id: id(4), can_save: account !== owner, is_saved: false }]);
      assert.ok((await list('', '', 'demo', 'txt')).length > 0);
      assert.deepEqual(await list('Galaxy atlas 2', 'history', '', ''), []);
      assert.deepEqual(await list('', 'science', 'catalog_import', 'pdf'), []);
      assert.deepEqual((await list(' SAMPLE AUTHOR ', 'science', 'catalog_import', 'epub')).map(row => row.id), [id(1)]);
      assert.deepEqual((await list('%', '', '', '')).map(row => row.id), [id(4)]);
    }

    await signIn(reader);
    const page = await list('Galaxy', 'science', 'user_upload', 'epub');
    assert.equal(page.length, 17);
    const cursor = page[15];
    const next = (await db.query<{id: string}>(
      "SELECT id FROM public.list_discover_books('Galaxy', 'science', 'user_upload', 'epub', $1, $2)",
      [cursor.created_at, cursor.id],
    )).rows.map(row => row.id);
    assert.deepEqual(next, [8, 7, 6, 4, 25].map(id));

    const [book] = await details(id(4));
    assert.deepEqual(Object.keys(book).sort(), [
      'id', 'title', 'author', 'category', 'cover_url', 'reading_time', 'origin', 'file_format',
      'summary', 'can_save', 'is_saved',
    ].sort());
    assert.equal(book.can_save, true);
    assert.equal(book.is_saved, false);
    for (let i = 0; i < 2; i++) await db.query('SELECT public.start_discover_read($1)', [id(4)]);
    assert.equal((await db.query('SELECT document_id FROM public.reading_progress WHERE user_id=$1 AND document_id=$2', [reader, id(4)])).rows.length, 1);
    await assert.rejects(db.query('SELECT public.start_discover_read($1)', [id(5)]), { code: '42501' });
    assert.equal((await details(id(4)))[0].is_saved, true);
    assert.equal((await saveStates([id(4)])).rows[0].is_saved, true);
    await signIn(owner);
    const [owned] = await details(id(4));
    assert.equal(owned.can_save, false);
    assert.equal(owned.is_saved, false);
  } finally {
    await db.close();
  }
});
