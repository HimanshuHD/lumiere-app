import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCatalogRole } from '../src/lib/catalogAdminAccess.ts';

test('recognizes only the two explicit privileged role values', () => {
  assert.equal(parseCatalogRole('admin'), 'admin');
  assert.equal(parseCatalogRole('catalog_moderator'), 'catalog_moderator');
  for (const value of ['user', 'owner', ['admin'], { role: 'admin' }, null]) {
    assert.equal(parseCatalogRole(value), 'user');
  }
});
