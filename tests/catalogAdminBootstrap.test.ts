import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const statement = read('../scripts/operator/bootstrap-catalog-admin.sql')
  .replace("'VERIFIED_AUTH_USER_UUID'", '$1');
const target = '61000000-0000-0000-0000-000000000001';
const other = '61000000-0000-0000-0000-000000000002';

test('operator bootstrap preserves provider data, scopes updates and rejects reserved roles', async () => {
  const db = new PGlite();
  try {
    await db.exec(read('../scripts/schema-platform-fixture.sql'));
    const metadata = { provider: 'google', providers: ['google'], role: 'user' };
    await db.query('INSERT INTO auth.users VALUES ($1, $3), ($2, $3)', [target, other, metadata]);
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual((await db.query(statement, [target])).rows, [{ id: target, role: 'admin' }]);
    }
    assert.deepEqual((await db.query('SELECT raw_app_meta_data FROM auth.users ORDER BY id')).rows, [
      { raw_app_meta_data: { ...metadata, role: 'admin' } }, { raw_app_meta_data: metadata },
    ]);
    await db.query('UPDATE auth.users SET raw_app_meta_data = $1 WHERE id = $2', [{role: 'reserved'}, target]);
    assert.deepEqual((await db.query(statement, [target])).rows, []);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query(statement, [other]), /permission denied/);
  } finally {
    await db.close();
  }
});
