import type { CatalogRole } from '@/domain/auth';
import { supabase } from '@/infrastructure/supabase/client';
import { moderatorRequestAuthorization, readModeratorRequestStatus, type ModeratorRequestStatus } from './moderator-requests';

export type ModeratorRequestFilter = ModeratorRequestStatus | 'history';
export type ModeratorReviewCursor = { at: string; id: string };
export class ModeratorReviewError extends Error {
  constructor(readonly code: string) {
    super(code === '40001' ? 'Moderator access changed. Refresh the request before reviewing it again.'
      : code === '42501' ? 'The account or reviewer is no longer eligible. Refresh the request.'
      : 'Could not confirm the decision. Try again.');
  }
}

export class AdminWorkspaceReadError extends Error {
  constructor(readonly code?: string) {
    super(code === '42501' ? 'Administrator access is required.' : 'The server could not complete this request.');
  }
}

export async function getAdminWorkspaceSummary() {
  const { data, error } = await supabase.rpc('get_admin_workspace_summary');
  if (error || data.length !== 1) throw new AdminWorkspaceReadError(error?.code);
  return data[0];
}

export async function listAdminWorkspaceUsers(search: string, role: CatalogRole | '', after: string | undefined, limit: number) {
  const { data, error } = await supabase.rpc('list_admin_workspace_users', {
    p_search: search, p_role: role || undefined, p_after_user_id: after, p_limit: limit,
  });
  if (error) throw new AdminWorkspaceReadError(error.code);
  return data.map(row => {
    const { user_id, catalog_role } = row;
    if (!user_id || (catalog_role !== 'admin' && catalog_role !== 'catalog_moderator' && catalog_role !== 'user')) {
      throw new AdminWorkspaceReadError();
    }
    const role: CatalogRole = catalog_role;
    return { ...row, user_id, catalog_role: role };
  });
}

export async function listAdminModeratorAccessHistory(target: string, before: number | undefined, limit: number) {
  const { data, error } = await supabase.rpc('list_admin_moderator_access_history', {
    p_target: target, p_before_revision: before, p_limit: limit,
  });
  if (error) throw new AdminWorkspaceReadError(error.code);
  return data;
}

export async function changeAdminModeratorAccess(
  target: string, enabled: boolean, expectedRevision: number, reason: string,
): Promise<'saved' | 'stale' | 'forbidden' | 'missing' | 'failed' | { pendingRequestId: string }> {
  const { data, error } = await supabase.rpc('set_catalog_moderator_access', {
    p_target: target, p_enabled: enabled, p_expected_revision: expectedRevision, p_reason: reason,
  });
  if (error?.code === 'PT409' && error.details) return { pendingRequestId: error.details };
  if (error?.code === '40001') return 'stale';
  if (error?.code === '42501') return 'forbidden';
  if (error?.code === 'P0002') return 'missing';
  return !error && Number.isSafeInteger(data) && data > 0 ? 'saved' : 'failed';
}


export async function countPendingModeratorRequests() {
  const { data, error } = await supabase.rpc('count_pending_moderator_requests');
  if (error || data === null || !Number.isSafeInteger(data) || data < 0) throw new AdminWorkspaceReadError(error?.code);
  return data;
}

export async function listAdminModeratorRequests(
  filter: ModeratorRequestFilter, limit: number, cursor?: ModeratorReviewCursor, requestId?: string,
) {
  const { data, error } = await supabase.rpc('list_admin_moderator_requests', {
    p_status: filter, p_limit: limit,
    ...(cursor ? { p_cursor_at: cursor.at, p_cursor_id: cursor.id } : {}),
    ...(requestId ? { p_request_id: requestId } : {}),
  });
  if (error || !data) throw new AdminWorkspaceReadError(error?.code);
  return data.map(row => {
    const { request_id, applicant_id, catalog_role, moderator_revision, cursor_at } = row;
    if (!request_id || !applicant_id || !cursor_at
      || (catalog_role !== 'admin' && catalog_role !== 'catalog_moderator' && catalog_role !== 'user')
      || moderator_revision === null || !Number.isSafeInteger(moderator_revision) || moderator_revision < 0) {
      throw new AdminWorkspaceReadError();
    }
    const role: CatalogRole = catalog_role;
    return { ...row, request_id, applicant_id, cursor_at, catalog_role: role, moderator_revision,
      status: readModeratorRequestStatus(row.status) };
  });
}

export async function reviewAdminModeratorRequest(
  accountId: string, id: string, decision: 'approved' | 'rejected', revision: number, reason: string, note: string,
) {
  const authorization = await moderatorRequestAuthorization(accountId);
  const { data, error } = await supabase.rpc('review_moderator_request', {
    p_request_id: id, p_decision: decision, p_expected_revision: revision, p_reason: reason,
    ...(note ? { p_internal_note: note } : {}),
  }).setHeader('Authorization', authorization);
  const result = data?.[0];
  if (error || data?.length !== 1 || result?.request_id !== id || result.decision_applied === null) {
    throw new ModeratorReviewError(error?.code ?? '');
  }
  return { status: readModeratorRequestStatus(result.request_status), applied: result.decision_applied };
}
