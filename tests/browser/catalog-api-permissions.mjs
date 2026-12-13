import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getCatalogSourceIdentity } from '../../supabase/functions/opds-fetch/catalog_identity.ts';
import { visibleCatalogEditions } from '../../supabase/functions/opds-fetch/catalog_moderation.ts';

export async function verifyCatalogApiPermissions({ admin, client, users, documents, paths, suffix, password, check, browser, origin }) {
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
  const feedEdition = { id, downloadUrl: `https://example.test/${id}.epub`, downloadType: 'application/epub+zip' };
  const otherFormat = { ...feedEdition, downloadUrl: `https://example.test/${id}.pdf`, downloadType: 'application/pdf' };
  const identity = getCatalogSourceIdentity(id, new URL(feedEdition.downloadUrl), 'epub');
  const filePath = `catalog/fixture/${id}.epub`;
  check(await admin.from('profiles').upsert({ id: reader.id, full_name: 'Original catalog importer' }));
  const publication = {
    id, title: 'Catalog permissions fixture', author: 'Synthetic author', category: 'Fiction',
    reading_time: 10, summary: '', chapters: [], is_featured: false, source_identity: identity,
    file_storage_path: filePath,
  };
  check(await admin.rpc('publish_catalog_import', { p_document: publication, p_importer_id: reader.id }));
  const attribution = account => account.api.rpc('get_catalog_import_attribution', { p_document_ids: [id] });
  const importer = check(await attribution(administrator));
  assert.equal(importer[0].importer_name, 'Original catalog importer');
  assert.ok(importer[0].imported_at);
  assert.equal((await attribution(reader)).error?.code, '42501');
  assert.equal((await attribution(moderator)).error?.code, '42501');
  documents.push(id);
  const olderId = randomUUID();
  const olderCreatedAt = '2026-10-01T12:30:00.000Z';
  check(await admin.from('documents').insert({
    id: olderId, title: 'Older catalog edition fixture', author: 'Synthetic author', category: 'Fiction',
    origin: 'catalog_import', visibility: 'shared', source_identity: `test:${olderId}:epub`,
    created_at: olderCreatedAt,
  }));
  documents.push(olderId);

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

  const readPolicy = () => administrator.api.rpc('get_admin_catalog_import_policy');
  const changePolicy = (revision, action, limits = {}, minutes) => ({
    p_revision: revision, p_action: action, p_reason: 'Disposable import controls acceptance',
    p_limits: limits, p_minutes: minutes,
  });
  for (const account of [moderator, reader]) {
    assert.equal((await account.api.rpc('get_admin_catalog_import_policy')).error?.code, '42501');
    assert.equal((await account.api.rpc('change_admin_catalog_import_policy', changePolicy(0, 'pause'))).error?.code, '42501');
  }
  const basePolicy = check(await readPolicy());
  const decisions = await Promise.all(['pause', 'resume'].map(action =>
    administrator.api.rpc('change_admin_catalog_import_policy', changePolicy(basePolicy.revision, action))));
  assert.equal(decisions.filter(result => result.error === null).length, 1);
  assert.equal(decisions.find(result => result.error)?.error.code, 'PT409');
  let livePolicy = check(await readPolicy());
  if (!livePolicy.base.paused) {
    check(await administrator.api.rpc('change_admin_catalog_import_policy', changePolicy(livePolicy.revision, 'pause')));
    livePolicy = check(await readPolicy());
  }
  assert.equal(check(await admin.rpc('reserve_catalog_import', { p_user_id: reader.id, p_identity: identity })).status, 'reuse');
  assert.equal(check(await admin.rpc('reserve_catalog_import', { p_user_id: reader.id, p_identity: 'test:policy-pause' })).status, 'paused');
  check(await administrator.api.rpc('change_admin_catalog_import_policy', changePolicy(livePolicy.revision, 'resume')));
  livePolicy = check(await readPolicy());
  check(await administrator.api.rpc('change_admin_catalog_import_policy', changePolicy(livePolicy.revision, 'override',
    { account_daily_imports: 1, account_attempts: 1 }, 5)));
  const [allowance] = check(await reader.api.rpc('get_my_catalog_import_allowance'));
  assert.equal(allowance.daily_limit, 1);
  assert.equal(check(await admin.rpc('record_catalog_import_attempt', { p_user_id: reader.id })), 0);
  const rateLimited = await reader.api.functions.invoke('opds-fetch', { body: {
    action: 'import', catalogUrl: 'https://standardebooks.org/feeds/atom/new-releases',
    bookId: 'https://standardebooks.org/ebooks/david-hume/an-enquiry-concerning-the-principles-of-morals',
    downloadUrl: 'https://standardebooks.org/ebooks/david-hume/an-enquiry-concerning-the-principles-of-morals/downloads/david-hume_an-enquiry-concerning-the-principles-of-morals.epub',
    format: 'epub',
  } });
  assert.equal(rateLimited.error?.context?.status, 429);
  assert.equal((await rateLimited.error.context.json()).code, 'attempts');
  livePolicy = check(await readPolicy());
  check(await administrator.api.rpc('change_admin_catalog_import_policy', changePolicy(livePolicy.revision, 'end_override')));
  assert.equal(check(await reader.api.rpc('get_my_catalog_import_allowance'))[0].daily_limit, basePolicy.base.account_daily_imports);
  console.log('PASS: import policy role boundaries, competing writes, pause/reuse and direct Edge Function attempt enforcement.');

  const workspaceReads = [
    ['get_admin_workspace_summary', {}],
    ['list_admin_workspace_users', { p_search: suffix, p_limit: 10 }],
    ['list_admin_moderator_access_history', { p_target: moderator.id, p_limit: 1 }],
  ];
  for (const [name, args] of workspaceReads) {
    assert.equal((await client().rpc(name, args)).error?.code, '42501', name);
    for (const account of [moderator, reader]) {
      assert.equal((await account.api.rpc(name, args)).error?.code, '42501', name);
    }
  }
  const [summary] = check(await administrator.api.rpc(...workspaceReads[0]));
  assert.ok(summary.registered_users >= 3 && summary.catalog_moderators >= 1);
  const listedUsers = check(await administrator.api.rpc(...workspaceReads[1]));
  assert.equal(listedUsers.find(account => account.user_id === moderator.id)?.catalog_role, 'catalog_moderator');
  assert.equal(listedUsers.find(account => account.user_id === administrator.id)?.can_manage_moderator_access, false);
  const [latestGrant] = check(await administrator.api.rpc(...workspaceReads[2]));
  assert.equal(latestGrant.revision, 1);
  assert.equal(latestGrant.actor_id, administrator.id);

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
  check(await admin.storage.from('documents').upload(filePath, new Blob(['Synthetic storage fixture'], { type: 'application/epub+zip' })));
  paths.push(filePath);
  for (const account of [reader, moderator]) {
    check(await account.api.from('document_library_memberships').insert({ user_id: account.id, document_id: id }));
  }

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
    await page.getByRole('link', { name: 'Import Controls', exact: true }).click();
    await page.locator('#root[inert]').waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: 'Import Controls', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Current policy', exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Change policy', exact: true }).click();
    const policyDialog = page.getByRole('dialog', { name: 'Change policy' });
    await policyDialog.getByLabel('Action', { exact: true }).selectOption('override');
    await page.getByLabel('Successful imports per account (24 hours)', { exact: true }).fill('1');
    await page.getByLabel('Reason', { exact: true }).fill('Mobile preview override');
    await page.getByRole('button', { name: 'Save policy change', exact: true }).click();
    await page.getByText('Mobile preview override', { exact: true }).waitFor();
    await policyDialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Change policy', exact: true }).click();
    await policyDialog.getByLabel('Action', { exact: true }).selectOption('end_override');
    await page.getByLabel('Reason', { exact: true }).fill('Mobile preview override ended');
    await page.getByRole('button', { name: 'Save policy change', exact: true }).click();
    await policyDialog.waitFor({ state: 'hidden' });
    await page.getByText('Mobile preview override ended', { exact: true }).waitFor();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('link', { name: 'Back to catalog maintenance', exact: true }).click();
    await page.locator('#root[inert]').waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: 'Catalog maintenance' }).waitFor();
    const editionRow = page.getByRole('row').filter({ hasText: 'Catalog permissions fixture' });
    await editionRow.getByRole('button', { name: 'Global delete', exact: true }).waitFor();
    const detailsColumn = page.getByRole('columnheader', { name: 'Import Details' });
    await detailsColumn.waitFor();
    const name = editionRow.getByText('Original catalog importer', { exact: true }).filter({ visible: true });
    await name.waitFor();
    const importedAt = editionRow.locator('time').filter({ visible: true });
    assert.equal(await importedAt.getAttribute('datetime'), new Date(importer[0].imported_at).toISOString());
    const fontSize = locator => locator.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
    assert.equal((await fontSize(name)) - (await fontSize(importedAt)), 2);
    const olderRow = page.getByRole('row').filter({ hasText: 'Older catalog edition fixture' });
    await olderRow.getByText('Unknown importer', { exact: true }).filter({ visible: true }).waitFor();
    const createdAt = olderRow.locator('time').filter({ visible: true });
    assert.equal(await createdAt.getAttribute('datetime'), olderCreatedAt);
    assert.match(await createdAt.getAttribute('title'), /^Catalog record created on /);
    assert.equal(await page.getByText('Global deletion permanently', { exact: false }).count(), 0);
    await page.setViewportSize({ width: 430, height: 800 });
    const more = editionRow.getByRole('button', { name: 'Actions for Catalog permissions fixture' });
    await more.focus();
    await page.keyboard.press('Enter');
    await editionRow.getByRole('button', { name: 'Global delete', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await more.getAttribute('aria-expanded'), 'false');
    await page.setViewportSize({ width: 1280, height: 900 });

    async function changeAvailability(row, action, expected) {
      await row.getByRole('button', { name: action, exact: true }).click();
      await page.getByLabel('Reason', { exact: true }).fill('Synthetic moderation acceptance');
      const [saveResponse] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/rpc/set_catalog_edition_state')),
        page.getByRole('button', { name: 'Confirm change' }).click(),
      ]);
      assert.equal(saveResponse.status(), 200, `Moderation save failed: ${await saveResponse.text()}`);
      assert.equal(await saveResponse.json(), expected);
    }

    for (const [action, expected] of [['Unlist', 'unlisted'], ['Block', 'blocked'], ['Restore', 'active']]) {
      await changeAvailability(editionRow, action, expected);
      await editionRow.getByText(expected, { exact: true }).waitFor();
      await editionRow.getByText('Synthetic moderation acceptance', { exact: true }).waitFor();
      const visible = await visibleCatalogEditions([feedEdition, otherFormat], async identities =>
        check(await admin.rpc('restricted_catalog_feed_editions', { p_identities: identities }))
      );
      assert.deepEqual(visible, expected === 'active' ? [feedEdition, otherFormat] : [otherFormat]);
      for (const account of [reader, moderator]) {
        const edition = check(await account.api.from('documents').select('id').eq('id', id));
        const summaries = check(await account.api.rpc('get_locked_document_summaries'));
        const unavailable = summaries.find(summary => summary.id === id);
        const fileGrant = await account.api.storage.from('documents').createSignedUrl(filePath, 60);

        if (expected === 'blocked') {
          assert.equal(edition.length, 0);
          assert.equal(unavailable?.title, 'Unavailable catalog edition');
          assert.equal(unavailable.file_storage_path, undefined);
          assert.ok(fileGrant.error, 'A blocked edition must not get a new storage grant');
        } else {
          assert.equal(edition.length, 1);
          assert.equal(unavailable, undefined);
          check(fileGrant);
        }
      }
    }

    await changeAvailability(editionRow, 'Block', 'blocked');
    await editionRow.getByText('blocked', { exact: true }).waitFor();
    await editionRow.getByRole('button', { name: 'Global delete', exact: true }).click();
    const deletion = page.getByRole('dialog', { name: 'Delete canonical document' });
    await deletion.getByText('Global deletion permanently', { exact: false }).waitFor();
    await deletion.getByText('2 personal library membership(s)', { exact: true }).waitFor();
    await deletion.getByRole('button', { name: 'Permanently delete', exact: true }).click();
    await editionRow.waitFor({ state: 'hidden' });
    const retained = page.getByRole('row').filter({ hasText: 'Retained edition restriction' }).filter({ hasText: identity });
    await retained.getByText('blocked', { exact: true }).waitFor();
    await changeAvailability(retained, 'Restore', 'active');
    await retained.waitFor({ state: 'hidden' });

    await page.goto(origin + '/admin/users');
    await page.getByRole('heading', { name: 'Users', exact: true }).waitFor();
    await page.getByRole('searchbox', { name: 'Name or email' }).fill(emails[2]);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const grantButton = page.getByRole('button', { name: 'Grant moderator access for Original catalog importer', exact: true });
    const revokeButton = page.getByRole('button', { name: 'Revoke moderator access for Original catalog importer', exact: true });
    const history = page.getByRole('dialog', { name: 'Moderator access history' });
    await grantButton.click();
    const grant = page.getByRole('dialog', { name: 'Grant moderator access', exact: true });
    assert.equal(await grant.getByRole('button', { name: 'Confirm grant' }).isDisabled(), true);
    await grant.getByLabel('Reason (required)').fill('Approved catalog training');
    await grant.getByRole('button', { name: 'Confirm grant' }).click();
    await history.getByText('Approved catalog training', { exact: true }).waitFor();
    await history.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(check(await reader.api.rpc('current_catalog_role')), 'catalog_moderator');
    assert.equal(check(await reader.api.rpc('get_catalog_document_deletion_impact', { p_document_id: olderId }))[0].title,
      'Older catalog edition fixture');


    await revokeButton.click();
    const revoke = page.getByRole('dialog', { name: 'Revoke moderator access', exact: true });
    const concurrentDecision = (enabled, revision) => administrator.api.rpc('set_catalog_moderator_access', {
      ...decision(enabled, revision), p_target: reader.id,
    });
    assert.equal(check(await concurrentDecision(false, 1)), 2);
    assert.equal(check(await concurrentDecision(true, 2)), 3);
    await revoke.getByLabel('Reason (required)').fill('Stale revocation');
    await revoke.getByRole('button', { name: 'Confirm revoke' }).click();
    await revoke.getByRole('alert').getByText(/Moderator access changed/).waitFor();
    assert.equal(check(await reader.api.rpc('current_catalog_role')), 'catalog_moderator');
    await revoke.getByRole('button', { name: 'Refresh user' }).click();

    await revokeButton.click();
    await revoke.getByLabel('Reason (required)').fill('Moderator duties ended');
    await revoke.getByRole('button', { name: 'Confirm revoke' }).click();
    await history.getByText('Moderator duties ended', { exact: true }).waitFor();
    assert.equal(await history.getByText('Stale revocation', { exact: true }).count(), 0);
    await history.getByRole('button', { name: 'Close', exact: true }).click();
    await grantButton.waitFor();
    assert.equal(check(await reader.api.rpc('current_catalog_role')), 'user');
    assert.equal((await reader.api.rpc('get_catalog_document_deletion_impact', { p_document_id: olderId })).error?.code, '42501');
  } finally {
    await context.close();
  }
  console.log('PASS: administrator browser granted and revoked access, resolved a stale edit, and displayed audit history.');
  console.log('PASS: administrator browser unlist, block and restore with real reader API checks.');
  console.log('PASS: workspace summary, user search and access history authorize real Supabase sessions.');
  console.log('PASS: catalog API role boundaries, aggregate-only inspection, and revocation in an existing session.');
}
