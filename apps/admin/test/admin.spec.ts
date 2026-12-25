// EP-023 PR B: the admin portal against the local Supabase stack. Each permission is the
// server's: these tests check what the screens show and that the server's answers reach them.
import {
  axe,
  createUser,
  expect,
  factorsOf,
  grant,
  noSidewaysScroll,
  signIn,
  signInWithEmail,
  stackSql,
  test,
  tr,
} from './fixtures.ts';

const run = Math.random().toString(36).slice(2, 8);
const mail = (name: string, project: string) => `admin-${name}-${project}-${run}@example.test`;

test('an account without an admin role is turned away before any second factor', async ({
  page,
}, info) => {
  const email = mail('none', info.project.name);
  const id = await createUser(email);
  await page.goto('/');
  await signInWithEmail(page, email);
  await expect(page.getByTestId('admin-no-access')).toHaveText(tr('en', 'admin.noAccess'));
  await expect(page.getByLabel(tr('en', 'admin.signIn.email'))).toBeVisible();
  // No factor was set up for it, and no section is shown.
  expect(await factorsOf(id)).toEqual([]);
  await expect(page.getByRole('navigation', { name: tr('en', 'admin.nav') })).toHaveCount(0);
  await axe(page);
});

test('support: set up the authenticator, look up an account, suspend and restore it, audited', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const email = mail('support', info.project.name);
  const targetEmail = mail('target', info.project.name);
  await createUser(email);
  const target = await createUser(targetEmail);
  grant(email, 'support', 'auditor');

  await page.goto('/');
  await expect(page.getByRole('heading', { name: tr('en', 'admin.signIn.title') })).toBeVisible();
  await axe(page);
  const secret = await signIn(page, email);
  // Only the sections of its roles.
  const nav = page.getByRole('navigation', { name: tr('en', 'admin.nav') });
  await expect(nav.getByRole('link')).toHaveText([
    tr('en', 'admin.nav.accounts'),
    tr('en', 'admin.nav.audit'),
  ]);
  await axe(page);

  await nav.getByRole('link', { name: tr('en', 'admin.nav.accounts') }).click();
  await page.getByLabel(tr('en', 'admin.accounts.query')).fill('nobody-' + targetEmail);
  await page.getByRole('button', { name: tr('en', 'admin.accounts.find') }).click();
  await expect(page.getByTestId('account-not-found')).toBeVisible();
  await page.getByLabel(tr('en', 'admin.accounts.query')).fill(targetEmail.toUpperCase());
  await page.getByRole('button', { name: tr('en', 'admin.accounts.find') }).click();
  const card = page.getByTestId('account-card');
  await expect(card.getByTestId('admin.accounts.id')).toHaveText(target);
  await expect(card.getByTestId('admin.accounts.status')).toHaveText(
    tr('en', 'admin.accounts.status.active'),
  );
  await expect(card.getByTestId('admin.accounts.profile')).toHaveText(tr('en', 'admin.no'));
  await axe(page);

  // Suspend needs a reason, then a confirmation.
  const suspend = page.getByRole('button', { name: tr('en', 'admin.accounts.suspend') });
  await expect(suspend).toBeDisabled();
  await page.getByLabel(tr('en', 'admin.accounts.reason')).selectOption('security');
  await suspend.click();
  await expect(
    page.getByText(tr('en', 'admin.accounts.confirmSuspend', { email: targetEmail })),
  ).toBeVisible();
  await axe(page);
  await page.getByTestId('status-confirm').click();
  await expect(page.getByTestId('status-outcome')).toHaveText(tr('en', 'admin.accounts.suspended'));
  await expect(card.getByTestId('admin.accounts.status')).toHaveText(
    tr('en', 'admin.accounts.status.suspended'),
  );
  expect(
    stackSql(
      `SELECT banned_until > now() + interval '1 year' FROM auth.users WHERE id = '${target}'`,
    ),
  ).toBe('t');

  await page.getByLabel(tr('en', 'admin.accounts.reason')).selectOption('userRequest');
  await page.getByRole('button', { name: tr('en', 'admin.accounts.restore') }).click();
  await page.getByTestId('status-confirm').click();
  await expect(page.getByTestId('status-outcome')).toHaveText(tr('en', 'admin.accounts.restored'));
  await expect(card.getByTestId('admin.accounts.status')).toHaveText(
    tr('en', 'admin.accounts.status.active'),
  );
  expect(
    stackSql(`SELECT coalesce(banned_until < now(), true) FROM auth.users WHERE id = '${target}'`),
  ).toBe('t');

  // The audit log, newest first: restore, suspend, the lookups and the sign-in.
  await nav.getByRole('link', { name: tr('en', 'admin.nav.audit') }).click();
  const rows = page.getByTestId('audit-row');
  await expect(rows.first()).toBeVisible();
  const forTarget = rows.filter({ hasText: target });
  await expect(forTarget.filter({ hasText: 'account.restore' })).toContainText(
    '"reason":"userRequest"',
  );
  await expect(forTarget.filter({ hasText: 'account.suspend' })).toContainText(
    '"reason":"security"',
  );
  await expect(rows.filter({ hasText: 'admin.signIn' }).first()).toBeVisible();
  await axe(page);

  // A later sign-in asks for the authenticator code only.
  await page.getByTestId('admin-sign-out').click();
  await expect(page.getByLabel(tr('en', 'admin.signIn.email'))).toBeVisible();
  await signIn(page, email, secret);
});

