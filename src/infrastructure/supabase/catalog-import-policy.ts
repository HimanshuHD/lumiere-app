import type { ImportLimits, ImportPolicyAction, ImportPolicySnapshot } from '@/domain/catalog-import-policy';
import { supabase } from './client';

export class ImportPolicyError extends Error {
  constructor(readonly code: string, message: string) {
    super(code === 'PT409' || code === '22023' || code === '42501'
      ? message : 'Could not confirm the import policy. Try again.');
  }
}

export async function readAdminImportPolicy(signal: AbortSignal): Promise<ImportPolicySnapshot> {
  const { data, error } = await supabase.rpc('get_admin_catalog_import_policy').abortSignal(signal);
  if (error) throw new ImportPolicyError(error.code, error.message);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !('revision' in data)) {
    throw new Error('Import policy unavailable.');
  }
  return data as unknown as ImportPolicySnapshot;
}

export async function changeAdminImportPolicy(
  revision: number, action: ImportPolicyAction, reason: string, limits: Partial<ImportLimits>, minutes?: number,
) {
  const { error } = await supabase.rpc('change_admin_catalog_import_policy', {
    p_revision: revision, p_action: action, p_reason: reason, p_limits: limits, p_minutes: minutes,
  });
  if (error) throw new ImportPolicyError(error.code, error.message);
}
