import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const reviewer = '42000000-0000-4000-8000-000000000001';
const approved = '42000000-0000-4000-8000-000000000002';
const rejected = '42000000-0000-4000-8000-000000000003';
const cancelled = '42000000-0000-4000-8000-000000000004';
const moderator = '42000000-0000-4000-8000-000000000005';
const selfReviewer = '42000000-0000-4000-8000-000000000006';
const submitQuery = 'SELECT request_id FROM public.submit_moderator_request(gen_random_uuid(), $1)';
const reviewQuery = 'SELECT * FROM public.review_moderator_request($1, $2, $3, $4, $5)';
const countQuery = 'SELECT public.count_pending_moderator_requests() AS pending';
const listQuery = 'SELECT * FROM public.list_admin_moderator_requests()';

test('moderator review protects decisions and notes and commits the grant with the request', async () => {
  const db = new PGlite();
  try {
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    await db.query(`
      INSERT INTO auth.users (id, raw_app_meta_data, email)
      VALUES ($1, '{"role":"admin"}', 'admin@example.test'), ($2, '{}', 'approved@example.test'),
        ($3, '{}', 'rejected@example.test'), ($4, '{}', 'cancelled@example.test'),
        ($5, '{}', 'moderator@example.test'), ($6, '{}', 'self-review@example.test')
    `, [reviewer, approved, rejected, cancelled, moderator, selfReviewer]);
    await db.query("INSERT INTO public.profiles (id, full_name) VALUES ($1, 'Review fixture')", [approved]);

    const selectAccount = (id: string) => db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
    const submit = async (user: string) => {
      await selectAccount(user);
      return (await db.query<{ request_id: string }>(submitQuery, ['I can help inspect catalog deletion impact.'])).rows[0].request_id;
    };
    const review = (requestId: string, decision = 'approved', revision = 0, reason = 'Training reviewed', note = 'Private reviewer note') =>
      db.query(reviewQuery, [requestId, decision, revision, reason, note]);
    const setAccess = (account: string, enabled: boolean, revision: number) =>
      db.query('SELECT public.set_catalog_moderator_access($1, $2, $3, $4)', [account, enabled, revision, 'Manual audit reason']);
    const pending = async () => (await db.query<{ pending: number }>(countQuery)).rows[0].pending;
    const cancel = (requestId: string) => db.query('SELECT public.cancel_moderator_request($1)', [requestId]);

    await db.exec('SET ROLE authenticated');
    const approvedId = await submit(approved);
    const rejectedId = await submit(rejected);
    const cancelledId = await submit(cancelled);
    const ownId = await submit(selfReviewer);
    await selectAccount(reviewer);
    await setAccess(moderator, true, 0);
    await assert.rejects(setAccess(approved, true, 0), { code: 'PT409', detail: approvedId });
    assert.equal(await pending(), 4);
    const pendingLink = 'SELECT pending_moderator_request_id FROM public.list_admin_workspace_users(p_search => $1)';
    assert.deepEqual((await db.query(pendingLink, ['approved@example.test'])).rows, [
      { pending_moderator_request_id: approvedId },
    ]);
    const page = await db.query<{ request_id: string; cursor_at: string }>(
      'SELECT request_id, cursor_at::text FROM public.list_admin_moderator_requests(p_limit => 1)',
    );
    const remaining = await db.query<{ request_id: string }>(
      'SELECT request_id FROM public.list_admin_moderator_requests(p_cursor_at => $1, p_cursor_id => $2)',
      [page.rows[0].cursor_at, page.rows[0].request_id],
    );
    assert.equal(remaining.rows.length, 3);
    assert.deepEqual(new Set([page.rows[0].request_id, ...remaining.rows.map(row => row.request_id)]),
      new Set([approvedId, rejectedId, cancelledId, ownId]));
    const [reviewRow] = (await db.query(
      'SELECT display_name, catalog_role, moderator_revision, can_approve FROM public.list_admin_moderator_requests(p_request_id => $1)',
      [approvedId],
    )).rows;
    assert.deepEqual(reviewRow, { display_name: 'Review fixture', catalog_role: 'user', moderator_revision: 0, can_approve: true });
    await assert.rejects(db.query("SELECT * FROM public.list_admin_moderator_requests(p_status => 'unknown')"), { code: '22023' });
    await assert.rejects(db.query('SELECT * FROM public.list_admin_moderator_requests(p_limit => 101)'), { code: '22023' });
    await assert.rejects(db.query('SELECT * FROM public.list_admin_moderator_requests(p_cursor_id => $1)', [approvedId]), { code: '22023' });

    for (const user of [approved, moderator]) {
      await selectAccount(user);
      await assert.rejects(db.query(listQuery), { code: '42501' });
      await assert.rejects(db.query(countQuery), { code: '42501' });
      await assert.rejects(review(approvedId), { code: '42501' });
    }
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query(listQuery), { code: '42501' });
    await assert.rejects(db.query(countQuery), { code: '42501' });
    await assert.rejects(review(approvedId), { code: '42501' });
    await db.exec('RESET ROLE');
    await db.query("UPDATE auth.users SET raw_app_meta_data = '{\"role\":\"admin\"}' WHERE id = $1", [selfReviewer]);
    await db.exec('SET ROLE authenticated');
    await selectAccount(selfReviewer);
    await assert.rejects(review(ownId), { code: '42501' });
    await selectAccount(reviewer);
    await assert.rejects(review(approvedId, 'approved', 1), { code: '40001' });
    await assert.rejects(review(approvedId, 'approved', 0, ' \t '), { code: '22023' });

    // Inject a test-only failure at the final audit insert, after the grant and request update.
    await db.exec('RESET ROLE');
    await db.exec(`
      CREATE FUNCTION catalog_moderation.reject_fixture_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.event = 'approved' THEN RAISE EXCEPTION 'Fixture audit failure'; END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER reject_fixture_event BEFORE INSERT ON catalog_moderation.moderator_request_events
        FOR EACH ROW EXECUTE FUNCTION catalog_moderation.reject_fixture_event();
    `);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(review(approvedId), /Fixture audit failure/);
    assert.equal(await pending(), 4);
    await selectAccount(approved);
    assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role: 'user' }]);
    await db.exec('RESET ROLE');
    await db.exec('DROP TRIGGER reject_fixture_event ON catalog_moderation.moderator_request_events');
    await db.exec('SET ROLE authenticated');
    await selectAccount(reviewer);

    assert.deepEqual((await review(approvedId)).rows, [
      { request_id: approvedId, request_status: 'approved', decision_applied: true },
    ]);
    assert.deepEqual((await review(approvedId, 'rejected')).rows, [
      { request_id: approvedId, request_status: 'approved', decision_applied: false },
    ]);
    assert.deepEqual((await db.query(pendingLink, ['approved@example.test'])).rows, [
      { pending_moderator_request_id: null },
    ]);
    await selectAccount(approved);
    assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role: 'catalog_moderator' }]);
    const ownHistory = await db.query('SELECT * FROM public.list_my_moderator_requests()');
    assert.equal(ownHistory.rows.length, 1);
    assert.equal(JSON.stringify(ownHistory.rows).includes('Private reviewer note'), false);
    assert.equal(JSON.stringify(ownHistory.rows).includes('Training reviewed'), false);
    await selectAccount(reviewer);
    await setAccess(approved, false, 1);
    assert.deepEqual((await review(approvedId)).rows, [
      { request_id: approvedId, request_status: 'approved', decision_applied: false },
    ]);
    await selectAccount(approved);
    assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role: 'user' }]);

    await selectAccount(reviewer);
    assert.deepEqual((await review(rejectedId, 'rejected', 0, ' More catalog experience needed. ')).rows, [
      { request_id: rejectedId, request_status: 'rejected', decision_applied: true },
    ]);
    await selectAccount(rejected);
    assert.deepEqual((await db.query('SELECT rejection_reason FROM public.list_my_moderator_requests()')).rows, [
      { rejection_reason: 'More catalog experience needed.' },
    ]);
    await selectAccount(cancelled);
    await cancel(cancelledId);
    await selectAccount(reviewer);
    assert.deepEqual((await review(cancelledId)).rows, [
      { request_id: cancelledId, request_status: 'cancelled', decision_applied: false },
    ]);
    assert.equal(await pending(), 1);

    const decisions = await db.query(
      "SELECT request_id, status, internal_note FROM public.list_admin_moderator_requests('history')",
    );
    assert.deepEqual(new Set(decisions.rows.map(row => row.status)), new Set(['approved', 'rejected', 'cancelled']));
    assert.equal(decisions.rows.find(row => row.request_id === rejectedId)?.internal_note, 'Private reviewer note');
    assert.deepEqual((await db.query(
      'SELECT status FROM public.list_admin_moderator_requests(p_request_id => $1)', [approvedId],
    )).rows, [{ status: 'approved' }]);

    await db.exec('RESET ROLE');
    const accessAudit = await db.query(
      'SELECT request_id, enabled, revision FROM public.catalog_moderator_audit WHERE target_id = $1 ORDER BY revision',
      [approved],
    );
    assert.deepEqual(accessAudit.rows, [
      { request_id: approvedId, enabled: true, revision: 1 },
      { request_id: null, enabled: false, revision: 2 },
    ]);
    assert.deepEqual((await db.query('SELECT * FROM public.catalog_moderator_access WHERE user_id = $1', [rejected])).rows, []);
    assert.equal((await db.query(
      "SELECT event FROM catalog_moderation.moderator_request_events WHERE request_id = $1 AND event = 'approved'", [approvedId],
    )).rows.length, 1);
  } finally {
    await db.close();
  }
});
