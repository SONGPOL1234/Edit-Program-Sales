require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : กติกาใบเสนอราคา (Quotation_Guard.sql + quotation.js)
   สิทธิ์บันทึกตามบทบาท · Sale แก้ / เปิดได้เฉพาะใบของลูกค้าตัวเอง · Control By ตั้งเป็นคนอื่นไม่ได้ · เส้นทางอ่านเพิ่มเฉพาะผู้ที่เห็นทั้งหมด
   ผู้ขออนุมัติอนุมัติเองไม่ได้ · วงเงินเครดิตตรวจตอนเพิ่มยอดและได้ PO · ทำงานก่อน PO (ลูกค้าประจำ + เหตุผล Sale กดเองได้) · ปิดใบหมดอายุ
   ใบที่สร้างถูกลบ วงเงินคืนค่าเดิมตอนจบ  เฉพาะฐาน TestKit
   รัน : npm run test:quotation-guard     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const { MY_CUST, saleKey } = require('../routes/scope');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const STORE = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));
const TAG = 'ทดสอบกติกาใบเสนอราคา';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const enc = encodeURIComponent;
async function call(p, body, user = 'ผู้จัดการทดสอบกติกา', roles = 'GM') {
  if (body?.no && !('version' in body) && /^\/api\/quotation\/(save|doc|cost)$/.test(p)) {
    body = { ...body, version: (await call('/api/quotation/doc?no=' + enc(body.no), undefined, user, roles)).body.version };
  }
  const h = { 'X-User': enc(user + ' ' + roles), 'X-Roles': roles };
  const r = await fetch(BASE + p, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const SALE = (p, body) => call(p, body, 'Sale ทดสอบกติกา', 'SALE');
async function upload(no, user, roles) {
  const r = await fetch(`${BASE}/api/quotation/file?no=${enc(no)}&kind=PO&name=po.pdf`, { method: 'POST',
    headers: { 'X-User': enc(user + ' ' + roles), 'X-Roles': roles, 'Content-Type': 'application/octet-stream' }, body: Buffer.from('%PDF-1.4\n%' + TAG + '\n%%EOF\n') });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }
  const oldQN = new Set((await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo));
  let limitCid = null, oldLimit = null;
  try {
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const M = () => p.request().input('Me', sql.NVarChar(100), saleKey(me));
    const cidMine = ((await M().query(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND PartyType = 'USER'
      AND CustomerStatus = 'ACTIVE' AND CreditLimit IS NULL AND CustomerNo IN ${MY_CUST} ORDER BY CustomerNo`)).recordset[0] || {}).CustomerNo;
    const cidOther = ((await M().query(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND SaleID IS NOT NULL
      AND CreditLimit IS NULL AND CustomerNo NOT IN ${MY_CUST} ORDER BY CustomerNo`)).recordset[0] || {}).CustomerNo;
    const cidFree = (await p.request().query(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND PartyType = 'USER'
      AND CreditLimit IS NULL ORDER BY CustomerNo DESC`)).recordset[0].CustomerNo;
    const other = (await M().query(`SELECT TOP 1 q.QNNo FROM dbo.Qt_Quotation q
      WHERE q.CustomerID NOT IN ${MY_CUST}
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ControlBy, N'')), N' ', N''), N'.', N'') <> @Me
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ReferSaleName, N'')), N' ', N''), N'.', N'') <> @Me ORDER BY q.QNNo DESC`)).recordset[0].QNNo;
    console.log(`Sale ${me} · ลูกค้าตัวเอง ${cidMine} · ลูกค้าคนอื่น ${cidOther} · ใบคนอื่น ${other}`);

    console.log('1 สิทธิ์บันทึกตามบทบาท');
    for (const [path, roles] of [['save', 'ACCOUNT'], ['status', 'STAFF'], ['delete', 'ACCOUNT'], ['doc', 'STAFF'], ['expire', 'ACCOUNT'], ['approve', 'SALE']]) {
      const r = await call('/api/quotation/' + path, { no: other }, 'ผู้ใช้ทดสอบกติกา', roles);
      ok(r.status === 403, `${roles} POST /api/quotation/${path} ได้ 403`, r.status);
    }
    let r = await call('/api/quotation/review', { no: 'QN-NONE/99' }, 'เจ้าหน้าที่ทดสอบกติกา', 'STAFF');
    ok(r.status !== 403, 'เจ้าหน้าที่ทบทวนสัญญาได้ (ไม่ถูกกันสิทธิ์)', r.status);
    r = await SALE('/api/sales/quotations');
    ok(r.status === 403, 'Sale เปิดเส้นทางอ่านเพิ่มที่คืนทุกใบไม่ได้', r.status);
    r = await call('/api/sales/quotations');
    ok(r.status === 200, 'ผู้จัดการเปิดได้', r.status);

    console.log('2 Sale แก้ / เปิดใบของลูกค้าคนอื่นไม่ได้');
    for (const [path, body] of [['status', { no: other, st: 'CANCEL' }], ['followup', { no: other, date: '2026-01-01', ch: 'PHONE', res: 'CONSIDER' }],
      ['delete', { no: other }], ['revision', { no: other }], ['copy', { no: other }], ['approve-request', { no: other }], ['lines', { no: other, st: 'LOST', lines: [1], reason: 'PRICE' }]]) {
      r = await SALE('/api/quotation/' + path, body);
      ok(r.status === 403, `Sale POST ${path} ใบคนอื่น ได้ 403`, r);
    }
    for (const path of ['hist', 'files', 'jobcard', 'file']) {
      r = await SALE(`/api/quotation/${path}?no=${enc(other)}&kind=PO`);
      ok(r.status === 403 || (path === 'file' && r.status === 404), `Sale GET ${path} ใบคนอื่น ไม่ได้`, r.status);
    }
    r = await SALE('/api/quotation/numbers');
    ok(Array.isArray(r.body) && !r.body.includes(other), 'รายการเลข QN ของ Sale ไม่มีใบคนอื่น', r.body.length);

    console.log('3 Control By และลูกค้าใบใหม่');
    let qMine = null;
    if (cidMine) {
      r = await SALE('/api/quotation/save', { custId: cidMine, custName: TAG, amount: 1000, type: 'Product', st: 'DRAFT', sale: 'คนอื่น ทดสอบ' });
      qMine = r.body.no;
      const cb = qMine ? (await p.request().input('N', sql.NVarChar(30), qMine).query('SELECT ControlBy FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0].ControlBy : null;
      ok(r.status === 200 && saleKey(cb) === saleKey(me), 'Sale ออกใบใหม่ Control By เป็นชื่อตัวเองเสมอ', { r: r.body, cb });
      r = await SALE('/api/quotation/save', { no: qMine, custId: cidMine, custName: TAG, amount: 1000, type: 'Product', st: 'DRAFT', sale: 'คนอื่น ทดสอบ' });
      const cb2 = (await p.request().input('N', sql.NVarChar(30), qMine).query('SELECT ControlBy FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0].ControlBy;
      ok(r.status === 200 && saleKey(cb2) === saleKey(me), 'Sale แก้ใบแล้วโอนให้คนอื่นไม่ได้', { r: r.body, cb2 });
    } else ok(true, 'ไม่มีลูกค้าของ Sale ทดสอบ ข้าม');
    if (cidOther) {
      r = await SALE('/api/quotation/save', { custId: cidOther, custName: TAG, amount: 1000, type: 'Product', st: 'DRAFT' });
      ok(r.status === 403, 'Sale ออกใบให้ลูกค้าที่มีผู้ดูแลคนอื่นไม่ได้', r);
      r = await SALE('/api/quotation/customer?cid=' + enc(cidOther));
      ok(r.status === 403, 'Sale เปิดข้อมูลลูกค้าคนอื่นสำหรับใบเสนอราคาไม่ได้', r.status);
    }

    console.log('4 Sale รับงานก่อน PO ได้เมื่อมีเหตุผล');
    if (qMine) {
      r = await SALE('/api/quotation/status', { no: qMine, st: 'JOB', rn: 'RN-GUARD' });
      ok(r.status === 400 && /เหตุผล/.test(r.body.error || ''), 'Sale ไม่ใส่เหตุผลไม่ได้', r.body);
      r = await SALE('/api/quotation/status', { no: qMine, st: 'JOB', rn: 'RN-GUARD', advanceReason: TAG, advanceBy: 'ผู้จัดการ' });
      const h = (await p.request().input('N', sql.NVarChar(30), qMine).query("SELECT TOP 1 Note FROM dbo.Qt_StatusHist WHERE QNNo = @N AND Note LIKE N'ทำงานก่อน PO%' ORDER BY HistID DESC")).recordset[0];
      ok(r.status === 200 && h && h.Note.includes('บันทึกโดย Sale ทดสอบกติกา') && !h.Note.includes('อนุมัติโดย'), 'Sale กดเองได้ ชื่อในประวัติ = ผู้กด ไม่รับชื่อที่พิมพ์เอง', { r: r.body, h });
    }

    console.log('5 ผู้ขออนุมัติอนุมัติเองไม่ได้');
    r = await call('/api/quotation/save', { custId: cidFree, custName: TAG, amount: 750000, type: 'Product', st: 'DRAFT' }, 'ผจก.ขอเอง', 'SALES_MGR');
    const qa = r.body.no;
    r = await call('/api/quotation/approve-request', { no: qa, reason: TAG }, 'ผจก.ขอเอง', 'SALES_MGR');
    ok(r.status === 200, 'ผู้จัดการขออนุมัติ', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผจก.ขอเอง', 'SALES_MGR');
    ok(r.status === 403 && /ตัวเอง/.test(r.body.error || ''), 'อนุมัติคำขอของตัวเองไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผจก.อีกคน', 'SALES_MGR');
    ok(r.status === 200, 'ผู้จัดการคนอื่นอนุมัติได้', r.body);

    console.log('6 วงเงินเครดิต');
    limitCid = cidFree;
    oldLimit = (await p.request().input('C', sql.VarChar(20), limitCid).query('SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0].CreditLimit;
    const open = Number((await p.request().input('C', sql.NVarChar(20), limitCid).query('SELECT o = ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE CustomerID = @C')).recordset[0].o);
    r = await call('/api/quotation/save', { custId: limitCid, custName: TAG, amount: 500, type: 'Product', st: 'DRAFT' });
    const qc = r.body.no;
    ok(r.status === 200 && qc, 'สร้างใบ 500 บาท', r.body);
    await p.request().input('C', sql.VarChar(20), limitCid).input('L', sql.Decimal(18, 2), open + 1000).query('UPDATE dbo.Cus_Party SET CreditLimit = @L WHERE CustomerNo = @C');
    r = await call('/api/quotation/save', { no: qc, custId: limitCid, custName: TAG, amount: 5000, type: 'Product', st: 'DRAFT' });
    ok(r.status === 400 && /เพิ่มยอด/.test(r.body.error || ''), 'แก้ยอดขึ้นจนเกินวงเงินไม่ได้', r.body);
    r = await call('/api/quotation/save', { no: qc, custId: limitCid, custName: TAG, amount: 400, type: 'Product', st: 'DRAFT' });
    ok(r.status === 200, 'ลดยอดได้แม้วงเงินตึง', r.body);
    await p.request().input('C', sql.VarChar(20), limitCid).input('L', sql.Decimal(18, 2), open + 100).query('UPDATE dbo.Cus_Party SET CreditLimit = @L WHERE CustomerNo = @C');
    await upload(qc, 'ผู้จัดการทดสอบกติกา', 'GM');
    r = await call('/api/quotation/status', { no: qc, st: 'PO', po: 'PO-GUARD', poDate: '2026-12-01', order: 400 });
    ok(r.status === 400 && /ได้รับ PO ไม่ได้/.test(r.body.error || ''), 'ได้ PO แต่หนี้รวมใบนี้เกินวงเงิน บันทึกไม่ได้', r.body);
    await p.request().input('C', sql.VarChar(20), limitCid).input('L', sql.Decimal(18, 2), oldLimit).query('UPDATE dbo.Cus_Party SET CreditLimit = @L WHERE CustomerNo = @C');
    limitCid = null;

    console.log('7 ปิดใบหมดอายุ');
    r = await call('/api/quotation/save', { custId: cidFree, custName: TAG, amount: 300, type: 'Product', st: 'DRAFT' });
    const qe = r.body.no;
    await p.request().input('N', sql.NVarChar(30), qe).query(`UPDATE dbo.Qt_Quotation SET QStatus = 'WAIT_PO',
      SubmitDate = DATEADD(DAY, -60, CAST(GETDATE() AS DATE)), DueDate = DATEADD(DAY, -10, CAST(GETDATE() AS DATE)) WHERE QNNo = @N`);
    r = await SALE('/api/quotation/expire', { nos: [qe] });
    ok(r.status === 200 && !r.body.closed.length && r.body.skipped.length === 1, 'Sale ปิดใบของคนอื่นไม่ได้ (ข้าม)', r.body);
    r = await call('/api/quotation/expire', { nos: [qe] });
    const st = (await p.request().input('N', sql.NVarChar(30), qe).query('SELECT QStatus, LostReasonCode FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0];
    ok(r.status === 200 && r.body.closed.includes(qe) && st.QStatus === 'LOST' && st.LostReasonCode === 'EXPIRED', 'ผู้จัดการปิดใบหมดอายุเป็นไม่ได้งาน เหตุผล EXPIRED', { r: r.body, st });
    r = await call('/api/quotation/expire', { nos: [qa] });
    ok(r.status === 200 && !r.body.closed.length, 'ใบที่ยังไม่หมดอายุไม่ถูกปิด', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.stack);
  } finally {
    try {
      if (limitCid) await p.request().input('C', sql.VarChar(20), limitCid).input('L', sql.Decimal(18, 2), oldLimit).query('UPDATE dbo.Cus_Party SET CreditLimit = @L WHERE CustomerNo = @C');
      const newQN = (await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo).filter(n => !oldQN.has(n));
      const list = JSON.stringify(newQN);
      const files = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query(
        'SELECT StoredPath FROM dbo.Qt_QuotationFile WHERE QNNo IN (SELECT value FROM OPENJSON(@L))')).recordset;
      for (const f of files) { try { fs.unlinkSync(path.join(STORE, f.StoredPath)); } catch (_) { /* ไม่มีไฟล์ */ } }
      await p.request().input('L', sql.NVarChar(sql.MAX), list).query(
        'DELETE dbo.Qt_QuoteApprovalStep WHERE ApprovalId IN (SELECT ApprovalId FROM dbo.Qt_QuoteApproval WHERE QNNo IN (SELECT value FROM OPENJSON(@L)))');
      const qnTables = (await p.request().query(`
        SELECT t.name FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
        WHERE c.name = 'QNNo' AND t.name NOT IN ('Qt_Quotation','tblFormNo') AND t.name NOT LIKE 'stg[_]%' AND t.name NOT LIKE 'zz[_]%'`)).recordset.map(r => r.name);
      for (const t of qnTables) await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`DELETE dbo.${t} WHERE QNNo IN (SELECT value FROM OPENJSON(@L))`);
      await p.request().input('L', sql.NVarChar(sql.MAX), list).query('DELETE dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))');
      const left = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query('SELECT n = COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))')).recordset[0].n;
      ok(left === 0, `ลบใบทดสอบ ${newQN.length} ใบ และคืนวงเงินแล้ว`, left);
    } catch (e) { ok(false, 'ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
