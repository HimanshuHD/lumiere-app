import { supabase } from './client';

export type ModeratorRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

const availabilityValues = ['eligible', 'pending', 'cooldown', 'rate_limited', 'ineligible'] as const;
export type ModeratorRequestAvailability = typeof availabilityValues[number];
export type ModeratorRequestCursor = { createdAt: string; id: string };

export function readModeratorRequestStatus(value: string | null): ModeratorRequestStatus {
  if (value === 'pending' || value === 'approved' || value === 'rejected' || value === 'cancelled') return value;
  throw new Error('The server returned an unknown request status.');
}

function submissionError(code: string) {
  switch (code) {
    case '23505': return 'You already have a pending request. Refresh request status to view it.';
    case 'P0001': return 'You need to wait before applying again. Refresh request status to see when you can apply.';
    case '42501': return 'Your account is currently ineligible to request moderator access.';
    default: return 'Could not confirm your request. Try again.';
  }
}

export async function getModeratorRequestAvailability(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_moderator_request_availability').abortSignal(signal);
  const row = data?.[0];
  const availability = availabilityValues.find(value => value === row?.availability);
  if (error || data?.length !== 1 || !row || !availability) throw new Error('Could not load request availability.');
  return { availability, nextEligibleAt: row.next_eligible_at, pendingId: row.pending_request_id };
}

export async function listMyModeratorRequests(limit: number, cursor: ModeratorRequestCursor | undefined, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('list_my_moderator_requests', {
    p_limit: limit,
    ...(cursor ? { p_before_created_at: cursor.createdAt, p_before_id: cursor.id } : {}),
  }).abortSignal(signal);
  if (error || !data) throw new Error('Could not load request history.');
  return data.map(row => {
    if (!row.request_id || !row.created_at || row.reason === null) throw new Error('The server returned incomplete request history.');
    return {
      id: row.request_id, status: readModeratorRequestStatus(row.status), reason: row.reason,
      createdAt: row.created_at, resolvedAt: row.resolved_at, rejectionReason: row.rejection_reason,
    };
  });
}

// Bind writes to the account that opened the dialog even if Auth changes during the fetch.
export async function moderatorRequestAuthorization(accountId: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== accountId) throw new Error('Your account changed. Refresh your request status.');
  return 'Bearer ' + data.session.access_token;
}

export async function submitModeratorRequest(accountId: string, submissionId: string, reason: string) {
  const authorization = await moderatorRequestAuthorization(accountId);
  const { data, error } = await supabase.rpc('submit_moderator_request', {
    p_submission_id: submissionId, p_reason: reason,
  }).setHeader('Authorization', authorization);
  if (error) throw new Error(submissionError(error.code));
  if (data?.length !== 1 || !data[0]?.request_id) throw new Error('Could not confirm your request. Try again.');
  return readModeratorRequestStatus(data[0].request_status);
}

export async function cancelModeratorRequest(accountId: string, requestId: string) {
  const authorization = await moderatorRequestAuthorization(accountId);
  const { data, error } = await supabase.rpc('cancel_moderator_request', { p_request_id: requestId })
    .setHeader('Authorization', authorization);
  if (error?.code === 'P0002') throw new Error('This request is no longer available. Refresh to see your history.');
  if (error) throw new Error('Could not confirm the cancellation. Try again.');
  return readModeratorRequestStatus(data);
}
