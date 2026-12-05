/* สถานะงานซ่อมและวงเงินเครดิต : เขียนแล้วคืนค่าเดิม เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
let pass = 0, fail = 0, qn = null, cid = null, oldLimit;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body) {
  const r = await fetch(BASE + path, body === undefined ? { headers: { 'X-User': encodeURIComponent(USER) } } :
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent(USER) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  try {
    const saved = await call('/api/quotation/save', { custName: 'ทดสอบสถานะซ่อม', type: 'Repair', subject: 'Repair Fee', amount: 1, sale: USER, st: 'DRAFT' });
    qn = saved.body.no;
    ok(saved.status === 200 && qn, 'เปิดใบร่างซ่อม', saved.body);
    const badStage = await call('/api/crm/repair-stage', { no: qn, stage: 'SHOP' });
    ok(badStage.status === 400, 'สถานะที่ไม่มีในรายการถูกปฏิเสธ', badStage.body);
    const set = await call('/api/crm/repair-stage', { no: qn, stage: 'PART', note: 'รออะไหล่ทดสอบ' });
    ok(set.status === 200, 'บันทึกรออะไหล่', set.body);
    const list = await call('/api/crm/repair');
    ok(list.body.rows.some(x => x.no === qn && x.shop === 'PART' && x.shopNote === 'รออะไหล่ทดสอบ'), 'รายการซ่อมเห็นสถานะ', qn);
    await call('/api/quotation/delete', { no: qn });
    const gone = await call('/api/crm/repair');
    ok(!gone.body.rows.some(x => x.no === qn), 'ลบใบร่างแล้วสถานะซ่อมหาย');
    qn = null;

    const party = (await p.request().query("SELECT TOP (1) CustomerNo, CreditLimit FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo")).recordset[0];
    cid = party.CustomerNo;
    oldLimit = party.CreditLimit;
    const setLimit = await call('/api/account/credit', { cid, limit: 1 });
    ok(setLimit.status === 200, 'บันทึกวงเงิน', setLimit.body);
    const view = await call('/api/crm/customer?cid=' + encodeURIComponent(cid));
    ok(view.body.customer && view.body.customer.limit === 1, 'ลูกค้า 360 เห็นวงเงิน', view.body.customer);
    const neg = await call('/api/account/credit', { cid, limit: -5 });
    ok(neg.status === 400, 'วงเงินติดลบถูกปฏิเสธ', neg.body);
  } finally {
    if (qn) await p.request().input('No', sql.NVarChar(30), qn).query("DELETE dbo.Qt_RepairStage WHERE QNNo=@No; DELETE dbo.Qt_StatusHist WHERE QNNo=@No; DELETE dbo.Qt_QuotationRN WHERE QNNo=@No; DELETE dbo.Qt_Quotation WHERE QNNo=@No AND QStatus='DRAFT' AND CreatedBy<>N'CalLAB'");
    if (cid) await p.request().input('C', sql.VarChar(20), cid).input('L', sql.Decimal(18, 2), oldLimit).query('UPDATE dbo.Cus_Party SET CreditLimit=@L WHERE CustomerNo=@C');
  }
  const left = cid ? (await p.request().input('C', sql.VarChar(20), cid).query('SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo=@C')).recordset[0].CreditLimit : null;
  ok(left === oldLimit || (left == null && oldLimit == null), 'วงเงินกลับเป็นค่าเดิม', { left, oldLimit });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
