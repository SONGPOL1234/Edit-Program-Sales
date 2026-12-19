/* นับสต็อกและจับคู่สามทางในเบราว์เซอร์จริง : เปิดรอบรายหมวด → กรอกยอด → ลงยอดเองไม่ได้ → ยกเลิก
   แล้วเปิดหน้าจับคู่สามทาง  หมวด สินค้า รอบนับ ที่สร้างลบตอนจบ (ฐาน TestKit) */
const { test, expect } = require('@playwright/test');
const { sql, pool } = require('../db');
const u = require('./test-user');

const TAG = 'ZK' + Date.now().toString(36).slice(-5).toUpperCase();
let cat = null;
async function signIn(page) {
  await page.goto('/login.html');
  await page.fill('#login', u.login);
  await page.fill('#pw', u.password);
  await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/login.html')), page.click('#bLogin')]);
}

test.beforeAll(async () => {
  const p = await pool();
  cat = (await p.request().input('N', sql.NVarChar(100), 'หมวด E2E ' + TAG).query(`
    DECLARE @id TINYINT = (SELECT MIN(n) FROM (SELECT TOP 255 n = CAST(ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS INT) FROM sys.all_objects) x
                           WHERE n BETWEEN 200 AND 254 AND NOT EXISTS (SELECT 1 FROM dbo.Pd_Category WHERE CategoryId = x.n));
    INSERT dbo.Pd_Category (CategoryId, CategoryName, MinGPPct, DutyPct) VALUES (@id, @N, 10, 0);
    SELECT id = @id;`)).recordset[0].id;
});
test.afterAll(async () => {
  if (cat == null) return;
  await (await pool()).request().input('Cat', sql.TinyInt, cat).query(`
    DELETE l FROM dbo.Pd_CountLine l JOIN dbo.Pd_Count c ON c.CountId = l.CountId WHERE c.CategoryId = @Cat;
    DELETE dbo.Pd_Count WHERE CategoryId = @Cat;
    DECLARE @p TABLE (id INT); INSERT @p SELECT ProductId FROM dbo.Pd_Product WHERE CategoryId = @Cat;
    DELETE dbo.Pd_GpApproval WHERE ProductId IN (SELECT id FROM @p);
    DELETE dbo.Pd_StockMove WHERE ProductId IN (SELECT id FROM @p);
    DELETE dbo.Pd_Product WHERE ProductId IN (SELECT id FROM @p);
    DELETE dbo.Pd_Category WHERE CategoryId = @Cat;`);
});

test('เปิดรอบนับรายหมวด กรอกยอด และยกเลิก', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signIn(page);
  let r = await page.request.post('/api/product/product', { data: { sku: TAG + '-A', name: 'E2E นับ', categoryId: cat, price: 200, rop: 0, unit: 'ชิ้น' } });
  const pid = (await r.json()).id;
  r = await page.request.post('/api/product/receive', { data: { id: pid, qty: 4, cost: 100, doc: 'GR-' + TAG, note: 'ยอดยกมา E2E' } });
  expect(r.status(), await r.text()).toBe(200);

  await page.goto('/product/count.html');
  await page.getByRole('button', { name: '+ เปิดรอบนับ' }).click();
  await page.selectOption('#oCat', String(cat));
  await page.click('#oSave');
  await expect(page.locator('#cT')).toContainText('หมวด E2E ' + TAG);
  const qty = page.getByLabel('นับได้ ' + TAG + '-A');
  await qty.fill('3');
  await qty.press('Tab');
  await expect(page.locator('#cLines tr', { hasText: TAG + '-A' })).toContainText('-1');
  await page.click('#cSave');
  await expect(page.getByLabel('นับได้ ' + TAG + '-A')).toHaveValue('3');
  await page.click('#cPost');
  await expect(page.locator('#dCount')).toContainText('คนเปิดรอบ');
  await page.click('#cCancel');
  await page.fill('#cReason', 'ทดสอบ E2E');
  await page.click('#cCancel');
  await expect(page.locator('#cT')).toContainText('ยกเลิก');
  await page.screenshot({ path: info.outputPath('count.png'), fullPage: true });

  await page.goto('/procurement/match.html');
  await expect(page.locator('#asof')).not.toHaveText('กำลังโหลด…');
  await expect(page.locator('.kpi')).toHaveCount(4);
  await page.getByRole('button', { name: 'ทั้งหมด' }).click();
  await expect(page.locator('#asof')).not.toContainText('โหลดไม่ได้');
  await page.screenshot({ path: info.outputPath('match.png'), fullPage: true });
  expect(errors).toEqual([]);
});
