import assert from 'node:assert/strict';
import test from 'node:test';
import { findPromotionValidation } from '../scripts/pages/validation-reuse.mjs';

const repo = 'owner/lumiere';
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const candidate = 'c'.repeat(40);
const merged = 'd'.repeat(40);
const publisher = 'e'.repeat(40);
const config = 'current-config';

function fixture(options: Record<string, boolean> = {}) {
  const release = options.release === true;
  const sync = options.sync === true;
  const prRun = release || sync;
  const pr = { number: 9, head: { sha: head, ref: release ? 'release/one' : sync ? 'sync/one' : 'feature/one' }, base: { ref: release ? 'main' : 'staging' } };
  const workflowPath = '.github/workflows/validation-evidence.yml';
  const run = {
    id: 100, run_attempt: 2, status: 'completed', conclusion: 'success',
    path: '.github/workflows/' + (prRun ? 'validate.yml' : 'promote-pages.yml'),
    event: prRun ? 'pull_request' : 'workflow_dispatch',
    head_branch: prRun ? pr.head.ref : 'main', head_sha: prRun ? head : publisher,
    repository: { full_name: repo }, head_repository: { full_name: repo },
    referenced_workflows: options.wrongRef ? [] : [{
      sha: candidate, ref: 'refs/pull/9/merge', path: `${repo}/${workflowPath}@${candidate}`,
    }],
  };
  const preview = { pr: options.otherPr ? 10 : 9, head, base, sha: candidate, run: '100' };
  const jobPrefix = prRun ? '' : 'Validate deployment revision / ';
  const jobs = ['Application tests', 'Supabase migration and function tests', 'Validation evidence / Record successful validation']
    .map((name, index) => ({ name: jobPrefix + name, conclusion: options.failedTests && index === 1 ? 'failure' : 'success' }));
  const responses = {
    [`git/commits/${merged}`]: { tree: { sha: 'tree' } },
    [`git/commits/${candidate}`]: {
      tree: { sha: options.changedTree ? 'changed-tree' : 'tree' },
      parents: [{ sha: options.changedBase ? head : base }, { sha: head }],
    },
    ...(!sync && { 'contents/manifest.json?ref=pages-state': { content: Buffer.from(JSON.stringify({ preview })).toString('base64') } }),
    [`commits/${candidate}/statuses?per_page=100`]: options.unverified ? [] : [{
      context: 'Staging sign-off', state: 'success', description: 'Main sync verified',
      creator: { login: options.otherAuthor ? 'another-bot' : 'github-actions[bot]' },
    }],
    [`commits/${head}/statuses?per_page=100`]: options.unverified ? [] : [...(options.superseded ? [{ context: 'Preview verified', state: 'pending' }] : []), {
      context: 'Preview verified', state: 'success', description: 'Verified preview run 100',
      creator: { login: options.otherAuthor ? 'another-bot' : 'github-actions[bot]' },
    }],
    'actions/runs/100': run,
    'actions/runs/100/artifacts?per_page=100': { artifacts: [{
      name: `lumiere-validation-${options.oldAttempt ? 1 : 2}-${prRun ? 9 : 0}-${options.changedConfig ? 'old-config' : config}-${candidate}`,
      expired: options.expired,
    }] },
    'actions/runs/100/attempts/2/jobs?per_page=100': { jobs },
    [`actions/workflows/validate.yml/runs?event=pull_request&status=success&head_sha=${head}&per_page=20`]: { workflow_runs: prRun ? [run] : [] },
  };
  const api = async (path: string) => {
    if (path.startsWith('contents/.github/') || path.startsWith('contents/scripts/')) {
      return { sha: options.changedWorkflow ? 'different-workflow' : 'trusted-workflow' };
    }
    assert.ok(path in responses, path);
    return responses[path as keyof typeof responses];
  };
  return { api, trustedBlob: () => 'trusted-workflow', config, repo, pr, mergedSha: merged, mergedBase: base };
}

test('reuses trusted staging preview and release PR evidence', async () => {
  assert.equal(await findPromotionValidation(fixture()), 100);
  assert.equal(await findPromotionValidation(fixture({ release: true })), 100);
});

test('requires the GitHub-resolved PR workflow ref', async () => {
  assert.equal(await findPromotionValidation(fixture({ release: true, wrongRef: true })), '');
});

test('falls back when the confirmed tree, parents, or workflow differ', async () => {
  for (const options of [{ changedTree: true }, { changedBase: true }, { changedWorkflow: true }]) {
    assert.equal(await findPromotionValidation(fixture(options)), '');
  }
});

test('falls back when evidence is from a different attempt or configuration, expired, or incomplete', async () => {
  for (const options of [{ oldAttempt: true }, { changedConfig: true }, { expired: true }, { failedTests: true }, { unverified: true }]) {
    assert.equal(await findPromotionValidation(fixture(options)), '');
  }
});

test('rejects a superseded preview verification', async () => {
  assert.equal(await findPromotionValidation(fixture({ superseded: true })), '');
});

test('uses clean sync PR tests without looking for a deployed preview', async () => {
  assert.equal(await findPromotionValidation(fixture({ sync: true })), 100);
  assert.equal(await findPromotionValidation(fixture({ sync: true, unverified: true })), '');
  assert.equal(await findPromotionValidation(fixture({ sync: true, changedTree: true })), '');
});

test('rejects clean sync evidence from an earlier staging base', async () => {
  assert.equal(await findPromotionValidation(fixture({ sync: true, changedBase: true })), '');
});

test('rejects preview and sync sign-off from another author', async () => {
  assert.equal(await findPromotionValidation(fixture({ otherAuthor: true })), '');
  assert.equal(await findPromotionValidation(fixture({ otherAuthor: true, sync: true })), '');
});

test('rejects preview evidence belonging to another PR on the same revision', async () => {
  assert.equal(await findPromotionValidation(fixture({ otherPr: true })), '');
});
