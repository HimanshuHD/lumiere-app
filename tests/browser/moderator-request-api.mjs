import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyModeratorRequestApi({ applicant, other, admin, client, users, suffix, password, check }) {
  const reason = 'I can help inspect the impact of catalog deletion.';
  const submit = (client, key) => client.rpc('submit_moderator_request', {
    p_submission_id: key, p_reason: reason,
  });
  const history = client => client.rpc('list_my_moderator_requests');
  const cancel = (client, requestId) => client.rpc('cancel_moderator_request', { p_request_id: requestId });

  const signedOut = client();
  assert.equal((await history(signedOut)).error?.code, '42501');
  assert.equal((await submit(signedOut, randomUUID())).error?.code, '42501');

  const keys = [randomUUID(), randomUUID()];
  const results = await Promise.all(keys.map(key => submit(applicant, key)));
  assert.equal(results.filter(result => result.error === null).length, 1);
  const winner = results.findIndex(result => result.error === null);
  assert.equal(results[1 - winner].error?.code, '23505');
  const [request] = check(results[winner]);
  assert.equal(request.request_status, 'pending');
  assert.deepEqual(check(await submit(applicant, keys[winner])), [request]);
  assert.deepEqual(check(await history(other)), []);
  assert.equal((await cancel(other, request.request_id)).error?.code, 'P0002');
  assert.equal(check(await applicant.rpc('current_catalog_role')), 'user');

  assert.equal(check(await cancel(applicant, request.request_id)), 'cancelled');
  assert.deepEqual(check(await submit(applicant, keys[winner])), [{ ...request, request_status: 'cancelled' }]);
  const ownHistory = check(await history(applicant));
  assert.equal(ownHistory.length, 1);
  assert.equal(ownHistory[0].status, 'cancelled');
  assert.deepEqual(Object.keys(ownHistory[0]).sort(), [
    'created_at', 'reason', 'rejection_reason', 'request_id', 'resolved_at', 'status',
  ]);
  const reviewerEmail = `request-reviewer-${suffix}@example.test`;
  const { user: reviewerAccount } = check(await admin.auth.admin.createUser({
    email: reviewerEmail, password, email_confirm: true, app_metadata: { role: 'admin' },
  }));
  users.push(reviewerAccount.id);
  const reviewer = client(), otherReviewerSession = client();
  check(await reviewer.auth.signInWithPassword({ email: reviewerEmail, password }));
  check(await otherReviewerSession.auth.signInWithPassword({ email: reviewerEmail, password }));
  const review = (session, requestId, decision) => session.rpc('review_moderator_request', {
    p_request_id: requestId, p_decision: decision, p_expected_revision: 0,
    p_reason: 'Catalog training reviewed.', p_internal_note: 'Private review fixture.',
  });
  const setAccess = (userId, enabled, revision) => reviewer.rpc('set_catalog_moderator_access', {
    p_target: userId, p_enabled: enabled, p_expected_revision: revision, p_reason: 'Test cleanup.',
  });

  const [pending] = check(await submit(applicant, randomUUID()));
  const applicantId = check(await applicant.auth.getUser()).user.id;
  const deniedManual = await setAccess(applicantId, true, 0);
  assert.equal(deniedManual.error?.code, 'PT409');
  assert.equal(deniedManual.error?.details, pending.request_id);
  const [approvedOrResolved, cancelledOrResolved] = await Promise.all([
    review(reviewer, pending.request_id, 'approved'), cancel(applicant, pending.request_id),
  ]);
  const [recorded] = check(approvedOrResolved);
  assert.equal(recorded.request_status, check(cancelledOrResolved));
  assert.ok(['approved', 'cancelled'].includes(recorded.request_status));
  assert.equal(recorded.decision_applied, recorded.request_status === 'approved');
  if (recorded.request_status === 'approved') {
    assert.equal(check(await applicant.rpc('current_catalog_role')), 'catalog_moderator');
    assert.equal(check(await setAccess(applicantId, false, 1)), 2);
    const [replay] = check(await review(reviewer, pending.request_id, 'approved'));
    assert.deepEqual(replay, { ...recorded, decision_applied: false });
  }
  assert.equal(check(await applicant.rpc('current_catalog_role')), 'user');

  const [competing] = check(await submit(other, randomUUID()));
  const decisions = await Promise.all([
    review(reviewer, competing.request_id, 'approved'),
    review(otherReviewerSession, competing.request_id, 'rejected'),
  ]);
  const [first, second] = decisions.map(result => check(result)[0]);
  assert.equal(first.request_status, second.request_status);
  assert.notEqual(first.decision_applied, second.decision_applied);
  if (first.request_status === 'approved') {
    const otherId = check(await other.auth.getUser()).user.id;
    assert.equal(check(await setAccess(otherId, false, 1)), 2);
  }
  assert.equal(check(await reviewer.rpc('count_pending_moderator_requests')), 0);
  assert.equal(JSON.stringify(check(await history(other))).includes('Private review fixture.'), false);
  console.log('PASS: moderator request ownership, review races, access revisions, and privacy through disposable Supabase.');
}
