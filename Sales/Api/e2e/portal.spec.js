const { test, expect } = require('@playwright/test');
const user = require('./test-user');

test('พอร์ทัลลูกค้า: สร้างลิงก์จากใบ เปิดหน้า quote และพิมพ์ได้', async ({ page }) => {
  await page.goto('/login.html');
  await page.fill('#login', user.login);
  await page.fill('#pw', user.password);
  await page.click('#bLogin');
  await page.waitForURL(url => !url.pathname.startsWith('/login.html'));

  const list = await page.request.get('/api/quotation/data?year=' + (new Date().getFullYear() % 100));
  expect(list.ok()).toBeTruthy();
  const body = await list.json();
  const rows = body.q || body.rows || [];
  const first = rows[0];
  const no = Array.isArray(first) ? first[0] : (first && (first.no || first.QNNo));
  test.skip(!no, 'ไม่มีใบเสนอราคาสำหรับทดสอบ');

  const created = await page.request.post('/api/crm/portal-link', {
    data: { qn: no, purpose: 'QUOTE', days: 7 },
  });
  expect(created.ok()).toBeTruthy();
  const link = await created.json();
  expect(link.token).toBeTruthy();
  expect(link.href).toContain('/portal/');

  await page.goto('/portal/quote.html?token=' + encodeURIComponent(link.token));
  await expect(page.locator('#box')).not.toContainText('กำลังโหลด');
  await expect(page.locator('body')).toContainText(String(no));
  await expect(page.locator('a[href*="print.html"]')).toBeVisible();

  await page.goto('/portal/print.html?token=' + encodeURIComponent(link.token));
  await expect(page.locator('#msg')).toContainText(/พร้อมพิมพ์|โหลด/);
  await expect(page.locator('#doc')).not.toBeEmpty({ timeout: 15000 });

  await page.goto('/portal/home.html?token=' + encodeURIComponent(link.token));
  await expect(page.locator('#hub')).toBeVisible({ timeout: 15000 });
  /* สมัครอบรม : ถ้ามีรุ่นเปิดรับ กดสมัครแล้วฟอร์มเปิด (ไม่ส่งจริง) */
  await expect(page.locator('#classes')).not.toContainText('กำลังโหลด');
  const apply = page.locator('#classes button[data-cls]').first();
  if (await apply.count()) {
    await apply.click();
    await expect(page.locator('#trForm')).toBeVisible();
    await page.click('#trCancel');
    await expect(page.locator('#trForm')).toBeHidden();
  }
});
