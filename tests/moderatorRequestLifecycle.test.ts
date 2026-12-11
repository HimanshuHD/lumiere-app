import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const applicant = '41000000-0000-4000-8000-000000000001';
const other = '41000000-0000-4000-8000-000000000002';
const moderator = '41000000-0000-4000-8000-000000000003';
const admin = '41000000-0000-4000-8000-000000000004';
const anonymousAccount = '41000000-0000-4000-8000-000000000005';
const reserved = '41000000-0000-4000-8000-000000000006';
const submission = (index: number) => '41100000-0000-4000-8000-' + String(index).padStart(12, '0');
const reason = 'I can help inspect catalog deletion requests.';
const availability = 'SELECT * FROM public.get_moderator_request_availability()';
const history = 'SELECT * FROM public.list_my_moderator_requests()';

test('moderator request lifecycle enforces ownership, idempotence, audit, and application limits', async () => {
  const db = new PGlite();
  try {
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }

    await db.query(`
      INSERT INTO auth.users (id, raw_app_meta_data, is_anonymous)
      VALUES ($1, '{}', false), ($2, '{}', false), ($3, '{}', false),
        ($4, '{"role":"admin"}', false), ($5, '{}', true), ($6, '{"role":"reserved"}', false)
    `, [applicant, other, moderator, admin, anonymousAccount, reserved]);
    const selectAccount = (id: string) => db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
    const submit = (index: number, message = reason) => db.query<{ request_id: string; request_status: string }>(
      'SELECT * FROM public.submit_moderator_request($1, $2)', [submission(index), message],
    );
    const cancel = (requestId: string) => db.query<{ state: string }>(
      'SELECT public.cancel_moderator_request($1) AS state', [requestId],
    );
    const currentAvailability = async () => (await db.query<{
      availability: string; next_eligible_at: Date | null; pending_request_id: string | null;
    }>(availability)).rows[0];

    await db.exec('SET ROLE anon');
    await assert.rejects(db.query(availability), { code: '42501' });
    await assert.rejects(db.query(history), { code: '42501' });
    await assert.rejects(submit(1), { code: '42501' });
    await assert.rejects(cancel(submission(1)), { code: '42501' });

    await db.exec('SET ROLE authenticated');
    await selectAccount(admin);
    await db.query("SELECT public.set_catalog_moderator_access($1, true, 0, 'Moderator fixture')", [moderator]);
    for (const user of [admin, moderator, reserved]) {
      await selectAccount(user);
      assert.equal((await currentAvailability()).availability, 'ineligible');
      await assert.rejects(submit(1), { code: '42501' });
    }
    await selectAccount(anonymousAccount);
    await assert.rejects(db.query(history), { code: '42501' });
    await assert.rejects(submit(1), { code: '42501' });

    await selectAccount(applicant);
    assert.equal((await currentAvailability()).availability, 'eligible');
    await assert.rejects(db.query('SELECT * FROM public.submit_moderator_request(NULL, $1)', [reason]), { code: '22023' });
    await assert.rejects(submit(1, '\t\n' + ' '.repeat(25)), { code: '22023' });
    await assert.rejects(submit(1, 'x'.repeat(501)), { code: '22023' });

    const first = (await submit(1, ' \n' + reason + '\t ')).rows[0];
    assert.equal(first.request_status, 'pending');
    assert.deepEqual((await submit(1)).rows, [first]);
    await assert.rejects(submit(1, reason + ' Updated rationale.'), { code: '22023' });
    assert.deepEqual(await currentAvailability(), {
      availability: 'pending', next_eligible_at: null, pending_request_id: first.request_id,
    });
    await assert.rejects(submit(2), { code: '23505' });
    await assert.rejects(db.query('SELECT * FROM catalog_moderation.moderator_requests'), { code: '42501' });
    await assert.rejects(db.query('SELECT * FROM catalog_moderation.moderator_request_events'), { code: '42501' });
    assert.deepEqual((await db.query('SELECT public.current_catalog_role() AS role')).rows, [{ role: 'user' }]);

    await selectAccount(other);
    assert.deepEqual((await db.query(history)).rows, []);
    await assert.rejects(cancel(first.request_id), { code: 'P0002' });
    await assert.rejects(cancel(submission(99)), { code: 'P0002' });

    await selectAccount(applicant);
    assert.equal((await cancel(first.request_id)).rows[0].state, 'cancelled');
    assert.equal((await cancel(first.request_id)).rows[0].state, 'cancelled');
    assert.deepEqual((await submit(1)).rows, [{ ...first, request_status: 'cancelled' }]);
    const second = (await submit(2)).rows[0];
    await cancel(second.request_id);
    const third = (await submit(3)).rows[0];
    await cancel(third.request_id);
    const limited = await currentAvailability();
    assert.equal(limited.availability, 'rate_limited');
    assert.ok(limited.next_eligible_at instanceof Date);
    await assert.rejects(submit(4), { code: 'P0001' });

    const firstPage = await db.query<{ request_id: string; created_at: Date; reason: string }>(
      'SELECT * FROM public.list_my_moderator_requests(p_limit => 1)',
    );
    assert.equal(firstPage.rows[0].request_id, third.request_id);
    assert.equal(firstPage.rows[0].reason, reason);
    assert.deepEqual(firstPage.fields.map(field => field.name), [
      'request_id', 'status', 'reason', 'created_at', 'resolved_at', 'rejection_reason',
    ]);
    // Round-trip the database's full timestamp precision, as PostgREST does.
    const cursor = (await db.query<{ created_at: string }>(
      'SELECT created_at::text FROM public.list_my_moderator_requests(p_limit => 1)',
    )).rows[0].created_at;
    const nextPage = await db.query<{ request_id: string }>(
      'SELECT * FROM public.list_my_moderator_requests($1, $2, 2)', [cursor, third.request_id],
    );
    assert.deepEqual(nextPage.rows.map(row => row.request_id), [second.request_id, first.request_id]);
    await assert.rejects(db.query('SELECT * FROM public.list_my_moderator_requests(p_limit => 101)'), { code: '22023' });
    await assert.rejects(db.query('SELECT * FROM public.list_my_moderator_requests(p_before_id => $1)', [third.request_id]), { code: '22023' });

    await db.exec('RESET ROLE');
    const audit = await db.query(
      'SELECT event, actor_id FROM catalog_moderation.moderator_request_events WHERE request_id = $1 ORDER BY occurred_at',
      [first.request_id],
    );
    assert.deepEqual(audit.rows, [{ event: 'submitted', actor_id: applicant }, { event: 'cancelled', actor_id: applicant }]);
    await db.query(`
      INSERT INTO catalog_moderation.moderator_requests
        (applicant_id, submission_id, reason, status, resolved_at, rejection_reason)
      VALUES ($1, $2, $3, 'rejected', now(), 'Please gain more catalog experience.')
    `, [other, submission(1), reason]);
    await db.exec('SET ROLE authenticated');
    await selectAccount(other);
    assert.equal((await currentAvailability()).availability, 'cooldown');
    await assert.rejects(submit(4), { code: 'P0001' });
    assert.deepEqual((await db.query('SELECT rejection_reason FROM public.list_my_moderator_requests()')).rows, [
      { rejection_reason: 'Please gain more catalog experience.' },
    ]);
    await selectAccount(admin);
    await db.query("SELECT public.set_catalog_moderator_access($1, false, 1, 'Moderator fixture finished')", [moderator]);
    await selectAccount(moderator);
    assert.equal((await currentAvailability()).availability, 'cooldown');
    await assert.rejects(submit(4), { code: 'P0001' });

    await db.exec('RESET ROLE');
    await db.query("UPDATE catalog_moderation.moderator_requests SET created_at = now() - interval '31 days' WHERE applicant_id = $1", [applicant]);
    await db.exec('SET ROLE authenticated');
    await selectAccount(applicant);
    assert.equal((await currentAvailability()).availability, 'eligible');

    await db.exec('RESET ROLE');
    await db.exec('UPDATE pilot_admission.settings SET enabled = true');
    await db.exec('SET ROLE authenticated');
    await selectAccount(applicant);
    await assert.rejects(db.query(availability), { code: '42501' });
    await assert.rejects(cancel(first.request_id), { code: '42501' });
  } finally {
    await db.close();
  }
});
