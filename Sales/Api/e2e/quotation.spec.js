const { test, expect } = require('@playwright/test');
const user = require('./test-user');

test('ใบคู่: พิมพ์ต่อเนื่อง เก็บร่างบนเซิร์ฟเวอร์ กู้คืนและยกเลิก', async ({ page }) => {
  await page.goto('/login.html');
  await page.fill('#login', user.login);
  await page.fill('#pw', user.password);
  await page.click('#bLogin');
  await page.waitForURL(url => !url.pathname.startsWith('/login.html'));
  const path = '/api/quotation/editor-draft';
  async function clean() {
    const result = await page.request.get(path);
    expect(result.ok()).toBeTruthy();
    const saved = await result.json();
    if (saved) {
      const cleared = await page.request.post(path, { data:{ clear:true, draftVersion:saved.draftVersion } });
      expect(cleared.ok()).toBeTruthy();
    }
  }
  await clean();
  try {
    await page.goto('/quotation-calibration/#new');
    await page.selectOption('#cFee', 'Repair + Calibration');
    await page.click('#bBlank');
    const input = page.locator('#sItems input[data-f="desc"]');
    await input.pressSequentially('Meter-123');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Meter-123');
    const tags = page.locator('#sItems .svc-tag');
    await expect(tags).toHaveText(['ค่าซ่อม', 'ค่าสอบเทียบ']);
    await expect(page.locator('#draftStatus')).toContainText('เก็บร่างบนเซิร์ฟเวอร์แล้ว');
    const saved = await (await page.request.get(path)).json();
    expect(saved.q.lines.map(l=>l.svc)).toEqual(['rep','cal']);
    expect(saved.q.lines[0].pair).toBe(saved.q.lines[1].pair);
    page.on('dialog', dialog => dialog.accept());
    await page.reload();
    await expect(page.locator('#sItems')).toContainText('Meter-123');
    await expect(tags).toHaveText(['ค่าซ่อม', 'ค่าสอบเทียบ']);
    await page.selectOption('#cFee', 'Product + Calibration');
    await expect(tags).toHaveText(['สินค้า', 'ค่าสอบเทียบ']);
    await page.click('#saveBar [data-a="undo"]');
    await expect(tags).toHaveCount(0);
    await expect.poll(async () => (await page.request.get(path)).json()).toBeNull();
  } finally { await clean(); }
});
