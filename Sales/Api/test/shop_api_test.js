require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* สถานะงานซ่อมและวงเงินเครดิต : เขียนแล้วคืนค่าเดิม เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
let pass = 0, fail = 0, qn = null, cid = null, oldLimit, g2cid = null;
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
    const refer = (await p.request().query("SELECT TOP (1) SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 AND SaleName <> N'API Test' ORDER BY SaleName")).recordset[0];
    ok(!!refer, 'มีชื่อ Sale สำหรับทดสอบผู้แนะนำ');
    if (refer) {
      await p.request().input('QNNo', sql.NVarChar(30), qn).input('ReferSaleName', sql.NVarChar(100), refer.SaleName).execute('dbo.sp_Qt_SetReferSale');
      const referred = await call('/api/crm/my-work?user=' + encodeURIComponent(refer.SaleName));
      ok(referred.body.rows.some(x => x.no === qn && x.mine === 'REFER'), 'งานของฉันเห็นใบที่อีกกลุ่มส่งมา', referred.body.error);
      const owner = await call('/api/crm/my-work?user=' + encodeURIComponent(USER));
      ok(owner.body.rows.some(x => x.no === qn && x.mine === 'OWN'), 'ผู้ดูแลยังเห็นใบของตัวเอง', qn);
    }
    /* รับเครื่องต้องมี S/N หรือ Cal. ID, ผู้ส่งเครื่อง และอาการที่ลูกค้าแจ้ง (Repair_Counter.sql) */
    const set = await call('/api/crm/repair-stage', { no: qn, stage: 'RECV', tech: 'ช่างทดสอบ', note: 'รับเครื่องทดสอบ',
      serial: 'ZZ-SHOP-' + Date.now().toString(36), sender: 'ผู้ส่งทดสอบ', symptom: 'เปิดไม่ติด' });
    ok(set.status === 200, 'บันทึกรับเครื่อง', set.body);
    const list = await call('/api/crm/repair');
    ok(list.body.rows.some(x => x.no === qn && x.shop === 'RECV' && x.shopNote === 'รับเครื่องทดสอบ'), 'รายการซ่อมเห็นสถานะ', qn);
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
    ok(view.body.customer && view.body.customer.limit === 1 && Array.isArray(view.body.products) && Array.isArray(view.body.training), 'ลูกค้า 360 เห็นวงเงิน สินค้า และอบรม', view.body.customer);
    const neg = await call('/api/account/credit', { cid, limit: -5 });
    ok(neg.status === 400, 'วงเงินติดลบถูกปฏิเสธ', neg.body);
    const ov = await call('/api/crm/overview');
    ok(ov.status === 200 && Array.isArray(ov.body.forecast), 'ภาพรวมมียอดคาดการณ์', ov.body.error);
    const people = await call('/api/crm/sales?group=G2');
    ok(people.status === 200 && Array.isArray(people.body.rows), 'รายชื่อผู้ดูแลกลุ่ม 2', people.body);
    if (people.body.rows.length) {
      const free = (await p.request().query("SELECT TOP (1) p.CustomerNo FROM dbo.Cus_Party p WHERE p.IsActive = 1 AND NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSale g WHERE g.PartyID = p.PartyID AND g.GroupCode = 'G2') ORDER BY p.CustomerNo")).recordset[0];
      if (free) {
        g2cid = free.CustomerNo;
        const setg = await call('/api/crm/group-sale', { cid: g2cid, saleId: people.body.rows[0].id });
        ok(setg.status === 200, 'กำหนดผู้ดูแลกลุ่ม 2', setg.body);
        const seen = await call('/api/crm/customer?cid=' + encodeURIComponent(g2cid));
        ok(seen.body.customer && seen.body.customer.saleG2 === people.body.rows[0].name, 'ลูกค้า 360 เห็นผู้ดูแลกลุ่ม 2', seen.body.customer);
      }
    }
  } finally {
    if (qn) await p.request().input('No', sql.NVarChar(30), qn).query("DELETE dbo.Qt_RepairStageLog WHERE QNNo=@No; DELETE dbo.Qt_RepairSend WHERE QNNo=@No; DELETE dbo.Qt_RepairStage WHERE QNNo=@No; DELETE dbo.Qt_StatusHist WHERE QNNo=@No; DELETE dbo.Qt_QuotationRN WHERE QNNo=@No; DELETE dbo.Qt_Quotation WHERE QNNo=@No AND QStatus='DRAFT' AND CreatedBy<>N'CalLAB'");
    if (cid) await p.request().input('C', sql.VarChar(20), cid).input('L', sql.Decimal(18, 2), oldLimit).query('UPDATE dbo.Cus_Party SET CreditLimit=@L WHERE CustomerNo=@C');
    if (g2cid) await p.request().input('C', sql.VarChar(20), g2cid).query("DELETE h FROM dbo.Cus_GroupSaleHist h JOIN dbo.Cus_Party p ON p.PartyID = h.PartyID WHERE p.CustomerNo = @C AND h.GroupCode = 'G2' AND h.Note = N'กำหนดครั้งแรก'; DELETE g FROM dbo.Cus_GroupSale g JOIN dbo.Cus_Party p ON p.PartyID = g.PartyID WHERE p.CustomerNo = @C AND g.GroupCode = 'G2'");
  }
  const left = cid ? (await p.request().input('C', sql.VarChar(20), cid).query('SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo=@C')).recordset[0].CreditLimit : null;
  ok(left === oldLimit || (left == null && oldLimit == null), 'วงเงินกลับเป็นค่าเดิม', { left, oldLimit });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
