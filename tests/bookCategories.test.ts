import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const categoryMigration = '20261203000100_manage_book_categories.sql';
const admin = '16900000-0000-4000-8000-000000000010';
const reader = '16900000-0000-4000-8000-000000000011';
const other = '16900000-0000-4000-8000-000000000012';
const known = '16900000-0000-4000-8000-000000000013';
const unknown = '16900000-0000-4000-8000-000000000014';

test('category upgrade retains legacy labels and enforces requester and administrator authority', async () => {
  const db = new PGlite();
  const apply = (name: string) => db.exec(readFileSync(new URL(name, migrations), 'utf8'));
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql') && name < categoryMigration).sort()) await apply(name);
    await db.query("INSERT INTO auth.users (id, raw_app_meta_data) VALUES ($1, '{\"role\":\"admin\"}'), ($2, '{}'), ($3, '{}')", [admin, reader, other]);
    await db.query(`
      INSERT INTO public.documents (id, title, author, category, uploaded_by, origin, visibility, file_storage_path)
      VALUES ($1, 'Known book', 'Author', '  science ', $3, 'user_upload', 'shared', $3::uuid::text || '/known.epub'),
             ($2, 'Unknown book', 'Author', 'Unmapped genre', $3, 'user_upload', 'shared', $3::uuid::text || '/unknown.epub')
    `, [known, unknown, reader]);
    await apply(categoryMigration);
    const readDocuments = () => db.query<{ category: string; slug: string }>(
      'SELECT d.category, c.slug FROM public.documents d JOIN catalog_moderation.book_categories c ON c.id = d.category_id ORDER BY d.id',
    );
    assert.deepEqual((await readDocuments()).rows, [
      { category: 'Science', slug: 'science' }, { category: 'Others', slug: 'others' },
    ]);
    assert.deepEqual((await db.query('SELECT original_label FROM catalog_moderation.original_document_categories ORDER BY document_id')).rows, [
      { original_label: '  science ' }, { original_label: 'Unmapped genre' },
    ]);

    const signIn = async (id: string) => {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
      await db.exec('SET ROLE authenticated');
    };
    const categories = () => db.query<{ id: string; slug: string; label: string }>('SELECT * FROM public.list_book_categories()');
    const request = async (label: string) =>
      (await db.query<{ id: string }>('SELECT public.request_book_category($1, $2) AS id', [label, 'Sample reason'])).rows[0].id;
    const review = (id: string, approved: boolean, note: string) =>
      db.query('SELECT public.review_book_category_request($1, $2, $3)', [id, approved, note]);
    const requests = (admin = false) => db.query<{ status: string; decision_note: string }>(
      'SELECT * FROM public.list_book_category_requests($1)', [admin],
    );

    await db.exec('SET ROLE anon');
    await assert.rejects(categories(), { code: '42501' });
    await signIn(reader);
    const good = await request('  Science Fiction  ');
    const bad = await request('Folio');
    await assert.rejects(request('science fiction'), { code: '23505' });
    await assert.rejects(request('SCIENCE'), { code: '23505' });
    assert.ok(!(await categories()).rows.some(row => row.label === 'Science Fiction'));
    await assert.rejects(requests(true), { code: '42501' });
    await assert.rejects(review(good, true, ''), { code: '42501' });
    await assert.rejects(db.query("SELECT public.manage_book_category('Other edit', 20, true)"), { code: '42501' });

    await signIn(other);
    assert.equal((await requests()).rows.length, 0);
    await assert.rejects(request('Science Fiction'), { code: '23505' });

    await signIn(admin);
    assert.equal((await requests(true)).rows.length, 2);
    await review(good, true, '');
    await assert.rejects(review(good, false, 'Changed'), { code: '40001' });
    await assert.rejects(review(bad, false, ''), { code: '22023' });
    await review(bad, false, 'Format, not a book category.');
    const active = (await categories()).rows;
    const science = active.find(row => row.slug === 'science')!;
    const others = active.find(row => row.slug === 'others')!;
    assert.ok(active.some(row => row.label === 'Science Fiction'));
    assert.ok(!active.some(row => row.label === 'Folio'));
    await assert.rejects(db.query("SELECT public.manage_book_category('Others', 0, false, $1)", [others.id]), { code: '22023' });
    await db.query("SELECT public.manage_book_category('Natural Science', 35, true, $1)", [science.id]);
    assert.equal((await categories()).rows.find(row => row.id === science.id)?.slug, 'science');
    await db.exec('RESET ROLE');
    assert.equal((await readDocuments()).rows[0].category, 'Natural Science');

    await signIn(reader);
    const outcomes = (await requests()).rows;
    assert.ok(outcomes.some(row => row.status === 'approved'));
    assert.ok(outcomes.some(row => row.status === 'rejected' && row.decision_note === 'Format, not a book category.'));
    await db.query("UPDATE public.documents SET category = ' science fiction ' WHERE id = $1", [unknown]);
    await signIn(admin);
    await db.query("SELECT public.manage_book_category('Natural Science', 35, false, $1)", [science.id]);
    assert.ok(!(await categories()).rows.some(row => row.slug === 'science'));
    await db.exec('RESET ROLE');
    assert.deepEqual((await readDocuments()).rows, [
      { category: 'Others', slug: 'others' }, { category: 'Science Fiction', slug: 'science-fiction' },
    ]);
    const importMatches = await db.query("SELECT public.resolve_import_book_category(ARRAY['unknown', 'science fiction']) AS matched, public.resolve_import_book_category(ARRAY['unknown']) AS fallback");
    assert.deepEqual(importMatches.rows, [{ matched: 'Science Fiction', fallback: 'Others' }]);
  } finally {
    await db.close();
  }
});
