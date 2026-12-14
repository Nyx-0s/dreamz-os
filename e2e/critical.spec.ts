import { test, expect } from '@playwright/test';

test('login page renders passport shell', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText('DREAMZ POWER')).toBeVisible();
  await expect(page.getByRole('button', { name: /open passport/i })).toBeVisible();
});

test('login and open dashboard', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL || 'admin@dreamz.local');
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD || 'Password@123');
  await page.getByRole('button', { name: /open passport/i }).click();
  await page.waitForURL(/dashboard/);
  await expect(page.getByText(/Operations overview|Dashboard/i)).toBeVisible();
});

test('dashboard shows calls section and calls page loads', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL || 'admin@dreamz.local');
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD || 'Password@123');
  await page.getByRole('button', { name: /open passport/i }).click();
  await page.waitForURL(/dashboard/);
  await expect(page.getByText(/Today's employee calls/i)).toBeVisible();
  await page.goto('/calls');
  await expect(page.getByText(/Employee Call Logs/i)).toBeVisible();
});
