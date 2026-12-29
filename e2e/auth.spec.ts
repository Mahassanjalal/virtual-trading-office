import { expect, test } from '@playwright/test';
import { ADMIN_EMAIL, ADMIN_PASSWORD, login } from './support';

test.describe('authentication and session failure states', () => {
  test('an anonymous visitor is redirected to the login page', async ({ page }) => {
    await page.goto('/risk');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
    await expect(page.getByText(/live execution is disabled/i)).toBeVisible();
  });

  test('an operator can sign in and reach the paper floor', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('heading', { name: /ai trading floor/i })).toBeVisible();
    await expect(page.getByText(/paper mode · no real orders/i)).toBeVisible();
    await page.goto('/risk');
    await expect(page.getByRole('heading', { name: /risk & safety/i })).toBeVisible();
    await expect(page.getByText('Risk breakers', { exact: true })).toBeVisible();
    await page.goto('/agents');
    await expect(page.getByText('Decision trace')).toBeVisible();
  });

  test('an invalid stored token sends the user back to login with a clear message', async ({ page }) => {
    await login(page);
    await page.evaluate(() => sessionStorage.setItem('vto_access_token', 'invalid-token-for-e2e'));
    await page.goto('/agents');
    await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });
    await expect(page.getByRole('alert')).toContainText(/session expired|revoked/i);
  });

  test('a wrong password stays on login and shows the API error', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(ADMIN_EMAIL);
    await page.locator('input[type="password"]').fill(`${ADMIN_PASSWORD}-wrong`);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/login$/);
  });
});
