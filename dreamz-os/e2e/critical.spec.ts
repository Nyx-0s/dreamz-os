import { test, expect, type Page } from '@playwright/test';

/**
 * On wide screens the passport starts closed and the sign-in form is inert behind the cover,
 * so tests open the cover first. On narrow screens the cover is not rendered and the form is
 * shown directly — the helper handles both.
 */
async function openPassport(page: Page) {
  const cover = page.locator('.lp-cover-btn');
  if ((await cover.count()) > 0 && (await cover.first().isVisible())) {
    await cover.first().click();
    await page.waitForFunction(() => document.querySelector('.lp-book')?.getAttribute('data-open') === 'true');
    // wait for the cover swing to settle before typing
    await page.waitForSelector('.lp-book.is-settled');
  }
}

async function signIn(page: Page) {
  await page.goto('/login');
  await openPassport(page);
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL || 'system.admin@dreams.local');
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD || 'Password@123');
  await page.getByRole('button', { name: /open passport/i }).click();
  await page.waitForURL(/dashboard/);
}

test('login page renders passport shell', async ({ page }) => {
  await page.goto('/login');
  // The wordmark appears on the cover, the page watermark and the inside endpaper; at least one is on screen.
  await expect(page.locator('text="DREAMZ POWER"').locator('visible=true').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /open passport/i })).toBeVisible();
});

test('login and open dashboard', async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(/Operations overview|Dashboard/i).first()).toBeVisible();
});

test('dashboard shows calls section and calls page loads', async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(/Today's employee calls/i).first()).toBeVisible();
  await page.goto('/calls');
  await expect(page.getByText(/Employee Call Logs/i).first()).toBeVisible();
});
