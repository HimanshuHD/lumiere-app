import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyModeratorRequestApi({ applicant, other, signedOut, check }) {
  const reason = 'I can help inspect the impact of catalog deletion.';
  const submit = (client, key) => client.rpc('submit_moderator_request', {
    p_submission_id: key, p_reason: reason,
  });
  const history = client => client.rpc('list_my_moderator_requests');
  const cancel = (client, requestId) => client.rpc('cancel_moderator_request', { p_request_id: requestId });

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
  console.log('PASS: moderator request ownership and idempotence through disposable Supabase.');
}
