import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@vto.local';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'VtoAdminPaper-2026-Admin!';
export const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:3001/api/v1';
export const USER_PASSWORD = 'VtoE2ePaper-2026-User!';

export async function login(page: Page, email = ADMIN_EMAIL, password = ADMIN_PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login$/, { timeout: 15_000 });
}

export async function apiLogin(request: APIRequestContext, email = ADMIN_EMAIL, password = ADMIN_PASSWORD): Promise<string> {
  const response = await request.post(`${API_URL}/auth/login`, { data: { email, password } });
  expect(response.ok(), `login failed: ${response.status()}`).toBeTruthy();
  const body = await response.json() as { accessToken: string };
  return body.accessToken;
}

export async function createRoleUser(
  request: APIRequestContext, token: string, role: 'ADMIN' | 'OPERATOR' | 'RESEARCHER' | 'VIEWER',
): Promise<{ email: string; password: string }> {
  const email = `e2e-${role.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@vto.local`;
  const response = await request.post(`${API_URL}/auth/users`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { email, password: USER_PASSWORD, role },
  });
  expect(response.ok(), `create ${role} failed: ${response.status()} ${await response.text()}`).toBeTruthy();
  return { email, password: USER_PASSWORD };
}
