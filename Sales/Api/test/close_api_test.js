require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* สัญญารายปีและคำขอตัดหนี้ : เขียนแล้วลบ เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
const TITLE = 'สัญญาทดสอบปิดโมดูล';
let pass = 0, fail = 0, cid = null, invoice = null;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
async function call(path, body, user = USER, roles) {
  const headers = { 'X-User': encodeURIComponent(user) };
  if (roles) headers['X-Roles'] = roles;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  try {
    cid = (await p.request().query("SELECT TOP (1) CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo")).recordset[0].CustomerNo;
    const saved = await call('/api/crm/contract', { cid, title: TITLE, start: '2026-01-01', end: '2026-12-31', amount: 1500, next: '2026-11-01', note: 'ทดสอบ' });
    ok(saved.status === 200 && saved.body.id, 'บันทึกสัญญา', saved.body);
    const list = await call('/api/crm/contracts');
    ok(list.body.rows.some(x => x.id === saved.body.id && x.active && x.amount === 1500), 'รายการสัญญามีใบที่บันทึก', list.body.error);
    const ended = await call('/api/crm/contract-end', { id: saved.body.id });
    ok(ended.status === 200, 'ปิดสัญญา', ended.body);
    const bad = await call('/api/crm/contract', { cid: 'NOBODY', title: TITLE, start: '2026-01-01', end: '2026-12-31', amount: 1 });
    ok(bad.status === 400, 'ลูกค้าที่ไม่มีถูกปฏิเสธ', bad.body);

    invoice = (await p.request().query(`
      SELECT TOP (1) InvoiceNo FROM dbo.St_ItemTrack
      WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
      GROUP BY InvoiceNo
      HAVING SUM(CASE WHEN TaxInvoiceNo IS NOT NULL THEN 1 ELSE 0 END) = 0
    `)).recordset[0].InvoiceNo;
    const prop = await call('/api/account/writeoff', { invoice, reason: 'ทดสอบคำขอตัดหนี้' });
    ok(prop.status === 200, 'เสนอตัดหนี้จากใบที่ยังไม่รับชำระ', prop.body);
    const wo = await call('/api/account/writeoff');
    const row = wo.body.rows.find(x => x.invoice === invoice && x.status === 'P');
    ok(row && row.amount > 0, 'คำขอใช้ยอดตามใบ', row);
    const again = await call('/api/account/writeoff', { invoice, reason: 'ซ้ำ' });
    ok(again.status === 400, 'เสนอซ้ำใบเดิมไม่ได้', again.body);
    const self = await call('/api/account/writeoff-approve', { id: row.id });
    ok(self.status === 400, 'ผู้ขออนุมัติเองไม่ได้', self.body);
    const acct = await call('/api/account/writeoff-approve', { id: row.id }, 'บัญชีทดสอบ', 'ACCOUNT');
    ok(acct.status === 403, 'บัญชีอนุมัติตัดหนี้ไม่ได้', acct.body);
    const approved = await call('/api/account/writeoff-approve', { id: row.id }, 'ผู้จัดการทดสอบ', 'SALES_MGR');
    ok(approved.status === 200, 'ผู้จัดการอนุมัติคำขอของคนอื่นได้', approved.body);
    const after = await call('/api/account/writeoff');
    ok((after.body.rows || []).some(x => x.id === row.id && x.status === 'A' && x.approved), 'สถานะเป็นอนุมัติแล้ว', after.body.rows);
    const cancel = await call('/api/account/writeoff-cancel', { id: row.id, reason: 'ทดสอบถอน' }, 'ผู้จัดการทดสอบ', 'SALES_MGR');
    ok(cancel.status === 200, 'ถอนคำขอที่อนุมัติแล้ว', cancel.body);
    const paid = await call('/api/account/writeoff', { invoice: 'NO-SUCH-IV', reason: 'ไม่มีใบนี้' });
    ok(paid.status === 400, 'ใบที่ไม่มีถูกปฏิเสธ', paid.body);
  } finally {
    await p.request().input('T', sql.NVarChar(200), TITLE).query('DELETE dbo.Cus_ServiceContract WHERE Title = @T');
    if (invoice) await p.request().input('I', sql.NVarChar(30), invoice).input('U', sql.NVarChar(100), USER).query(`
      DELETE dbo.Ac_EditHist WHERE Tbl = 'WRITEOFF' AND RowId IN (SELECT WriteOffId FROM dbo.St_WriteOff WHERE InvoiceNo = @I AND RequestedBy = @U);
      DELETE dbo.St_WriteOff WHERE InvoiceNo = @I AND RequestedBy = @U`);
  }
  const leftC = (await p.request().input('T', sql.NVarChar(200), TITLE).query('SELECT n = COUNT(*) FROM dbo.Cus_ServiceContract WHERE Title = @T')).recordset[0].n;
  const leftW = invoice ? (await p.request().input('I', sql.NVarChar(30), invoice).input('U', sql.NVarChar(100), USER).query('SELECT n = COUNT(*) FROM dbo.St_WriteOff WHERE InvoiceNo = @I AND RequestedBy = @U')).recordset[0].n : 0;
  ok(leftC === 0 && leftW === 0, 'ลบข้อมูลทดสอบแล้ว', { leftC, leftW });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
