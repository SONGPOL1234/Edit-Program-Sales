/* แถบนำทางกลาง (public/shared/nav.js) ในเบราว์เซอร์จริง : หน้าเมนูของโมดูลเห็นทุกโมดูล
   หน้าในเห็น "เมนู · โมดูลของหน้า" แล้วตามด้วยลิงก์ของหน้านั้น  ผู้ที่ไม่มีบทบาทไม่เห็นโมดูลที่จำกัดและไม่มีตัวคั่นค้าง */
const { test, expect } = require('@playwright/test');
const u = require('./test-user');

const navText = async page => (await page.locator('header .nav').innerText()).replace(/\s+/g, ' ').trim();
async function signIn(page) {
  await page.goto('/login.html');
  await page.fill('#login', u.login);
  await page.fill('#pw', u.password);
  await Promise.all([
    page.waitForURL(url => !url.pathname.startsWith('/login.html')),
    page.click('#bLogin'),
  ]);
}

test('หน้าเมนูของโมดูลเห็นทุกโมดูล และกลุ่มการ์ดมีหัวข้อ', async ({ page }, info) => {
  await signIn(page);
  await page.goto('/finance/menu.html');
  await expect(page.locator('header .who')).toBeVisible();
  expect(await navText(page)).toBe('เมนู · sales · crm · account · training · repair · procurement · product · rental · kpi · ops');
  await expect(page.locator('header .nav b[aria-current="page"]')).toHaveText('account');
  await expect(page.locator('main h2')).toHaveText(['ภาพรวมและรายงาน', 'ลูกหนี้และรับเงิน', 'เจ้าหนี้และค่าใช้จ่าย', 'ภาษีและธนาคาร', 'เอกสารขาย', 'เอกสารจ่าย']);
  await page.screenshot({ path: info.outputPath('account-menu.png'), fullPage: true });

  await page.goto('/training/menu.html');
  await expect(page.locator('main h2')).toHaveText(['งานประจำ', 'ผู้เรียน', 'หลักสูตรและวิทยากร', 'ติดตามและการเงิน']);
  await expect(page.locator('main a.card')).toHaveCount(17);
  await page.screenshot({ path: info.outputPath('training-menu.png'), fullPage: true });

  await page.locator('header .nav a', { hasText: 'product' }).click();
  await expect(page).toHaveURL(/\/product\/menu\.html$/);
  await expect(page.locator('header h1')).toHaveText('product');
  await expect(page.locator('main h2')).toHaveText(['สต็อกและขาย', 'จัดซื้อที่เกี่ยวข้อง']);
});

test('หน้าในเห็นเมนูและโมดูลของตัวเอง แล้วตามด้วยลิงก์ของหน้า', async ({ page }, info) => {
  await signIn(page);
  await page.goto('/quotation/');
  await expect(page.locator('header .who')).toBeVisible();
  expect(await navText(page)).toBe('เมนู · sales · Recall · เขียนใบ · สถานะงาน');
  await page.screenshot({ path: info.outputPath('quotation-header.png'), clip: { x: 0, y: 0, width: 1280, height: 120 } });

  await page.goto('/pipeline/waitpo.html');
  expect(await navText(page)).toBe('เมนู · crm · ไปป์ไลน์การขาย · ใบเสนอราคา · KPI sales');
  await expect(page.locator('#list table')).toBeVisible();

  await page.goto('/kpi/');
  await expect(page).toHaveURL(/\/pipeline\/waitpo\.html$/);

  await page.goto('/crm/');
  await page.locator('main a.card', { hasText: 'งานรอ PO' }).click();
  await expect(page).toHaveURL(/\/pipeline\/waitpo\.html$/);

  await page.goto('/home/');
  await expect(page.locator('header .nav')).toHaveText('สิบโมดูล และหน้าจอมือถือ');
  await expect(page.locator('main h2:not([hidden])')).toHaveText(['งานของคุณ', 'โมดูลทั้งหมด', 'หน้าจอมือถือ']);
  await expect(page.locator('main h2:text-is("โมดูลทั้งหมด") + .cards a.card')).toHaveCount(10);
});

test('Sale ไม่เห็นโมดูลที่จำกัดบทบาท และไม่มีตัวคั่นค้าง', async ({ page }, info) => {
  await signIn(page);
  /* ให้หน้าจอเห็นผู้ใช้เป็น Sale : ทดสอบการซ่อนของ nav.js ฝั่งเบราว์เซอร์ (สิทธิ์จริงตรวจที่ server) */
  await page.route('**/api/auth/me', async route => {
    const r = await route.fetch();
    const j = await r.json();
    j.user.roles = ['SALE'];
    await route.fulfill({ response: r, json: j });
  });
  await page.goto('/crm/');
  await expect(page.locator('header .who')).toBeVisible();
  expect(await navText(page)).toBe('เมนู · sales · crm · training · repair · procurement · product · rental');
  await page.screenshot({ path: info.outputPath('crm-menu-sale.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/training/menu.html');
  await expect(page.locator('header .who')).toBeVisible();
  await page.screenshot({ path: info.outputPath('training-menu-mobile.png') });
});
