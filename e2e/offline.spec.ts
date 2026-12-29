import { expect, test } from '@playwright/test';
import { login } from './support';

test.describe('degraded API states fail visibly instead of silently', () => {
  test('the research panel shows API offline and disables generation when the API is unreachable', async ({ page }) => {
    await login(page);
    await page.route('**/api/v1/**', route => route.abort('failed'));
    await page.goto('/research');
    await expect(page.getByText('API OFFLINE', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /generate proposal/i })).toBeDisabled();
  });

  test('the risk page keeps panic controls visible but disabled while offline', async ({ page }) => {
    await login(page);
    await page.goto('/risk');
    await expect(page.getByRole('heading', { name: /risk & safety/i })).toBeVisible();
    await page.route('**/api/v1/**', route => route.abort('failed'));
    await page.reload();
    await expect(page.getByText('Reconnecting').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /activate kill switch|resume paper/i })).toBeDisabled();
  });
});
