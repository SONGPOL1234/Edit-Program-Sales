/* เช่าเครื่องมือในเบราว์เซอร์จริง : เพิ่มเครื่อง → จองจากหน้าต่าง → เปิดสัญญา → ส่งเครื่อง → ตารางว่างแสดงช่วงเช่า
   เครื่องและสัญญาที่สร้างลบตอนจบ (ฐาน TestKit) */
const { test, expect } = require('@playwright/test');
const { sql, pool } = require('../db');
const u = require('./test-user');

const TAG = 'ZE' + Date.now().toString(36).slice(-5).toUpperCase();
async function signIn(page) {
  await page.goto('/login.html');
  await page.fill('#login', u.login);
  await page.fill('#pw', u.password);
  await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/login.html')), page.click('#bLogin')]);
}

test.afterAll(async () => {
  const p = await pool();
  await p.request().input('T', sql.NVarChar(40), TAG + '%').query(`
    DECLARE @c TABLE (Id INT);
    INSERT @c SELECT DISTINCT x.ContractId FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Unit u ON u.UnitId = x.UnitId WHERE u.UnitCode LIKE @T;
    DELETE dbo.Rt_Hist WHERE ContractId IN (SELECT Id FROM @c) OR UnitId IN (SELECT UnitId FROM dbo.Rt_Unit WHERE UnitCode LIKE @T);
    DELETE dbo.Rt_ContractUnit WHERE ContractId IN (SELECT Id FROM @c);
    DELETE dbo.Rt_Contract WHERE ContractId IN (SELECT Id FROM @c);
    DELETE dbo.Rt_Unit WHERE UnitCode LIKE @T;`);
});

test('เพิ่มเครื่อง จอง ส่งเครื่อง และดูตารางว่าง', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await signIn(page);

  await page.goto('/rental/units.html');
  await page.getByRole('button', { name: '+ เพิ่มเครื่อง' }).click();
  await page.fill('#fCode', TAG + '-1');
  await page.fill('#fDesc', 'Multimeter E2E');
  await page.fill('#fDay', '100');
  await page.fill('#fMonth', '2000');
  await page.fill('#fDep', '5000');
  await page.fill('#fDue', new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10));
  await page.click('#fSave');
  await expect(page.locator('#dlg')).not.toHaveClass(/show/);
  await expect(page.locator('#list')).toContainText(TAG + '-1');

  const cid = (await (await pool()).request().query('SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo')).recordset[0].CustomerNo;
  await page.goto('/rental/#new');
  await expect(page.locator('#dBook')).toHaveClass(/show/);
  await page.fill('#bCust', cid);
  const box = page.locator('#bUnits tr', { hasText: TAG + '-1' }).locator('input[type=checkbox]');
  await expect(box).toBeEnabled();
  await box.check();
  await expect(page.locator('#bAmt')).toHaveValue('2000.00');
  await expect(page.locator('#bDep')).toHaveValue('5000.00');
  await page.click('#bSave');
  await expect(page.locator('#dView')).toHaveClass(/show/);
  await expect(page.locator('#vT')).toContainText(/RT\d{4}-\d{3}/);
  await page.screenshot({ path: info.outputPath('rental-contract.png'), fullPage: true });
  await page.click('#aOut');
  await expect(page.locator('#vFacts')).toContainText('ออกอยู่');
  await expect(page.locator('#aReturn')).toBeVisible();

  await page.goto('/rental/units.html#cal');
  await expect(page.locator('#grid tr', { hasText: TAG + '-1' }).locator('td.o').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('rental-calendar.png'), fullPage: true });
  expect(errors).toEqual([]);
});
