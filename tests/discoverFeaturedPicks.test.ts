import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const admin = '16800000-0000-4000-8000-000000000001';
const reader = '16800000-0000-4000-8000-000000000002';
const moderator = '16800000-0000-4000-8000-000000000003';
const books = Array.from({ length: 6 }, (_, index) => `16800000-0000-4000-8000-00000000001${index}`);

test('only administrators curate ordered picks and discovery removes unavailable books', async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      if (name.endsWith('_curate_discover_featured_picks.sql')) {
        await db.exec(readFileSync(new URL('../supabase/seeds/demo.sql', import.meta.url), 'utf8'));
      }
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    await db.query(
      "INSERT INTO auth.users (id, raw_app_meta_data) VALUES ($1, '{\"role\":\"admin\"}'), ($2, '{}'), ($3, '{}')",
      [admin, reader, moderator],
    );
    await db.query('INSERT INTO public.catalog_moderator_access (user_id, enabled, revision) VALUES ($1, true, 1)', [moderator]);
    await db.query(`
      INSERT INTO public.documents (id, title, author, category, uploaded_by, origin, visibility, source_identity, file_storage_path)
      SELECT id, 'Test book ' || n, 'Test author', 'Fiction',
             CASE WHEN n = 1 THEN NULL ELSE $2::uuid END,
             CASE WHEN n = 1 THEN 'catalog_import' ELSE 'user_upload' END,
             'shared', CASE WHEN n = 1 THEN 'test:featured' END,
             CASE WHEN n = 1 THEN 'catalog/featured.epub' ELSE $2::text || '/book-' || n || '.epub' END
      FROM unnest($1::uuid[]) WITH ORDINALITY AS entry(id, n)
    `, [books, reader]);
    await db.query("UPDATE public.documents SET visibility = 'private' WHERE id = $1", [books[5]]);
    await db.query(
      "UPDATE public.documents SET cover_url = 'https://example.test/featured.jpg' WHERE id = $1",
      [books[0]],
    );
    const storedCover = reader + '/cover.jpg';
    await db.query('UPDATE public.documents SET cover_storage_path = $2 WHERE id = $1', [books[1], storedCover]);

    const setAccount = async (id: string) => {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
      await db.exec('SET ROLE authenticated');
    };
    const save = (before: string[], after: string[]) =>
      db.query('SELECT public.set_discover_featured_picks($1::uuid[], $2::uuid[])', [before, after]);
    const listed = async () =>
      (await db.query<{ id: string }>('SELECT id FROM public.list_discover_featured_picks()')).rows.map(row => row.id);

    const initial = books.slice(0, 5);
    await db.exec('SET ROLE anon');
    await assert.rejects(listed(), { code: '42501' });
    for (const account of [reader, moderator]) {
      await setAccount(account);
      await assert.rejects(save([], initial), { code: '42501' });
      await assert.rejects(db.query('SELECT * FROM public.list_discover_featured_pick_options()'), { code: '42501' });
    }

    await setAccount(admin);
    const starterTitles = (await db.query<{ title: string }>('SELECT title FROM public.list_discover_featured_picks()')).rows;
    assert.deepEqual(starterTitles.map(row => row.title), [
      'The Silent Observer', 'Into the Wild Green', 'Beyond the Horizon', 'Echoes of Empire', 'The Mountain Within',
    ]);
    const starter = await listed();
    const options = async (search: string) => (await db.query(
      'SELECT id, cover_url, cover_storage_path FROM public.list_discover_featured_pick_options($1) WHERE pick_position IS NULL',
      [search],
    )).rows;
    assert.deepEqual(await options('Test book 1'), [
      { id: books[0], cover_url: 'https://example.test/featured.jpg', cover_storage_path: null },
    ]);
    assert.deepEqual(await options('Test book 2'), [
      { id: books[1], cover_url: null, cover_storage_path: storedCover },
    ]);
    assert.deepEqual(await options('Test book 6'), []);
    const { rows: [publishFunction] } = await db.query<{ definition: string }>(
      "SELECT pg_get_functiondef('public.set_discover_featured_picks(uuid[], uuid[])'::regprocedure) AS definition",
    );
    // PGlite does not preload the safeupdate extension used by hosted PostgREST.
    assert.match(publishFunction.definition, /DELETE FROM catalog_moderation\.featured_picks AS pick\s+WHERE pick\.document_id = ANY\(current_ids\);/i);
    await assert.rejects(save(starter, initial.slice(0, 4)), { code: '22023' });
    await assert.rejects(save(starter, [...initial.slice(0, 4), initial[0]]), { code: '22023' });
    await assert.rejects(save(starter, books.slice(1)), { code: '22023' });
    await save(starter, initial);
    const reversed = [...initial].reverse();
    await save(initial, reversed);
    await assert.rejects(save(initial, reversed), { code: '40001' });
    await save(reversed, reversed);

    await setAccount(reader);
    assert.deepEqual(await listed(), reversed);
    await db.query("UPDATE public.documents SET visibility = 'private' WHERE id = $1", [books[1]]);
    await setAccount(admin);
    await db.query("SELECT public.set_catalog_edition_state('test:featured', 'active', 'unlisted', 'Test suppression')");
    assert.deepEqual(await listed(), reversed.filter(id => id !== books[0] && id !== books[1]));
    const unavailable = await db.query(
      'SELECT title, author, cover_url, cover_storage_path FROM public.list_discover_featured_pick_options() WHERE NOT eligible',
    );
    assert.deepEqual(unavailable.rows, Array.from({ length: 2 }, () => ({
      title: null, author: null, cover_url: null, cover_storage_path: null,
    })));

    await db.query("SELECT public.set_catalog_edition_state('test:featured', 'unlisted', 'blocked', 'Test blocking')");
    await setAccount(reader);
    assert.deepEqual(await listed(), reversed.filter(id => id !== books[0] && id !== books[1]));
    await db.exec('RESET ROLE');
    await db.query('DELETE FROM public.documents WHERE id = $1', [books[2]]);
    await setAccount(reader);
    assert.deepEqual(await listed(), reversed.filter(id => !books.slice(0, 3).includes(id)));
    await db.exec('RESET ROLE');
    assert.equal((await db.query('SELECT id FROM catalog_moderation.featured_pick_changes')).rows.length, 2);
  } finally {
    await db.close();
  }
});
