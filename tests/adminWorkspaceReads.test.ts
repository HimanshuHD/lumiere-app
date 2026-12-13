import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import type { ImportPolicySnapshot } from '../src/domain/catalog-import-policy.ts';
import { PGlite } from '@electric-sql/pglite';

const admin = '40000000-0000-0000-0000-000000000001';
const moderator = '40000000-0000-0000-0000-000000000002';
const reader = '40000000-0000-0000-0000-000000000003';
const anonymous = '40000000-0000-0000-0000-000000000004';
const reserved = '40000000-0000-0000-0000-000000000005';

test('admin workspace reads use current authority and return bounded, sanitized rows', async () => {
  const db = new PGlite();
  try {
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    await db.query(`
      INSERT INTO auth.users (id, raw_app_meta_data, raw_user_meta_data, email, created_at, is_anonymous)
      VALUES
        ($1, '{"role":"admin"}', '{}', 'admin@example.test', now(), false),
        ($2, '{}', '{"name":"Provider name","private":"internal"}', 'mod@example.test', now(), false),
        ($3, '{}', '{"role":"admin","full_name":"Reader % Name"}', 'reader@example.test', now(), false),
        ($4, '{}', '{}', NULL, now(), true),
        ($5, '{"role":"reserved"}', '{}', NULL, now(), false)
    `, [admin, moderator, reader, anonymous, reserved]);
    await db.query("INSERT INTO public.profiles (id, full_name) VALUES ($1, 'Featured Moderator')", [moderator]);
    await db.exec(`
      INSERT INTO public.documents (title, author, origin, visibility, source_identity)
      VALUES ('Fixture catalog book', 'Fixture author', 'catalog_import', 'shared', 'fixture:admin-workspace:epub');
      INSERT INTO catalog_moderation.editions (source_identity, state, reason)
      VALUES ('fixture:admin-workspace:epub', 'unlisted', 'Fixture'),
        ('fixture:deleted:epub', 'blocked', 'Retained restriction'),
        ('fixture:active:epub', 'active', 'Fixture');
    `);

    await db.exec('SET ROLE anon');
    const summary = 'SELECT * FROM public.get_admin_workspace_summary()';
    const list = 'SELECT * FROM public.list_admin_workspace_users';
    const history = 'SELECT * FROM public.list_admin_moderator_access_history';
    const importPolicy = 'SELECT public.get_admin_catalog_import_policy() AS policy';
    const readPolicy = async () => (await db.query<{ policy: ImportPolicySnapshot }>(importPolicy)).rows[0].policy;
    const editPolicy = (revision: number, action: string, change = {}, duration?: number, reason = 'Test fixture') =>
      db.query<{ revision: number }>('SELECT public.change_admin_catalog_import_policy($1,$2,$3,$4,$5) AS revision',
        [revision, action, reason, change, duration ?? null]);
    const calls = [summary, list + '()', history + '(NULL)', importPolicy];
    for (const sql of calls) await assert.rejects(db.query(sql), { code: '42501' });

    await db.exec('SET ROLE authenticated');
    const selectAccount = (id: string) => db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
    await selectAccount(admin);
    const originalPolicy = await readPolicy();
    assert.deepEqual(originalPolicy.base, {
      paused: false, account_daily_imports: 10, account_concurrency: 1, global_concurrency: 3,
      account_attempts: 20, global_attempts: 120, account_daily_bytes: 335544320,
      global_daily_bytes: 2147483648, additional_storage_bytes: 1073741824,
    });
    assert.deepEqual(originalPolicy.effective, originalPolicy.base);
    for (const change of [{ paused: true }, { account_daily_imports: 0 }, { account_concurrency: 5 }, { global_daily_bytes: 9007199254740992 }]) {
      await assert.rejects(editPolicy(0, 'save', change), { code: '22023' });
    }
    await assert.rejects(editPolicy(0, 'pause', {}, undefined, ' '), { code: '22023' });
    await assert.rejects(editPolicy(0, 'override', { account_daily_imports: 1 }, 0), { code: '22023' });
    assert.deepEqual((await readPolicy()).audit, []);
    assert.equal((await editPolicy(0, 'save', { account_daily_imports: 5 })).rows[0].revision, 1);
    await assert.rejects(editPolicy(0, 'pause'), { code: 'PT409' });
    assert.equal((await editPolicy(1, 'override', { account_daily_imports: 1 }, 5)).rows[0].revision, 2);
    const overridden = await readPolicy();
    assert.equal(overridden.effective.account_daily_imports, 1);
    assert.equal(overridden.base.account_daily_imports, 5);
    assert.equal(overridden.audit[0].actor, admin);
    assert.equal(overridden.audit[0].before_policy.effective.account_daily_imports, 5);
    assert.equal(overridden.audit[0].after_policy.effective.account_daily_imports, 1);
    assert.equal((await editPolicy(2, 'end_override')).rows[0].revision, 3);
    assert.equal((await readPolicy()).effective.account_daily_imports, 5);
    assert.equal((await editPolicy(3, 'override', { account_daily_imports: 1 }, 5)).rows[0].revision, 4);
    await db.exec('RESET ROLE');
    await db.exec("UPDATE catalog_moderation.import_policy_controls SET override_expires_at = now() - interval '1 second' WHERE singleton");
    await db.exec('SET ROLE authenticated');
    assert.equal((await readPolicy()).override, null);
    assert.equal((await readPolicy()).effective.account_daily_imports, 5);
    assert.equal((await editPolicy(4, 'pause')).rows[0].revision, 5);
    assert.equal((await readPolicy()).effective.paused, true);
    assert.equal((await editPolicy(5, 'resume')).rows[0].revision, 6);
    assert.equal((await readPolicy()).effective.paused, false);
    assert.equal((await readPolicy()).audit.length, 6);
    await assert.rejects(db.query('SELECT * FROM catalog_moderation.import_budget_policy'), { code: '42501' });
    await db.query("SELECT public.set_catalog_moderator_access($1, true, 0, 'Grant fixture')", [moderator]);
    assert.deepEqual((await db.query(summary)).rows, [{
      registered_users: 4, catalog_moderators: 1, canonical_catalog_documents: 1, unlisted_editions: 1, blocked_editions: 1,
    }]);

    const pageOne = (await db.query<{ user_id: string }>(list + '(p_limit => 2)')).rows;
    const pageTwo = (await db.query<{ user_id: string }>(list + '(p_after_user_id => $1, p_limit => 2)', [pageOne[1].user_id])).rows;
    assert.deepEqual([...pageOne, ...pageTwo].map(row => row.user_id), [admin, moderator, reader, reserved]);
    assert.deepEqual(
      (await db.query(`SELECT user_id, catalog_role, moderator_revision, can_manage_moderator_access
        FROM public.list_admin_workspace_users()`)).rows,
      [
        { user_id: admin, catalog_role: 'admin', moderator_revision: 0, can_manage_moderator_access: false },
        { user_id: moderator, catalog_role: 'catalog_moderator', moderator_revision: 1, can_manage_moderator_access: true },
        { user_id: reader, catalog_role: 'user', moderator_revision: 0, can_manage_moderator_access: true },
        { user_id: reserved, catalog_role: 'user', moderator_revision: 0, can_manage_moderator_access: false },
      ],
    );
    const match = await db.query<{ user_id: string; display_name: string }>(
      list + "(p_search => ' FEATURED moderator ', p_role => 'catalog_moderator')",
    );
    assert.equal(match.rows.length, 1);
    assert.equal(match.rows[0].display_name, 'Featured Moderator');
    assert.equal(match.rows[0].user_id, moderator);
    assert.deepEqual(match.fields.map(field => field.name), [
      'user_id', 'display_name', 'email', 'created_at', 'catalog_role', 'moderator_revision', 'can_manage_moderator_access',
      'pending_moderator_request_id',
    ]);
    assert.equal((await db.query(list + "(p_search => 'READER@EXAMPLE')")).rows.length, 1);
    assert.equal((await db.query(list + "(p_search => '%')")).rows.length, 1);
    assert.equal((await db.query(list + "(p_search => 'missing')")).rows.length, 0);

    for (const sql of [
      list + "(p_role => 'owner')", list + '(p_search => repeat(\'a\', 101))',
      list + '(p_limit => 101)', list + '(p_limit => NULL)',
      history + '(NULL)', history + '($1, p_before_revision => 0)', history + '($1, p_limit => 101)',
    ]) {
      await assert.rejects(db.query(sql, sql.includes('$1') ? [moderator] : []), { code: '22023' });
    }

    for (const user of [moderator, reader, anonymous]) {
      await selectAccount(user);
      for (const sql of calls) await assert.rejects(db.query(sql), { code: '42501' });
      await assert.rejects(editPolicy(6, 'pause'), { code: '42501' });
    }

    await selectAccount(admin);
    await db.query("SELECT public.set_catalog_moderator_access($1, false, 1, 'Revoke fixture')", [moderator]);
    const latest = (await db.query<{ revision: number; reason: string; actor_id: string; enabled: boolean }>(
      history + '($1, p_limit => 1)', [moderator],
    )).rows[0];
    assert.equal(latest.revision, 2);
    assert.equal(latest.reason, 'Revoke fixture');
    assert.equal(latest.actor_id, admin);
    assert.equal(latest.enabled, false);
    const previous = await db.query<{ revision: number }>(history + '($1, p_before_revision => $2)', [moderator, latest.revision]);
    assert.equal(previous.rows[0].revision, 1);
    assert.deepEqual((await db.query(history + '($1)', [reader])).rows, []);
    assert.equal((await db.query<{ catalog_moderators: number }>(summary)).rows[0].catalog_moderators, 0);

    await db.exec('RESET ROLE');
    await db.exec('UPDATE pilot_admission.settings SET enabled = true');
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query(importPolicy), { code: '42501' });
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO pilot_admission.approved_accounts (user_id) VALUES ($1)', [admin]);
    await db.exec('SET ROLE authenticated');
    assert.equal((await db.query(importPolicy)).rows.length, 1);
    await db.exec('RESET ROLE');
    await db.query("UPDATE auth.users SET raw_app_meta_data = '{}' WHERE id = $1", [admin]);
    await db.exec('SET ROLE authenticated');
    for (const sql of calls) await assert.rejects(db.query(sql), { code: '42501' });
  } finally {
    await db.close();
  }
});
