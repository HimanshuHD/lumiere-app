import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyCatalogApiPermissions({ admin, client, users, documents, suffix, password, check, browser, origin }) {
  const emails = ['catalog-admin', 'catalog-moderator', 'catalog-reader'].map(name => `${name}-${suffix}@example.test`);
  const [administrator, moderator, reader] = await Promise.all(emails.map(async (email, index) => {
    const { user } = check(await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: index === 0 ? { role: 'admin' } : {},
    }));
    users.push(user.id);
    const api = client();
    check(await api.auth.signInWithPassword({ email, password }));
    return { api, id: user.id };
  }));

  const id = randomUUID();
  check(await admin.from('documents').insert({
    id, title: 'Catalog permissions fixture', author: 'Synthetic author', category: 'Fiction',
    origin: 'catalog_import', visibility: 'shared', source_identity: `fixture:${id}:epub`,
    file_storage_path: `catalog/fixture/${id}.epub`,
  }));
  documents.push(id);

  const impact = account => account.api.rpc('get_catalog_document_deletion_impact', { p_document_id: id });
  const decision = (enabled, revision) => ({
    p_target: moderator.id, p_enabled: enabled, p_expected_revision: revision, p_reason: 'Disposable acceptance fixture',
  });
  const setAccess = (...args) => administrator.api.rpc('set_catalog_moderator_access', decision(...args));
  const maintenance = (account, action) => account.api.functions.invoke('admin-catalog-maintenance', {
    body: { action, documentId: id },
  });

  assert.deepEqual(check(await impact(administrator)), [{
    title: 'Catalog permissions fixture', bookmark_users: 0, reading_users: 0, reading_list_users: 0,
  }]);
  assert.equal(typeof check(await maintenance(administrator, 'pending_cleanup')).pending, 'number');
  assert.equal((await impact(moderator)).error?.code, '42501');
  assert.equal((await impact(reader)).error?.code, '42501');
  assert.equal(check(await setAccess(true, 0)), 1);
  assert.equal(check(await moderator.api.rpc('current_catalog_role')), 'catalog_moderator');
  assert.deepEqual(check(await impact(moderator)), check(await impact(administrator)));

  for (const account of [moderator, reader]) {
    for (const action of ['delete', 'retry_cleanup', 'pending_cleanup']) {
      assert.equal((await maintenance(account, action)).error?.context?.status, 403, action);
    }
    const result = await account.api.rpc('set_catalog_moderator_access', { ...decision(true, 0), p_target: reader.id });
    assert.equal(result.error?.code, '42501', 'Only the administrator can change grants');
  }

  assert.equal(check(await setAccess(false, 1)), 2);
  assert.equal(check(await moderator.api.rpc('current_catalog_role')), 'user');
  assert.equal((await impact(moderator)).error?.code, '42501');
  assert.equal(check(await admin.from('documents').select('id').eq('id', id).single()).id, id);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await page.goto(origin + '/admin/catalog');
    await page.locator('#root[inert]').waitFor({ state: 'detached' });
    await page.locator('#auth-email').fill(emails[0]);
    await page.locator('#auth-password').fill(password);
    await page.locator('button[type="submit"]').click();
    await page.getByRole('heading', { name: 'Catalog maintenance' }).waitFor();
    await page.getByLabel('Canonical edition').selectOption(`fixture:${id}:epub`);

    for (const [action, expected] of [['Unlist', 'unlisted'], ['Block', 'blocked'], ['Restore', 'active']]) {
      await page.getByRole('button', { name: action, exact: true }).click();
      await page.getByLabel('Reason', { exact: true }).fill('Synthetic moderation acceptance');
      const [saveResponse] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/rpc/set_catalog_edition_state')),
        page.getByRole('button', { name: 'Confirm change' }).click(),
      ]);
      assert.equal(saveResponse.status(), 200, `Moderation save failed: ${await saveResponse.text()}`);
      assert.equal(await saveResponse.json(), expected);
      await page.getByText(`${expected} · Synthetic moderation acceptance`, { exact: true }).waitFor();
      const edition = await reader.api.from('documents').select('id').eq('id', id);
      assert.equal(check(edition).length, expected === 'blocked' ? 0 : 1);
    }
  } finally {
    await context.close();
  }
  console.log('PASS: administrator browser unlist, block and restore with real reader API checks.');
  console.log('PASS: catalog API role boundaries, aggregate-only inspection, and revocation in an existing session.');
}
