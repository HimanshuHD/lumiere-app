import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasBackendChanges } from '../scripts/pages/backend-changes.mjs';

test('Pages deploys hosted Supabase for migration, function, or config changes', () => {
  for (const path of [
    'supabase/config.toml',
    'supabase/migrations/20261202_add_membership.sql',
    'supabase/functions/reader/index.ts',
    'supabase/functions/_shared/config.json',
  ]) {
    assert.equal(hasBackendChanges(['src/App.tsx', path]), true, path);
  }
});

test('Pages skips hosted Supabase for frontend changes, tests, and documentation', () => {
  assert.equal(hasBackendChanges([]), false);
  assert.equal(hasBackendChanges([
    'src/App.tsx',
    'supabase/migrations/README.md',
    'supabase/functions/reader/README.MD',
    'supabase/functions/reader/guide.mdx',
    'supabase/tests/catalog.sql',
  ]), false);
});
