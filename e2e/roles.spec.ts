import { expect, test } from '@playwright/test';
import { apiLogin, createRoleUser, login } from './support';

test.describe('role matrix on paper controls', () => {
  test('viewer and researcher cannot start the strategy runner or create agents', async ({ page, request }) => {
    const token = await apiLogin(request);
    for (const role of ['VIEWER', 'RESEARCHER'] as const) {
      const user = await createRoleUser(request, token, role);
      await login(page, user.email, user.password);
      await page.goto('/risk');
      await expect(page.getByRole('heading', { name: /risk & safety/i })).toBeVisible();
      const runner = page.getByRole('button', { name: /start bots|stop bots/i });
      await expect(runner).toBeDisabled();
      const audit = page.getByText('Audit journal');
      if (role === 'VIEWER') await expect(audit).toHaveCount(0);
      await page.goto('/agents');
      await expect(page.getByText('Create paper agent')).toHaveCount(0);
      await page.evaluate(() => sessionStorage.clear());
    }
  });

  test('operator can use the runner controls and creates agents, but has no audit search', async ({ page, request }) => {
    const token = await apiLogin(request);
    const user = await createRoleUser(request, token, 'OPERATOR');
    await login(page, user.email, user.password);
    await page.goto('/risk');
    const runner = page.getByRole('button', { name: /start bots|stop bots/i });
    await expect(runner).toBeEnabled();
    await expect(page.getByText('Audit journal')).toHaveCount(0);
    await page.goto('/agents');
    await expect(page.getByText('Create paper agent')).toBeVisible();
    await expect(page.locator('option', { hasText: 'Regime trend' }).first()).toBeAttached();
  });
});
