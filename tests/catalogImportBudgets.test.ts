import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const account = '38000000-0000-4000-8000-000000000001';
const other = '38000000-0000-4000-8000-000000000002';
const operation = '38000000-0000-4000-8000-000000000003';
const edition = 'test:budget-edition:epub';
const migrations = new URL('../supabase/migrations/', import.meta.url);

test('catalog import budgets enforce permissions, quota, publication, expiry, and cleanup', async () => {
  const db = new PGlite();
  const reserve = async (user = account, identity = edition, request: string | null = null) =>
    (await db.query<{ decision: { status: string; id?: string; file_bytes?: number; retry_after?: number } }>(
      'SELECT public.reserve_catalog_import($1, $2, $3) AS decision', [user, identity, request],
    )).rows[0].decision;
  const sharedEditions = (identities: string[]) => db.query<{ editions: string[] }>(
    'SELECT public.shared_catalog_feed_editions($1) AS editions', [identities],
  );
  const allowanceQuery = 'SELECT * FROM public.get_my_catalog_import_allowance()';
  const readOwnAllowance = (id: string) => db.transaction(async tx => {
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [id]);
    await tx.exec('SET LOCAL ROLE authenticated');
    return (await tx.query(allowanceQuery)).rows[0];
  });
  const finish = (id: string, user: string, bytes: number) =>
    db.query('SELECT public.finish_catalog_import($1, $2, $3)', [id, user, bytes]);
  const attempt = async (user: string) =>
    (await db.query<{ wait: number }>('SELECT public.record_catalog_import_attempt($1) AS wait', [user])).rows[0].wait;
  const prepare = async (id: string) =>
    (await db.query<{ path: string }>(
      "SELECT public.prepare_catalog_import_upload($1, $2, 'epub', 100, 128) AS path", [id, account],
    )).rows[0].path;
  const expire = (id: string, minutes: number) =>
    db.query("UPDATE catalog_moderation.import_reservations SET expires_at = now() - make_interval(mins => $2) WHERE id = $1",
      [id, minutes]);
  try {
    await db.exec(readFileSync(new URL('../scripts/schema-platform-fixture.sql', import.meta.url), 'utf8'));
    for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    await db.query("INSERT INTO auth.users (id, raw_app_meta_data) VALUES ($1, '{}'), ($2, '{\"role\":\"admin\"}')", [account, other]);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET ROLE ${role}`);
      await assert.rejects(db.query(allowanceQuery), { code: '42501' });
      await assert.rejects(sharedEditions([edition]), { code: '42501' });
      await assert.rejects(reserve(), { code: '42501' });
      await assert.rejects(attempt(account), { code: '42501' });
      await assert.rejects(finish(operation, account, 0), { code: '42501' });
      await assert.rejects(prepare(operation), { code: '42501' });
      await assert.rejects(db.query(
        "SELECT public.publish_reserved_catalog_import($1, $2, '{}')", [operation, account],
      ), { code: '42501' });
      await assert.rejects(db.exec('SELECT * FROM catalog_moderation.import_budget_usage'), { code: '42501' });
      await db.exec('RESET ROLE');
    }
    await db.exec(`UPDATE catalog_moderation.import_budget_policy SET account_daily_imports = 1,
      account_attempts = 1, global_attempts = 2, global_concurrency = 1,
      account_daily_bytes = 100000, global_daily_bytes = 200000, additional_storage_bytes = 2000`);
    await db.exec('SET ROLE service_role');
    assert.equal(await attempt(account), 0);
    assert.equal(await attempt(account), 300);
    assert.equal(await attempt(other), 0);
    assert.equal(await attempt(operation), 300);

    const first = await reserve(account, edition, operation);
    assert.equal(first.status, 'reserved');
    assert.equal(first.file_bytes, 2000);
    assert.equal((await reserve(account, 'test:other')).status, 'account_busy');
    assert.equal((await reserve(other, edition)).status, 'edition_busy');
    assert.equal((await reserve(other, 'test:other')).status, 'capacity');
    await db.exec('RESET ROLE');
    assert.deepEqual(await readOwnAllowance(account), { imported: 0, daily_limit: 1, remaining: 1, retry_after_seconds: null });
    await finish(first.id!, account, 1500);

    const retry = await reserve(account, edition, operation);
    assert.equal(retry.status, 'reserved');
    const storagePath = await prepare(retry.id!);
    await db.exec('RESET ROLE');
    assert.equal((await db.query('SELECT count(*)::int AS count FROM public.document_lifecycle_recovery WHERE cleanup_not_before > now()')).rows[0].count, 1);
    const publication = {
      id: retry.id, title: 'Budget fixture', author: 'QA', category: 'Others',
      reading_time: 1, summary: 'Budget fixture', chapters: [], is_featured: false,
      source_identity: edition, source_url: 'https://example.test/fixture.epub',
      file_storage_path: storagePath, file_format: 'epub', file_name: 'fixture.epub',
    };
    const publish = (id: string, document = publication) =>
      db.query<{ publication: { remainingDailyImports: number } }>(
        'SELECT public.publish_reserved_catalog_import($1, $2, $3) AS publication', [id, account, document],
      );
    await assert.rejects(publish(retry.id!, { ...publication, file_storage_path: 'other.epub' }), { code: 'PT409' });
    await db.exec('UPDATE catalog_moderation.import_budget_policy SET paused = true');
    assert.equal((await publish(retry.id!)).rows[0].publication.remainingDailyImports, 0);
    await db.exec('UPDATE catalog_moderation.import_budget_policy SET paused = false');
    await db.exec('SET ROLE service_role');
    assert.deepEqual((await sharedEditions([edition, 'test:other'])).rows[0].editions, [edition]);
    await db.exec('RESET ROLE');
    await finish(retry.id!, account, 999);
    await assert.rejects(publish(retry.id!), { code: 'PT409' });
    assert.equal((await db.query('SELECT count(*)::int AS count FROM public.document_lifecycle_recovery')).rows[0].count, 0);
    const allowance = await reserve(account, 'test:other');
    assert.equal(allowance.status, 'allowance');
    assert.ok(allowance.retry_after! > 23 * 3600);
    assert.equal((await reserve(account, edition, operation)).status, 'reuse');
    const editBudget = (revision: number, action: string, limits: Record<string, number> = {}, minutes?: number) =>
      db.transaction(async tx => {
        await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [other]);
        await tx.exec('SET LOCAL ROLE authenticated');
        await tx.query("SELECT public.change_admin_catalog_import_policy($1, $2, 'Budget integration fixture', $3, $4)",
          [revision, action, limits, minutes ?? null]);
      });
    await editBudget(0, 'override', { account_daily_imports: 2 }, 5);
    assert.deepEqual(await readOwnAllowance(account), {
      imported: 1, daily_limit: 2, remaining: 1, retry_after_seconds: null,
    });
    await editBudget(1, 'end_override');

    const { retry_after_seconds: cooldown, ...fullAllowance } = (await readOwnAllowance(account))!;
    assert.deepEqual(fullAllowance, { imported: 1, daily_limit: 1, remaining: 0 });
    assert.ok(Number(cooldown) > 23 * 3600 && Number(cooldown) <= 24 * 3600);
    assert.deepEqual(await readOwnAllowance(other), { imported: 0, daily_limit: 1, remaining: 1, retry_after_seconds: null });
    await db.exec('UPDATE pilot_admission.settings SET enabled = true');
    await assert.rejects(readOwnAllowance(account), { code: '42501' });
    await db.exec('UPDATE pilot_admission.settings SET enabled = false');
    assert.equal((await reserve(account, 'test:other', operation)).status, 'request_conflict');
    await db.exec('UPDATE catalog_moderation.import_budget_policy SET paused = true');
    assert.equal((await reserve(other, edition)).status, 'reuse');
    assert.equal((await reserve(other, 'test:other')).status, 'paused');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [other]);
    await db.query("SELECT public.set_catalog_edition_state($1, 'active', 'blocked', 'Test moderation')", [edition]);
    assert.equal((await reserve(other, edition)).status, 'unavailable');
    assert.deepEqual((await sharedEditions([edition])).rows[0].editions, []);
    await db.exec('UPDATE catalog_moderation.import_budget_policy SET paused = false, additional_storage_bytes = 3000, account_daily_bytes = 69000, global_daily_bytes = 100000');
    const abandoned = await reserve(other, 'test:abandoned');
    assert.equal(abandoned.status, 'reserved');
    await expire(abandoned.id!, 1);
    await finish(abandoned.id!, other, 0);
    assert.equal((await reserve(other, 'test:next')).status, 'byte_budget');
    const stats = await db.query('SELECT daily_publications::int, daily_failed_or_expired::int, daily_accounted_bytes::int, active_reservations::int FROM catalog_moderation.import_budget_usage');
    assert.deepEqual(stats.rows[0], {
      daily_publications: 1, daily_failed_or_expired: 2, daily_accounted_bytes: 1500 + 128 + 65536 + abandoned.file_bytes!, active_reservations: 0,
    });
    assert.equal((await reserve(account, 'test:next')).status, 'allowance');

    await db.exec('UPDATE catalog_moderation.import_budget_policy SET account_daily_imports = 5, account_daily_bytes = 200000, global_daily_bytes = 400000, additional_storage_bytes = 300');
    const pending = await reserve(account, 'test:cleanup');
    const pendingPath = await prepare(pending.id!);
    await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('documents', $1)", [pendingPath]);
    await expire(pending.id!, 6);
    await assert.rejects(publish(pending.id!, { ...publication, source_identity: 'test:cleanup', file_storage_path: pendingPath }), { code: 'PT409' });
    const held = await reserve(account, 'test:while-pending');
    assert.equal(held.file_bytes, 100);
    await finish(held.id!, account, 0);
    await db.query('DELETE FROM storage.objects WHERE name = $1', [pendingPath]);
    assert.equal((await reserve(account, 'test:after-cleanup')).file_bytes, 200);
    await db.query("UPDATE catalog_moderation.import_reservations SET published_at = now() - interval '25 hours' WHERE id = $1",
      [retry.id]);
    assert.deepEqual(await readOwnAllowance(account), { imported: 0, daily_limit: 5, remaining: 5, retry_after_seconds: null });
    await db.exec('UPDATE catalog_moderation.import_budget_policy SET account_daily_imports = 2');
    await db.query(`
      INSERT INTO catalog_moderation.import_reservations
        (user_id, source_identity, reserved_file_bytes, reserved_network_bytes, expires_at, published_at)
      SELECT $1, 'test:history:' || hours, 1, 1, now(),
             now() - make_interval(hours => hours)
      FROM unnest(ARRAY[1, 3, 5, 26]) AS history(hours)
    `, [account]);
    const { retry_after_seconds: reducedLimitCooldown, ...reducedLimit } = (await readOwnAllowance(account))!;
    assert.deepEqual(reducedLimit, { imported: 3, daily_limit: 2, remaining: 0 });
    assert.ok(Number(reducedLimitCooldown) > 20 * 3600 + 59 * 60 && Number(reducedLimitCooldown) <= 21 * 3600);
  } finally {
    await db.close();
  }
});
