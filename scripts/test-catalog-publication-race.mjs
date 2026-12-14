import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { readTestStackStatus } from './test-stack-status.mjs';

readTestStackStatus();
const project = readFileSync('.test-stack/supabase/config.toml', 'utf8')
  .match(/^project_id = "(lumiere-quality-test-[a-f0-9-]+)"$/m)?.[1];
assert.ok(project, 'Expected an isolated Supabase test project');
const container = `supabase_db_${project}`;
const psql = ['psql', '-XAtq', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
const actor = randomUUID();
const document = randomUUID();
const identity = `publication-race:${document}:epub`;

function query(sql) {
  const result = spawnSync('docker', ['exec', container, ...psql, '-c', sql], { encoding: 'utf8', timeout: 15_000 });
  if (result.error) throw result.error;
  return result;
}

function run(sql) {
  const result = query(sql);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function session(name) {
  const process = spawn('docker', ['exec', '-i', '-e', `PGAPPNAME=${name}`, container, ...psql]);
  let stderr = '';
  process.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  process.stdout.resume();
  const done = new Promise(resolve => {
    process.once('error', error => resolve({ status: null, stderr: error.message }));
    process.once('close', status => resolve({ status, stderr }));
  });
  return { input: process.stdin, done };
}

async function waitForLock(name, granted) {
  const deadline = Date.now() + 10_000;
  while (run(`SELECT EXISTS (
    SELECT 1 FROM pg_locks JOIN pg_stat_activity USING (pid)
    WHERE application_name = '${name}' AND locktype = 'advisory' AND granted = ${granted}
  )`) !== 't') {
    assert.ok(Date.now() < deadline, `${name} did not reach the expected lock state`);
    await delay(100);
  }
}

const insert = `INSERT INTO public.documents (id,title,author,category,origin,visibility,source_identity)
  VALUES ('${document}','Race fixture','QA','Tests','catalog_import','shared','${identity}');`;
const setState = (previous, state) => `
  SELECT set_config('request.jwt.claim.sub', '${actor}', true);
  SELECT public.set_catalog_edition_state('${identity}', '${previous}', '${state}', 'Disposable concurrency test');`;

let moderation;
let publication;
try {
  run(`INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data)
    VALUES ('${actor}', 'authenticated', 'authenticated', '${actor}@example.test', '{"role":"admin"}');
    ${insert} ${setState('active', 'unlisted')}
    DELETE FROM public.documents WHERE id = '${document}';`);

  const unlisted = query(insert);
  assert.notEqual(unlisted.status, 0);
  assert.match(unlisted.stderr, /42501.*unavailable for import/);
  assert.equal(run(`SELECT public.catalog_import_edition_state('${identity}')`), 'unlisted');
  run(setState('unlisted', 'active'));

  moderation = session('lumiere-test-moderation');
  moderation.input.write(`BEGIN; SET LOCAL statement_timeout = '20s'; ${setState('active', 'blocked')}\n`);
  await waitForLock('lumiere-test-moderation', true);

  publication = session('lumiere-test-publication');
  publication.input.end(`SET statement_timeout = '20s'; ${insert}\n`);
  await waitForLock('lumiere-test-publication', false);
  moderation.input.end('COMMIT;\n');
  assert.equal((await moderation.done).status, 0);
  const result = await publication.done;
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /42501.*unavailable for import/);
  assert.equal(run(`SELECT count(*) FROM public.documents WHERE source_identity = '${identity}'`), '0');
  console.log('PASS: unlisted publication leaves the restriction intact and an in-flight publisher observes the committed block.');
} finally {
  if (moderation && !moderation.input.writableEnded) moderation.input.end('ROLLBACK;\n');
  await Promise.all([moderation?.done, publication?.done]);
  run(`DELETE FROM public.documents WHERE id = '${document}';
    DELETE FROM catalog_moderation.history WHERE source_identity = '${identity}';
    DELETE FROM catalog_moderation.editions WHERE source_identity = '${identity}';
    DELETE FROM auth.users WHERE id = '${actor}';`);
}

const competingActor = randomUUID();
const assertReservation = (user, source, expected) => `
  DO $$ BEGIN
    IF (public.reserve_catalog_import('${user}', '${source}') ->> 'status') IS DISTINCT FROM '${expected}' THEN
      RAISE EXCEPTION 'Expected reservation status ${expected}';
    END IF;
  END $$;`;
let reserved;
let competing;
try {
  run('UPDATE catalog_moderation.import_budget_policy SET global_concurrency = 1');
  reserved = session('lumiere-test-budget-reserved');
  reserved.input.write(`BEGIN; SET LOCAL statement_timeout = '20s'; ${assertReservation(actor, identity, 'reserved')}\n`);
  await waitForLock('lumiere-test-budget-reserved', true);
  competing = session('lumiere-test-budget-competing');
  competing.input.end(`SET statement_timeout = '20s';
    ${assertReservation(competingActor, identity, 'edition_busy')}
    ${assertReservation(actor, identity + ':other', 'account_busy')}
    ${assertReservation(competingActor, identity + ':other', 'capacity')}
  `);
  await waitForLock('lumiere-test-budget-competing', false);
  reserved.input.end('COMMIT;\n');
  const [first, second] = await Promise.all([reserved.done, competing.done]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);
  console.log('PASS: competing connections observe edition, account, and global capacity after the first reservation commits.');
} finally {
  if (reserved && !reserved.input.writableEnded) reserved.input.end('ROLLBACK;\n');
  await Promise.all([reserved?.done, competing?.done]);
  run(`DELETE FROM catalog_moderation.import_reservations WHERE user_id IN ('${actor}', '${competingActor}');
    UPDATE catalog_moderation.import_budget_policy SET global_concurrency = DEFAULT;`);
}
