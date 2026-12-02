import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const membershipMigration = '20261202133032_shared_book_membership.sql';
const owner = '52000000-0000-4000-8000-000000000001';
const reader = '52000000-0000-4000-8000-000000000002';
const other = '52000000-0000-4000-8000-000000000003';
const upload = '52000000-0000-4000-8000-000000000004';
const edition = '52000000-0000-4000-8000-000000000005';
const uploadPath = owner + '/shared.epub';

test('membership upgrade preserves existing records and separates saves from access and ownership', async () => {
  const db = new PGlite();
  try {
    const apply = (name: string) => db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    const asReader = async (id: string) => {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
      await db.exec('SET ROLE authenticated');
    };
    const save = (id: string) => db.query(
      'INSERT INTO public.document_library_memberships (document_id) VALUES ($1) ON CONFLICT DO NOTHING', [id],
    );
    const membership = () => db.query<{document_id: string}>(
      'SELECT document_id FROM public.document_library_memberships ORDER BY document_id',
    );

    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql') && name < membershipMigration).sort()) {
      await apply(name);
    }
    await db.query('INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)', [owner, reader, other]);
    await db.query(`
      INSERT INTO public.documents (id, title, author, category, uploaded_by, origin, visibility, source_identity, file_storage_path)
      VALUES ($1, 'Shared title', 'Original author', 'Fiction', $2, 'user_upload', 'shared', NULL, $3),
             ($4, 'Catalog title', 'Provider', 'Fiction', NULL, 'catalog_import', 'shared', 'qa:edition', 'catalog/qa.epub')
    `, [upload, owner, uploadPath, edition]);
    await db.query('INSERT INTO public.document_library_memberships (user_id, document_id) VALUES ($1, $2)', [reader, edition]);
    await db.query(
      'INSERT INTO public.reading_progress (user_id, document_id, chapter_index, scroll_percent) VALUES ($1, $2, 0, 0.5), ($1, $3, 0, 0.7)',
      [reader, edition, upload],
    );
    const before = await db.query('SELECT * FROM public.reading_progress ORDER BY document_id');
    await apply(membershipMigration);

    await asReader(owner);
    await assert.rejects(save(upload), { code: '42501' });
    await asReader(reader);
    assert.deepEqual((await membership()).rows, [{ document_id: edition }]);
    await save(upload);
    await save(upload);
    assert.deepEqual((await membership()).rows, [{ document_id: upload }, { document_id: edition }]);
    await assert.rejects(db.query('INSERT INTO public.document_library_memberships (user_id, document_id) VALUES ($1, $2)', [owner, upload]), { code: '42501' });
    assert.deepEqual((await db.query('SELECT uploaded_by, file_storage_path FROM public.documents WHERE id = $1', [upload])).rows,
      [{ uploaded_by: owner, file_storage_path: uploadPath }]);

    await asReader(other);
    assert.deepEqual((await membership()).rows, []);
    await save(upload);
    await db.exec('RESET ROLE');
    await db.query("UPDATE public.documents SET visibility = 'private' WHERE id = $1", [upload]);

    await asReader(reader);
    await assert.rejects(save(upload), { code: '42501' });
    assert.deepEqual((await db.query('SELECT * FROM public.documents WHERE id = $1', [upload])).rows, []);
    const locked = (await db.query<{value: Record<string, unknown>}>(
      'SELECT public.get_locked_document_summaries() AS value',
    )).rows;
    assert.equal(locked.length, 1);
    assert.equal(locked[0].value.title, 'Unavailable shared upload');
    assert.equal(JSON.stringify(locked).includes(uploadPath), false);
    assert.equal(JSON.stringify(locked).includes('Shared title'), false);
    await db.query('DELETE FROM public.document_library_memberships WHERE document_id = $1', [upload]);
    assert.deepEqual((await membership()).rows, [{ document_id: edition }]);

    await asReader(other);
    assert.deepEqual((await membership()).rows, [{ document_id: upload }]);
    await db.exec('RESET ROLE');
    assert.deepEqual((await db.query('SELECT * FROM public.reading_progress ORDER BY document_id')).rows, before.rows);
  } finally {
    await db.close();
  }
});
