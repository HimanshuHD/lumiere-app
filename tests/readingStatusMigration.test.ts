import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const backfill = '20261205000200_backfill_library_reading_statuses.sql';
const owner = '55000000-0000-4000-8000-000000000001';
const reader = '55000000-0000-4000-8000-000000000002';
const book = (n: number) => `55000000-0000-4000-8000-${String(100 + n).padStart(12, '0')}`;

test('reading status migration repairs eligible saves and preserves legacy intent and history', async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql') && name < backfill).sort()) {
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    await db.query('INSERT INTO auth.users (id) VALUES ($1), ($2)', [owner, reader]);
    await db.query(`
      INSERT INTO public.documents
        (id, title, author, category, uploaded_by, origin, visibility, source_identity, file_storage_path, file_format)
      SELECT id, 'Fixture ' || n, 'Author', 'Fiction',
        CASE WHEN n = 7 THEN NULL ELSE $2::uuid END,
        CASE WHEN n = 7 THEN 'catalog_import' ELSE 'user_upload' END,
        CASE WHEN n = 6 THEN 'private' ELSE 'shared' END,
        CASE WHEN n = 7 THEN 'test:status-blocked' END,
        CASE WHEN n = 7 THEN 'catalog/' ELSE $2::text || '/' END || n || '.epub',
        'epub'
      FROM unnest($1::uuid[]) WITH ORDINALITY AS fixtures(id, n)
    `, [Array.from({ length: 7 }, (_, index) => book(index + 1)), owner]);
    await db.query(`
      INSERT INTO public.reading_progress (user_id, document_id, scroll_percent)
      SELECT $1, id, 0.4 FROM unnest($2::uuid[]) AS id
    `, [reader, [book(1), book(2), book(4), book(6), book(7)]]);
    await db.query('INSERT INTO public.reading_list (user_id, document_id) VALUES ($1, $2), ($3, $4)',
      [reader, book(2), owner, book(5)]);
    await db.query('INSERT INTO public.bookmarks (user_id, document_id) VALUES ($1, $2)', [reader, book(3)]);
    await db.query('INSERT INTO public.document_reading_statuses (user_id, document_id, status) VALUES ($1, $2, $3)',
      [reader, book(4), 'finished']);
    await db.exec("INSERT INTO catalog_moderation.editions (source_identity, state, reason) VALUES ('test:status-blocked','blocked','Migration fixture')");
    const migration = readFileSync(new URL(backfill, migrations), 'utf8');
    await db.exec(migration);
    await db.exec(migration);

    const statuses = () => db.query('SELECT user_id, document_id, status FROM public.document_reading_statuses ORDER BY document_id');
    assert.deepEqual((await statuses()).rows, [
      { user_id: reader, document_id: book(1), status: 'reading' },
      { user_id: reader, document_id: book(2), status: 'to_read' },
      { user_id: reader, document_id: book(4), status: 'finished' },
      { user_id: owner, document_id: book(5), status: 'to_read' },
    ]);
    assert.deepEqual((await db.query('SELECT user_id, document_id FROM public.document_library_memberships ORDER BY document_id')).rows,
      [book(1), book(2), book(3), book(4)].map(document_id => ({ user_id: reader, document_id })));

    const history = (await db.query(`
      SELECT (SELECT count(*)::int FROM public.bookmarks) AS bookmarks,
             (SELECT count(*)::int FROM public.reading_list) AS listed,
             (SELECT count(*)::int FROM public.reading_progress WHERE scroll_percent = 0.4) AS positions
    `)).rows[0];
    assert.deepEqual(history, { bookmarks: 1, listed: 2, positions: 5 });

    await db.exec(readFileSync(new URL('20261205000300_reading_status_actions.sql', migrations), 'utf8'));
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [reader]);
    await db.exec('SET ROLE authenticated');
    assert.equal((await statuses()).rows.length, 3);
    await assert.rejects(db.exec("UPDATE public.document_reading_statuses SET status = 'finished'"), { code: '42501' });
    const change = (userId: string, documentId: string, action: string) =>
      db.query('SELECT public.change_document_reading_status($1, $2, $3)', [userId, documentId, action]);
    const statusOf = async (id: string) =>
      (await db.query('SELECT status FROM public.document_reading_statuses WHERE document_id = $1', [id])).rows[0]?.status;
    await assert.rejects(change(owner, book(5), 'finished'), { code: '42501' });
    await assert.rejects(change(reader, book(6), 'opened'), { code: '42501' });
    await assert.rejects(change(reader, book(7), 'opened'), { code: '42501' });
    await change(reader, book(5), 'to_read');
    assert.equal(await statusOf(book(5)), 'to_read');
    assert.equal((await db.query('SELECT document_id FROM public.reading_progress WHERE document_id = $1', [book(5)])).rows.length, 0);
    await change(reader, book(5), 'opened');
    assert.equal(await statusOf(book(5)), 'reading');
    await change(reader, book(5), 'finished');
    await change(reader, book(5), 'opened');
    assert.equal(await statusOf(book(5)), 'finished');
    assert.equal((await db.query('SELECT document_id FROM public.reading_progress WHERE document_id = $1', [book(5)])).rows.length, 1);
    await change(reader, book(5), 'clear');
    assert.equal(await statusOf(book(5)), undefined);
    assert.equal((await db.query('SELECT document_id FROM public.document_library_memberships WHERE document_id = $1', [book(5)])).rows.length, 1);
    await db.exec('RESET ROLE; SET ROLE anon');
    await assert.rejects(statuses(), { code: '42501' });
  } finally {
    await db.close();
  }
});
