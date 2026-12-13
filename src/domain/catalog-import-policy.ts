export const importLimitFields = {
  account_daily_imports: 'Successful imports per account (24 hours)',
  account_concurrency: 'Simultaneous downloads per account',
  global_concurrency: 'Simultaneous downloads across project',
  account_attempts: 'Attempts per account (5 minutes)',
  global_attempts: 'Attempts across project (5 minutes)',
  account_daily_bytes: 'Download budget per account (24 hours, KB)',
  global_daily_bytes: 'Download budget across project (24 hours, KB)',
  additional_storage_bytes: 'Additional retained storage (KB)',
} as const;

export type ImportLimit = keyof typeof importLimitFields;
export type ImportLimits = Record<ImportLimit, number>;
export const importLimitKeys = Object.keys(importLimitFields) as ImportLimit[];
export type ImportPolicySettings = ImportLimits & { paused: boolean };
export type ImportPolicyAction = 'save' | 'override' | 'end_override' | 'pause' | 'resume';

export type ImportPolicyState = {
  revision: number;
  base: ImportPolicySettings;
  effective: ImportPolicySettings;
  override: { limits: Partial<ImportLimits>; expires_at: string } | null;
};

export type ImportPolicySnapshot = ImportPolicyState & {
  as_of: string;
  audit: {
    revision: number;
    actor: string;
    changed_at: string;
    action: ImportPolicyAction;
    reason: string;
    before_policy: ImportPolicyState;
    after_policy: ImportPolicyState;
  }[];
};
