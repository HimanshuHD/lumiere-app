import assert from 'node:assert/strict';
import test from 'node:test';
import { isCatalogAdmin } from '../src/lib/catalogAdminAccess.ts';

test('only the trusted app_metadata admin role grants catalog maintenance access', () => {
  assert.equal(isCatalogAdmin({ app_metadata: { role: 'admin' } }), true);
  assert.equal(isCatalogAdmin({ app_metadata: { role: 'user' } }), false);
  assert.equal(isCatalogAdmin({ app_metadata: {} }), false);
  assert.equal(isCatalogAdmin(null), false);
});

test('delegated moderation does not expose administrator maintenance controls', () => {
  assert.equal(isCatalogAdmin({ app_metadata: { role: 'catalog_moderator' } }), false);
});

test('malformed authority and user-editable metadata grant no administrator access', () => {
  const account = { app_metadata: {}, user_metadata: { role: 'admin' } };
  assert.equal(isCatalogAdmin(account), false);
  assert.equal(isCatalogAdmin({ app_metadata: { role: ['admin'] } }), false);
});
