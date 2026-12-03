import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const directory = new URL('../supabase/migrations/', import.meta.url);
const firstRoleMigration = '20261130000100_catalog_moderator_access.sql';
const admin = '37000000-0000-4000-8000-000000000101';
const reader = '37000000-0000-4000-8000-000000000102';
const edition = '37000000-0000-4000-8000-000000000103';
const identity = 'upgrade:edition:epub';

test('role and moderation migrations preserve a populated pilot database', async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    const migrations = readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
    const apply = async (names: string[]) => {
      for (const name of names) {
        await db.exec('BEGIN;\n' + readFileSync(new URL(name, directory), 'utf8') + '\nCOMMIT;');
      }
    };
    await apply(migrations.filter(name => name < firstRoleMigration));
    await db.exec(`
      INSERT INTO auth.users (id, raw_app_meta_data) VALUES ('${admin}', '{"role":"admin"}'), ('${reader}', '{}');
      INSERT INTO public.documents (id, title, author, category, origin, visibility, source_identity, file_storage_path)
        VALUES ('${edition}', 'Edition', 'QA', 'Tests', 'catalog_import', 'shared', '${identity}', 'catalog/upgrade.epub');
      INSERT INTO public.document_library_memberships (user_id, document_id) VALUES ('${reader}', '${edition}');
      INSERT INTO public.bookmarks (user_id, document_id) VALUES ('${reader}', '${edition}');
      INSERT INTO public.reading_list (user_id, document_id) VALUES ('${reader}', '${edition}');
      INSERT INTO public.reading_progress (user_id, document_id, chapter_index, scroll_percent)
        VALUES ('${reader}', '${edition}', 0, 0.5);
    `);

    const before = await db.query<Record<string, unknown>>('SELECT * FROM public.documents WHERE id = $1', [edition]);
    await apply(migrations.filter(name => name >= firstRoleMigration));
    const after = await db.query<Record<string, unknown>>('SELECT * FROM public.documents WHERE id = $1', [edition]);
    const { category_id, ...document } = after.rows[0];
    assert.equal(typeof category_id, 'string');
    assert.deepEqual(document, { ...before.rows[0], category: 'Others' });
    assert.deepEqual((await db.query('SELECT public.catalog_import_edition_state($1) AS state', [identity])).rows, [{ state: 'active' }]);

    const imported = '37000000-0000-4000-8000-000000000104';
    const restored = '37000000-0000-4000-8000-000000000105';
    const uncommitted = '37000000-0000-4000-8000-000000000106';
    await db.query('UPDATE auth.users SET raw_user_meta_data = $1 WHERE id = $2', [{ name: 'Original reader' }, reader]);
    await db.query("INSERT INTO public.documents (id, title, author, category, origin, visibility) VALUES ($1, 'Legacy', 'QA', 'Tests', 'legacy_unowned', 'private')", [restored]);
    const values = {
      id: imported, title: 'Imported', author: 'QA', category: 'Tests', reading_time: 10,
      summary: 'Example', chapters: [], is_featured: false, source_identity: 'upgrade:another:epub',
      file_storage_path: 'catalog/another.epub', file_name: 'another.epub', file_format: 'epub',
    };
    await db.exec('SET ROLE service_role');
    const publication = await db.query("SELECT public.publish_catalog_import($1, $2)->>'id' AS id", [values, reader]);
    assert.deepEqual(publication.rows, [{ id: imported }]);
    await assert.rejects(db.query('SELECT public.publish_catalog_import($1, $2)', [values, admin]), { code: '23505' });
    const restoration = { ...values, id: uncommitted, source_identity: 'upgrade:restored:epub', file_storage_path: 'catalog/restored.epub' };
    assert.deepEqual((await db.query("SELECT public.publish_catalog_import($1, $2, $3)->>'id' AS id", [restoration, reader, restored])).rows, [{ id: restored }]);
    assert.deepEqual((await db.query("SELECT public.publish_catalog_import($1, $2, $3) AS result", [restoration, admin, restored])).rows, [{ result: null }]);
    await db.exec('RESET ROLE');
    assert.deepEqual((await db.query('SELECT id FROM public.documents WHERE id = $1', [uncommitted])).rows, []);


    for (const [id, role] of [[admin, 'admin'], [reader, 'user']]) {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
      await db.exec('SET ROLE authenticated');
      assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role }]);
      assert.equal((await db.query('SELECT id FROM public.documents WHERE id = $1', [edition])).rows.length, 1);
      if (id === admin) {
        const result = await db.query<{ document_id: string; importer_name: string; imported_at: Date }>(
          'SELECT * FROM public.get_catalog_import_attribution($1) ORDER BY document_id', [[edition, imported, restored]],
        );
        assert.deepEqual(result.rows.map(row => [row.document_id, row.importer_name]), [
          [imported, 'Original reader'], [restored, 'Original reader'],
        ]);
        assert.ok(result.rows.every(row => row.imported_at));
      }
      await assert.rejects(db.query('SELECT public.publish_catalog_import($1, $2)', [values, id]), { code: '42501' });
      if (id === reader) {
        await assert.rejects(db.query('SELECT public.get_catalog_import_attribution($1)', [[imported]]), { code: '42501' });
        for (const table of ['document_library_memberships', 'bookmarks', 'reading_list', 'reading_progress']) {
          assert.equal((await db.query(`SELECT document_id FROM public.${table} WHERE document_id = $1`, [edition])).rows.length, 1);
        }
      }
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});
