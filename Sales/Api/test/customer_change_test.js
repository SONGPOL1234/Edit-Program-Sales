require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : ลูกค้าเปลี่ยนชื่อ ที่อยู่ นิติบุคคล (Customer_Change.sql + customer.js + crm.js)
   ประวัติชื่อ / ที่อยู่ + เหตุผล · ค้นด้วยชื่อเดิม · ใบร่างเปลี่ยนชื่อตาม · สิทธิ์เปลี่ยนนิติบุคคล
   เปลี่ยนนิติบุคคล หนี้คงไว้ (KEEP) / โอน (TRANSFER) · รวมลูกค้าย้ายใบขายสินค้า · CalLAB ย้ายที่อยู่แล้ว sync ตาม
   ข้อมูลที่สร้างถูกลบตอนจบ  เฉพาะฐาน TestKit
   รัน : npm run test:customer-change     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const crypto = require('crypto');
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const TAG = 'ทดสอบเปลี่ยนนิติบุคคล';
const RUN = crypto.randomBytes(3).toString('hex');
const INV = 'ZZCC-' + RUN.toUpperCase();
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const enc = encodeURIComponent;
async function call(p, body, roles = 'GM') {
  const h = { 'X-User': enc('ผู้ทดสอบเปลี่ยนนิติบุคคล ' + roles), 'X-Roles': roles };
  const r = await fetch(BASE + '/api/' + p, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const newCust = async (name, extra = {}) => {
  const r = await call('customer/save', Object.assign({ name: `${TAG} ${name} ${RUN}`, type: 'USER', legal: 'C', confirmDup: true }, extra));
  if (!r.body.cid) throw new Error('สร้างลูกค้าไม่ได้ ' + JSON.stringify(r.body));
  return r.body.cid;
};

async function cleanup(p) {
  await p.request().input('T', sql.NVarChar(100), '%' + TAG + '%').input('I', sql.VarChar(30), 'ZZCC-%').query(`
    DECLARE @p TABLE (PartyID INT, No VARCHAR(20));
    INSERT @p SELECT PartyID, CustomerNo FROM dbo.Cus_Party WHERE LegacyCustomerID IS NULL AND (AccountName LIKE @T OR Note LIKE @T);
    DECLARE @q TABLE (No NVARCHAR(30));
    INSERT @q SELECT QNNo FROM dbo.Qt_Quotation WHERE CustomerID IN (SELECT No FROM @p) OR CustomerName LIKE @T;
    DELETE dbo.Qt_QuoteApprovalStep WHERE ApprovalId IN (SELECT ApprovalId FROM dbo.Qt_QuoteApproval WHERE QNNo IN (SELECT No FROM @q));
    DECLARE @s NVARCHAR(MAX) = (SELECT STRING_AGG(CONVERT(NVARCHAR(MAX), N'DELETE dbo.' + QUOTENAME(t.name) + N' WHERE QNNo IN (SELECT No FROM #q);'), N' ')
      FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
      WHERE c.name = 'QNNo' AND t.name NOT IN ('Qt_Quotation','tblFormNo') AND t.name NOT LIKE 'stg[_]%' AND t.name NOT LIKE 'zz[_]%');
    SELECT No INTO #q FROM @q;
    EXEC sys.sp_executesql @s;
    DELETE dbo.Qt_Quotation WHERE QNNo IN (SELECT No FROM @q);
    DROP TABLE #q;
    DELETE dbo.Pd_SaleLine WHERE InvoiceNo LIKE @I;
    DELETE dbo.Pd_Product WHERE Sku LIKE @I;
    DELETE dbo.Cus_Succession WHERE FromNo IN (SELECT No FROM @p) OR IntoNo IN (SELECT No FROM @p);
    DELETE dbo.Cus_Request WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_GroupSale WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_DataReview WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_AgentLink WHERE AgentID IN (SELECT PartyID FROM @p) OR EndUserID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Contact WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Unit WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Address WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_PartyHist WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_StatusHist WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_MergeLog WHERE FromNo IN (SELECT No FROM @p) OR IntoNo IN (SELECT No FROM @p);
    DELETE dbo.Cus_Party WHERE PartyID IN (SELECT PartyID FROM @p);`);
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }
  await cleanup(p);
  const prod = (await p.request().input('K', sql.VarChar(30), INV).input('N', sql.NVarChar(200), TAG).query(`
    INSERT dbo.Pd_Product (Sku, ProductName, CategoryId) OUTPUT inserted.ProductId
    VALUES (@K, @N, (SELECT TOP 1 CategoryId FROM dbo.Pd_Category ORDER BY CategoryId))`)).recordset[0].ProductId;
  const invoice = (no, cid, amt) => p.request().input('N', sql.VarChar(30), no).input('C', sql.VarChar(20), cid).input('P', sql.Int, prod).input('A', sql.Decimal(18, 2), amt)
    .query(`INSERT dbo.Pd_SaleLine (InvoiceNo, InvoiceDate, CustomerId, SaleName, ProductId, Qty, UnitPrice, UnitCostAtSale)
            VALUES (@N, CAST(GETDATE() AS DATE), @C, N'${TAG}', @P, 1, @A, 0)`);
  const quote = async (cid, st) => {
    const r = await call('quotation/save', { custId: cid, custName: `${TAG} ${RUN}`, amount: 1000, type: 'Product', st: 'DRAFT' });
    if (!r.body.no) throw new Error('สร้างใบไม่ได้ ' + JSON.stringify(r.body));
    if (st !== 'DRAFT') await p.request().input('N', sql.NVarChar(30), r.body.no).input('S', sql.VarChar(20), st).query('UPDATE dbo.Qt_Quotation SET QStatus = @S WHERE QNNo = @N');
    return r.body.no;
  };
  const qCust = async no => (await p.request().input('N', sql.NVarChar(30), no).query('SELECT CustomerID, CustomerName FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0];
  try {
    console.log('1 เปลี่ยนชื่อ / ที่อยู่ เก็บประวัติ');
    const A = await newCust('เดิม');
    const oldName = `${TAG} เดิม ${RUN}`, newName = `${TAG} ชื่อใหม่ ${RUN}`;
    const qDraft = await quote(A, 'DRAFT');
    await p.request().input('N', sql.NVarChar(30), qDraft).input('X', sql.NVarChar(200), oldName).query('UPDATE dbo.Qt_Quotation SET CustomerName = @X WHERE QNNo = @N');
    let r = await call('customer/save', { cid: A, name: newName, type: 'USER', reason: 'จดทะเบียนเปลี่ยนชื่อ' });
    ok(r.status === 200, 'บันทึกชื่อใหม่ได้', r.body);
    let g = (await call('customer/get?cid=' + A)).body;
    const hn = (g.history || []).find(h => h.kind === 'NAME');
    ok(hn && hn.old === oldName && hn.now === newName && hn.reason === 'จดทะเบียนเปลี่ยนชื่อ', 'ประวัติชื่อเก็บชื่อเดิม ชื่อใหม่ และเหตุผล', g.history);
    ok((await qCust(qDraft)).CustomerName === newName, 'ใบเสนอราคาร่างเปลี่ยนชื่อลูกค้าตาม');
    const ctx = (await p.request().query("SELECT R = CONVERT(NVARCHAR(300), SESSION_CONTEXT(N'cus_reason'))")).recordset[0].R;
    ok(ctx == null, 'ล้างเหตุผลใน session หลังบันทึก');
    const L = (await call('customer/list')).body.rows.find(x => x.cid === A);
    ok(L && (L.former || '').includes(oldName), 'รายการลูกค้ามีชื่อเดิมให้ค้น', L);
    r = await call('customer/address', { cid: A, type: 'BILL', text: '1 ถนนเดิม', province: 'กรุงเทพฯ', postCode: '10100' });
    r = await call('customer/address', { cid: A, type: 'BILL', text: '99 ถนนใหม่', province: 'นนทบุรี', postCode: '11000', reason: 'ย้ายสำนักงาน' });
    ok(r.status === 200, 'บันทึกที่อยู่ใหม่ได้', r.body);
    g = (await call('customer/get?cid=' + A)).body;
    const ha = g.history.filter(h => h.kind === 'ADDRESS');
    ok(ha.length === 1 && ha[0].old.includes('ถนนเดิม') && ha[0].now.includes('ถนนใหม่') && ha[0].reason === 'ย้ายสำนักงาน', 'ประวัติที่อยู่ : เก็บเฉพาะการเปลี่ยน (ที่อยู่แรกไม่นับ)', ha);
    const tl = (await call('crm/timeline?cid=' + A)).body;
    ok(JSON.stringify(tl).includes('ถนนใหม่'), 'ไทม์ไลน์ลูกค้า 360 มีการเปลี่ยนที่อยู่', JSON.stringify(tl).slice(0, 300));

    console.log('2 สิทธิ์เปลี่ยนนิติบุคคล');
    for (const roles of ['SALE', 'STAFF']) {
      r = await call('customer/succeed', { from: A, into: A, eff: '2026-01-01', reason: 'x', debt: 'KEEP' }, roles);
      ok(r.status === 403, `${roles} เปลี่ยนนิติบุคคลไม่ได้ (403)`, r.status);
    }
    ok((await call('customer/lookups', undefined, 'ACCOUNT')).body.canSucceed === true, 'บัญชีเห็นปุ่มเปลี่ยนนิติบุคคล');
    ok((await call('customer/lookups', undefined, 'SALE')).body.canSucceed === false, 'Sale ไม่เห็นปุ่มเปลี่ยนนิติบุคคล');

    console.log('3 เปลี่ยนนิติบุคคล หนี้คงไว้ที่รหัสเดิม (KEEP)');
    const B = await newCust('บริษัทใหม่', { tax: '' });
    await p.request().input('C', sql.VarChar(20), B).query('UPDATE dbo.Cus_Party SET CreditLimit = 6000 WHERE CustomerNo = @C');
    await invoice(INV + '-K', A, 5000);
    const qWait = await quote(A, 'WAIT_PO'), qJob = await quote(A, 'JOB_RECEIVED');
    r = await call('customer/succeed', { from: A, into: A, eff: '2026-01-01', reason: 'x', debt: 'KEEP' }, 'ACCOUNT');
    ok(r.status === 400, 'เปลี่ยนเป็นรหัสเดียวกันไม่ได้', r);
    r = await call('customer/succeed', { from: A, into: B, eff: '2026-01-01', reason: '', debt: 'KEEP' }, 'ACCOUNT');
    ok(r.status === 400, 'ไม่ใส่เหตุผลไม่ได้', r);
    r = await call('customer/succeed', { from: A, into: B, eff: '2026-01-01', reason: 'แปลงสภาพเป็นบริษัทจำกัด', debt: 'KEEP' }, 'ACCOUNT');
    ok(r.status === 200 && r.body.openAr === 5000, 'เปลี่ยนนิติบุคคลได้ และคืนหนี้ค้างรหัสเดิม', r.body);
    ok((r.body.moved || []).some(m => m.n === 2), 'ย้ายใบร่าง + รอ PO 2 ใบ', r.body.moved);
    ok((await qCust(qDraft)).CustomerID === B && (await qCust(qWait)).CustomerID === B, 'ใบร่าง / รอ PO ย้ายไปรหัสใหม่');
    ok((await qCust(qJob)).CustomerID === A, 'ใบที่เป็นงานแล้วอยู่ที่รหัสเดิม');
    const pa = (await p.request().input('C', sql.VarChar(20), A).query('SELECT IsActive FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
    ok(!pa.IsActive, 'ปิดรหัสเดิม');
    r = await call('customer/succeed', { from: A, into: B, eff: '2026-01-01', reason: 'ซ้ำ', debt: 'KEEP' }, 'ACCOUNT');
    ok(r.status === 400, 'เปลี่ยนรหัสเดิมซ้ำไม่ได้', r);
    r = await call('quotation/save', { custId: A, custName: 'x', amount: 100, type: 'Product', st: 'DRAFT' });
    ok(r.status === 400 && /เปลี่ยนเป็น/.test(r.body.error), 'เปิดใบใหม่ที่รหัสเดิมไม่ได้ ให้ใช้รหัสใหม่', r);
    const c360 = (await call('crm/customer?cid=' + B)).body;
    ok(c360.customer && c360.customer.prevAr === 5000, 'ลูกค้า 360 รหัสใหม่แสดงหนี้รหัสเดิม', c360.customer && c360.customer.prevAr);
    ok((c360.prevInvoices || []).some(x => x.no === INV + '-K' && !x.transferred), 'ลูกค้า 360 รายการใบค้างรหัสเดิม (คงไว้)', c360.prevInvoices);
    ok((c360.succession || []).some(s => s.dir === 'IN' && s.from === A), 'ลูกค้า 360 รหัสใหม่แสดงว่ารับช่วงจากรหัสเดิม', c360.succession);
    let e = null;
    try { await p.request().input('C', sql.VarChar(20), B).query("EXEC dbo.sp_Cus_AssertCredit @CustomerNo = @C, @Extra = 2000, @Action = N'ทดสอบ'"); } catch (x) { e = x; }
    ok(e && e.number === 50411, 'วงเงินรหัสใหม่นับหนี้ที่คงไว้ที่รหัสเดิม (5,000 + 2,000 > 6,000)', e && e.message);
    g = (await call('customer/get?cid=' + A)).body;
    ok(g.succession.some(s => s.dir === 'OUT' && s.into === B && s.debt === 'KEEP'), 'ทะเบียนรหัสเดิมแสดงว่าเปลี่ยนเป็นรหัสใหม่');
    const LA = (await call('customer/list')).body.rows;
    ok(!LA.some(x => x.cid === A), 'รายการลูกค้าใช้งานอยู่ไม่แสดงรหัสเดิม');
    ok(((await call('customer/list?inactive=1')).body.rows.find(x => x.cid === A) || {}).succeededBy === B, 'รายการรวมที่ปิดแสดง "เปลี่ยนเป็น" รหัสใหม่');

    console.log('4 เปลี่ยนนิติบุคคล โอนหนี้ (TRANSFER)');
    const C = await newCust('หจก', { tax: '' }), D = await newCust('บจก', { tax: '' });
    await invoice(INV + '-T', C, 3000);
    r = await call('customer/succeed', { from: C, into: D, eff: '2026-02-01', reason: 'ควบรวมกิจการ มีหนังสือรับภาระหนี้', debt: 'TRANSFER' }, 'ACCOUNT');
    ok(r.status === 200, 'เปลี่ยนนิติบุคคลแบบโอนหนี้ได้', r.body);
    const v = (await p.request().input('N', sql.NVarChar(30), INV + '-T').query('SELECT CustomerID, OrigCustomerID FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0];
    ok(v && v.CustomerID === D && v.OrigCustomerID === C, 'ใบค้างลูกหนี้เป็นรหัสใหม่ รหัสบนใบยังเป็นรหัสเดิม', v);
    const ad = (await call('account/data', undefined, 'ACCOUNT')).body;
    const iNo = ad.fields.indexOf('InvoiceNo'), iC = ad.fields.indexOf('CustomerID');
    const row = ad.rows.find(x => x[iNo] === INV + '-T');
    ok(row && row[iC] === D, 'หน้าการเงินแสดงลูกหนี้รหัสใหม่', row);
    const d360 = (await call('crm/customer?cid=' + D)).body;
    ok(!d360.customer.prevAr && (d360.prevInvoices || []).some(x => x.no === INV + '-T' && x.transferred), 'ลูกค้า 360 : หนี้ที่โอนมาไม่นับซ้ำเป็นหนี้รหัสเดิม', d360.prevInvoices);

    console.log('5 รวมลูกค้าย้ายใบขายสินค้า');
    const E = await newCust('ซ้ำ', { tax: '' }), F = await newCust('ตัวจริง', { tax: '' });
    await invoice(INV + '-M', E, 100);
    r = await call('customer/merge', { from: E, into: F });
    ok(r.status === 200, 'รวมลูกค้าได้', r.body);
    const m = (await p.request().input('N', sql.VarChar(30), INV + '-M').query('SELECT CustomerId FROM dbo.Pd_SaleLine WHERE InvoiceNo = @N')).recordset[0];
    ok(m && m.CustomerId === F, 'ใบขายสินค้าย้ายไปรหัสปลายทาง', m);

    console.log('6 ลูกค้า CalLAB ย้ายที่อยู่ : sync แล้วเก็บประวัติ');
    /* sync ทั้งชุดทับข้อมูลลูกค้า CalLAB ทุกราย : ทดสอบในทรานแซกชันแล้วย้อนกลับ ไม่กระทบข้อมูลอื่น */
    const legacy = (await p.request().query(`SELECT TOP 1 c.CustomerID, p.PartyID, Bill = a.AddressText FROM dbo.Customer c
      JOIN dbo.Cus_Party p ON p.LegacyCustomerID = c.CustomerID JOIN dbo.Cus_Address a ON a.PartyID = p.PartyID AND a.AddrType = 'BILL'
      WHERE LEN(a.AddressText) < 400 ORDER BY c.CustomerID`)).recordset[0];
    if (!legacy) ok(false, 'ไม่มีลูกค้า CalLAB ที่มีที่อยู่ออกบิลให้ทดสอบ');
    else {
      const moved = legacy.Bill + ' (' + TAG + ' ' + RUN + ')';
      const s = await p.request().input('I', sql.VarChar(20), legacy.CustomerID).input('A', sql.NVarChar(500), moved)
        .input('P', sql.Int, legacy.PartyID).input('T', sql.NVarChar(100), '%' + RUN + '%').query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
        UPDATE dbo.Customer SET AddressAccount = @A WHERE CustomerID = @I;
        EXEC dbo.sp_Cus_SyncFromCalLAB;
        SELECT AddressText FROM dbo.Cus_Address WHERE PartyID = @P AND AddrType = 'BILL';
        SELECT ChangedBy, OldValue FROM dbo.Cus_PartyHist WHERE PartyID = @P AND Kind = 'ADDRESS' AND NewValue LIKE @T;
        ROLLBACK;`);
      const a = s.recordsets[s.recordsets.length - 2][0], h = s.recordsets[s.recordsets.length - 1];
      ok(a && a.AddressText === moved, 'sync อัปเดตที่อยู่ออกบิลตาม CalLAB', a);
      ok(h.length >= 1 && h.every(x => x.ChangedBy === 'CalLAB'), 'ประวัติที่อยู่เดิม บันทึกว่าเปลี่ยนจาก CalLAB', h);
    }
  } catch (err) {
    fail++; console.log('  FAIL ข้อผิดพลาด', err.message);
  } finally {
    try {
      await cleanup(p);
    } catch (err) { fail++; console.log('  FAIL ล้างข้อมูลทดสอบ', err.message); }
  }
  console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
  process.exit(fail ? 1 : 0);
})();
