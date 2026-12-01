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

    const before = await db.query('SELECT * FROM public.documents WHERE id = $1', [edition]);
    await apply(migrations.filter(name => name >= firstRoleMigration));
    assert.deepEqual((await db.query('SELECT * FROM public.documents WHERE id = $1', [edition])).rows, before.rows);
    assert.deepEqual((await db.query('SELECT public.catalog_import_edition_state($1) AS state', [identity])).rows, [{ state: 'active' }]);

    for (const [id, role] of [[admin, 'admin'], [reader, 'user']]) {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
      await db.exec('SET ROLE authenticated');
      assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role }]);
      assert.equal((await db.query('SELECT id FROM public.documents WHERE id = $1', [edition])).rows.length, 1);
      if (id === reader) {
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
