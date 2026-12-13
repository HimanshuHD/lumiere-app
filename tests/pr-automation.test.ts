import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDocsOnlyComparison, latestUnreviewedRetarget, matchesReadyRequest, pullRequestFromRun } from '../scripts/pages/pr-automation.mjs';

const head = 'a'.repeat(40);
const request = { number: 208, base: { ref: 'staging', repo: { id: 42 } }, head: { sha: head, repo: { id: 42 } } };
const path = '.github/workflows/validate.yml';
const run = {
  event: 'pull_request', conclusion: 'success', path, repository: { id: 42 },
  head_repository: { id: 42 }, head_sha: head, pull_requests: [request],
};

test('takes only an unambiguous PR identity from the expected completed workflow', () => {
  assert.deepEqual(pullRequestFromRun(run, 42, path), request);
  for (const change of [
    { event: 'workflow_dispatch' }, { conclusion: 'failure' }, { path: 'unexpected.yml' },
    { repository: { id: 43 } }, { head_repository: { id: 43 } },
    { head_sha: 'b'.repeat(40) }, { pull_requests: [] }, { pull_requests: [request, request] },
  ]) assert.equal(pullRequestFromRun({ ...run, ...change }, 42, path), null);
});

test('rechecks the live PR for changes in state, base, head or repository', () => {
  const pr = { ...request, state: 'open', draft: false };
  assert.equal(matchesReadyRequest(pr, request), true);
  assert.equal(matchesReadyRequest({ ...pr, draft: true }, request), false);
  assert.equal(matchesReadyRequest({ ...pr, base: { ...pr.base, ref: 'main' } }, request), false);
  assert.equal(matchesReadyRequest({ ...pr, head: { ...pr.head, sha: 'c'.repeat(40) } }, request), false);
  assert.equal(matchesReadyRequest({ ...pr, head: { ...pr.head, repo: { id: 43 } } }, request), false);
});

test('docs-only eligibility rejects mixed changes, moves across the boundary and capped results', () => {
  const doc = { filename: 'docs/development/catalog-import-budgets.md' };
  assert.equal(isDocsOnlyComparison([doc]), true);
  assert.equal(isDocsOnlyComparison([{ ...doc, previous_filename: 'README.md' }]), true);
  assert.equal(isDocsOnlyComparison([{ ...doc, previous_filename: 'src/page.tsx' }]), false);
  assert.equal(isDocsOnlyComparison([doc, { filename: '.github/workflows/validate.yml' }]), false);
  assert.equal(isDocsOnlyComparison(Array(300).fill(doc)), false);
  assert.equal(isDocsOnlyComparison([]), false);
});

test('retargeting acts on an unreviewed base change and preserves a later ready action', () => {
  const date = '2026-12-13T04:00:00Z';
  const event = { __typename: 'BaseRefChangedEvent', id: 'event-1', currentRefName: 'staging', previousRefName: 'main', createdAt: date };
  const pr = { state: 'OPEN', isDraft: false, baseRefName: 'staging', headRefOid: head, timelineItems: { nodes: [event] } };
  assert.equal(latestUnreviewedRetarget(pr, request, date), event.id);
  assert.equal(latestUnreviewedRetarget(pr, request, '2026-12-13T03:59:59Z'), null);
  assert.equal(latestUnreviewedRetarget({ ...pr, isDraft: true }, request, date), null);
  assert.equal(latestUnreviewedRetarget({ ...pr, baseRefName: 'main' }, request, date), null);
  for (const __typename of ['ReadyForReviewEvent', 'ConvertToDraftEvent']) {
    const current = { ...pr, timelineItems: { nodes: [{ __typename }] } };
    assert.equal(latestUnreviewedRetarget(current, request, '2026-12-13T04:00:02Z'), null);
  }
});
