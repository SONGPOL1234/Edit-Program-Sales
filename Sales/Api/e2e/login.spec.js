/* Smoke test จริงผ่านเบราว์เซอร์ : ยังไม่เข้าระบบถูกส่งไปหน้า login แล้วเข้าด้วยผู้ใช้ทดสอบเห็นหน้าแรก */
const { test, expect } = require('@playwright/test');
const u = require('./test-user');

test('ยังไม่เข้าระบบ หน้าในถูกส่งไปหน้า login', async ({ page }) => {
  await page.goto('/home/');
  await expect(page).toHaveURL(/\/login\.html\?next=/);
  await expect(page.locator('#fLogin')).toBeVisible();
});

test('เข้าด้วยผู้ใช้ทดสอบแล้วเห็นหน้าแรก', async ({ page }) => {
  await page.goto('/login.html');
  await expect(page.locator('#fLogin')).toBeVisible();
  await page.fill('#login', u.login);
  await page.fill('#pw', u.password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login.html')),
    page.click('#bLogin'),
  ]);
  await page.goto('/home/');
  await expect(page.getByRole('heading', { name: 'โมดูลทั้งหมด' })).toBeVisible();
});