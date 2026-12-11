import type { CatalogRole } from '@/domain/auth';
import { supabase } from '@/infrastructure/supabase/client';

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
): Promise<'saved' | 'stale' | 'forbidden' | 'missing' | 'failed'> {
  const { data, error } = await supabase.rpc('set_catalog_moderator_access', {
    p_target: target, p_enabled: enabled, p_expected_revision: expectedRevision, p_reason: reason,
  });
  if (error?.code === '40001') return 'stale';
  if (error?.code === '42501') return 'forbidden';
  if (error?.code === 'P0002') return 'missing';
  return !error && Number.isSafeInteger(data) && data > 0 ? 'saved' : 'failed';
}