test('a section outside the roles is not offered, and its address is refused by the server', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const email = mail('limited', info.project.name);
  const id = await createUser(email);
  grant(email, 'support');
  await page.goto('/');
  await signIn(page, email);
  const nav = page.getByRole('navigation', { name: tr('en', 'admin.nav') });
  await expect(nav.getByRole('link')).toHaveText([tr('en', 'admin.nav.accounts')]);
  for (const [path, attempted] of [
    ['/config/', 'config.read'],
    ['/audit/', 'audit.read'],
    ['/sync/', 'sync.health'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByTestId('admin-not-allowed')).toHaveText(tr('en', 'admin.notAllowed'));
    // The server refused and recorded it (D8).
    expect(
      stackSql(
        `SELECT count(*) FROM admin_private.audit_events WHERE actor_id = '${id}' AND action = 'denied' AND details->>'attempted' = '${attempted}'`,
      ),
    ).toBe('1');
  }
  await axe(page);
});

for (const language of ['en', 'ar'] as const) {
  test(`sync health and configuration (${language}): 320 and 1280 px, no sideways scroll`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const t = (key: Parameters<typeof tr>[1], params?: Record<string, string>) =>
      tr(language, key, params);
    const email = mail(`ops-${language}`, info.project.name);
    await createUser(email);
    grant(email, 'operations', 'platform');
    await page.goto('/');
    if (language === 'ar') {
      await page.getByRole('button', { name: tr('en', 'admin.language') }).click();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    }
    await signIn(page, email, undefined, language);
    const nav = page.getByRole('navigation', { name: t('admin.nav') });

    await nav.getByRole('link', { name: t('admin.nav.sync') }).click();
    await expect(page.getByTestId('sync-counts')).toBeVisible();
    const suspended = Number(
      stackSql(`SELECT count(*) FROM admin_private.account_status WHERE status = 'suspended'`),
    );
    await expect(page.getByTestId('sync-suspended')).toHaveText(String(suspended));
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await noSidewaysScroll(page);
      await axe(page);
    }

    await nav.getByRole('link', { name: t('admin.nav.config') }).click();
    await expect(page.getByTestId('config-current')).toHaveText('1');
    await page.getByLabel(t('admin.config.newValue')).fill('0');
    await page.getByRole('button', { name: t('admin.config.save') }).click();
    await expect(page.getByTestId('config-note')).toHaveText(t('admin.config.invalid'));
    await page.getByLabel(t('admin.config.newValue')).fill('2');
    await page.getByRole('button', { name: t('admin.config.save') }).click();
    await expect(page.getByText(t('admin.config.confirm', { value: '2' }))).toBeVisible();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await noSidewaysScroll(page);
      await axe(page);
    }
    try {
      await page.getByTestId('config-confirm-button').click();
      await expect(page.getByTestId('config-note')).toHaveText(t('admin.config.saved'));
      await expect(page.getByTestId('config-current')).toHaveText('2');
      expect(stackSql('SELECT min_data_format FROM public.sync_config')).toBe('2');
    } finally {
      // Back to 1, so no other test or device is paused.
      await page.getByLabel(t('admin.config.newValue')).fill('1');
      await page.getByRole('button', { name: t('admin.config.save') }).click();
      await page.getByTestId('config-confirm-button').click();
      await expect(page.getByTestId('config-current')).toHaveText('1');
    }
    expect(stackSql('SELECT min_data_format FROM public.sync_config')).toBe('1');
  });
}
