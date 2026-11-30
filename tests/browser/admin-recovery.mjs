import assert from 'node:assert/strict';

export async function rehearseAdminRecovery({ browser, origin, admin, client, users, suffix, password, check }) {
  const emails = ['original', 'replacement', 'control'].map(role => `recovery-${role}-${suffix}@example.test`);
  const [original, replacement] = await Promise.all(emails.slice(0, 2).map(async email => {
    const { user } = check(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
    users.push(user.id);
    return user;
  }));
  const controlClient = client();
  const { user: control } = check(await controlClient.auth.signUp({
    email: emails[2], password, options: { data: { role: 'admin' } },
  }));
  users.push(control.id);
  assert.equal(check(await controlClient.rpc('current_catalog_role')), 'user');

  const maintenance = 'Catalog maintenance';
  const denied = 'Administrator access required';
  const contexts = [];
  async function signIn(email, expectedRole) {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await page.goto(`${origin}/admin/catalog`);
    await page.locator('#root[inert]').waitFor({ state: 'detached' });
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await expectRole(page, expectedRole, () => page.locator('button[type="submit"]').click());
    return page;
  }

  async function expectRole(page, role, action) {
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/rest/v1/rpc/current_catalog_role'),
      action(),
    ]);
    assert.equal(response.status(), 200);
    assert.equal(await response.json(), role);
    await page.getByRole('heading', { name: role === 'admin' ? maintenance : denied }).waitFor();
  }

  async function setRole(user, role) {
    const { user: updated } = check(await admin.auth.admin.updateUserById(user.id, {
      app_metadata: { role },
    }));
    assert.equal(updated.app_metadata.provider, user.app_metadata.provider);
    assert.deepEqual(updated.app_metadata.providers, user.app_metadata.providers);
  }

  function returnToTab(page) {
    return page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }

  try {
    await setRole(original, 'admin');
    const originalPage = await signIn(emails[0], 'admin');
    const replacementPage = await signIn(emails[1], 'user');
    await signIn(emails[2], 'user');
    await setRole(replacement, 'admin');
    await expectRole(replacementPage, 'admin', () => returnToTab(replacementPage));
    await signIn(emails[1], 'admin');
    await setRole(original, 'user');
    await expectRole(originalPage, 'user', () => returnToTab(originalPage));
    assert.equal(check(await controlClient.rpc('current_catalog_role')), 'user');
    console.log('PASS: administrator recovery, existing-session role refresh, replacement sign-in, and ordinary signup isolation.');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await controlClient.auth.signOut();
  }
}
