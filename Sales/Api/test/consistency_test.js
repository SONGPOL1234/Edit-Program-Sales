require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : ความสอดคล้องข้ามโมดูล
   1 สิทธิ์หน้าสต็อก (รับเข้าตรงต้องมีเหตุผล)   2 Invoice สินค้าจาก CalLAB ตัดสต็อก ไม่ซ้ำกับการตัดขายด้วยมือ
   3 เกินกำหนดนิยามเดียว (v_Ac_OpenInvoice) ทุกหน้า   4 Sale เห็นเฉพาะของตัวเองที่ server (ใบเสนอราคา Recall สถานะงาน)
   5 รับเงินอบรมเข้ารายได้และเงินเข้า ต้นทุนอบรมจริงในแดชบอร์ดการเงิน   + ใบสินค้าที่อยู่ใน St_ItemTrack แล้วไม่นับลูกหนี้ซ้ำ
   ข้อมูลที่สร้างหรือแก้ชั่วคราวถูกลบ / คืนค่าเดิมตอนจบ
   รัน : npm run test:consistency     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const USER = 'ทดสอบสอดคล้อง';
const SKU = 'SKU-CON-' + Date.now().toString(36).toUpperCase().slice(-5);

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent(USER) };
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...H(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const rowsOf = d => d.rows.map(r => Object.fromEntries(d.fields.map((f, i) => [f, r[i]])));

(async () => {
  const p = await pool();
  let pid = null, stockFrom, reg = null, prdInv = null, alias = null;
  try {
    const { MY_CUST, saleKey } = require('../modules/crm/scope');
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const mineSet = new Set((await p.request().input('Me', sql.NVarChar(100), saleKey(me)).query(`SELECT CustomerNo FROM ${MY_CUST} x`)).recordset.map(x => String(x.CustomerNo).trim()));
    const own = (cid, ...sales) => mineSet.has(String(cid || '').trim()) || sales.some(s => saleKey(s) === saleKey(me));

    console.log('1 สิทธิ์หน้าสต็อก');
    for (const [path, roles, want] of [['product/receive', 'SALE', 403], ['product/issue', 'SALE', 403], ['product/adjust', 'SALE', 403],
      ['product/product', 'SALE', 403], ['product/product', 'ACCOUNT', 403], ['product/category', 'STAFF', 403], ['product/gp', 'SALE', 400]]) {
      const r = await post(path, {}, roles);
      ok(r.status === want, `${roles} POST /api/${path} ได้ ${want}`, r.status);
    }
    let r = await post('product/product', { sku: SKU, name: 'สินค้าทดสอบสอดคล้อง', categoryId: 0, price: 100, rop: 0, cycle: 0, unit: 'ชิ้น' }, 'STAFF');
    pid = r.body.id;
    ok(r.status === 200 && pid, 'เจ้าหน้าที่เพิ่มสินค้าได้', r.body);
    r = await post('product/receive', { id: pid, qty: 10, cost: 50 }, 'STAFF');
    ok(r.status === 400, 'รับเข้าตรงไม่มีเหตุผล ไม่รับ', r.body);
    r = await post('product/receive', { id: pid, qty: 10, cost: 50, note: 'ยอดยกมา' }, 'STAFF');
    ok(r.status === 200, 'รับเข้าตรงพร้อมเหตุผลได้', r.body);

    console.log('2 Invoice สินค้าจาก CalLAB ตัดสต็อก');
    const line = (await p.request().query(`SELECT TOP 1 Description, Model = ISNULL(Model, N'') FROM dbo.v_CL_ProductSaleLine
      WHERE InvoiceNo IS NOT NULL AND InvoiceDate IS NOT NULL AND CustomerID IS NOT NULL`)).recordset[0];
    if (!line) ok(true, 'ไม่มี Invoice สินค้าจาก CalLAB ในฐานนี้ ข้าม');
    else {
      alias = line;
      const want = (await p.request().input('D', sql.NVarChar(150), line.Description).input('M', sql.NVarChar(100), line.Model).query(`
        SELECT Qty = SUM(Qty), Inv = MIN(InvoiceNo), n = COUNT(*) FROM dbo.v_CL_ProductSaleLine
        WHERE Description = @D AND ISNULL(Model, N'') = @M AND InvoiceNo IS NOT NULL AND InvoiceDate IS NOT NULL AND CustomerID IS NOT NULL`)).recordset[0];
      stockFrom = (await p.request().query('SELECT StockFrom = CONVERT(CHAR(10), StockFrom, 23) FROM dbo.Pd_PurchaseSetting WHERE Id = 1')).recordset[0].StockFrom;
      await p.request().input('Id', sql.Int, pid).input('D', sql.NVarChar(150), line.Description).input('M', sql.NVarChar(100), line.Model).query(`
        DELETE dbo.Pd_ProductAlias WHERE Description = @D AND Model = @M;
        INSERT dbo.Pd_ProductAlias (ProductId, Description, Model) VALUES (@Id, @D, @M);
        UPDATE dbo.Pd_PurchaseSetting SET StockFrom = '2000-01-01' WHERE Id = 1;
        EXEC dbo.sp_Pd_SyncSalesFromCalLAB;`);
      const st = async () => (await p.request().input('Id', sql.Int, pid).query(`SELECT OnHand, Moves = (SELECT COUNT(*) FROM dbo.Pd_StockMove WHERE ProductId = @Id AND MoveType = 'IS'),
        Lines = (SELECT COUNT(*) FROM dbo.Pd_SaleLine WHERE ProductId = @Id) FROM dbo.Pd_Product WHERE ProductId = @Id`)).recordset[0];
      let s1 = await st();
      ok(Number(s1.OnHand) === 10 - Number(want.Qty) && s1.Moves === want.n && s1.Lines === want.n, `ซิงก์ Invoice ${want.n} ใบ ตัดสต็อก ${want.Qty}`, { s1, want });
      await p.request().query('EXEC dbo.sp_Pd_SyncSalesFromCalLAB');
      const s2 = await st();
      ok(Number(s2.OnHand) === Number(s1.OnHand) && s2.Lines === s1.Lines, 'ซิงก์ซ้ำไม่ตัดซ้ำ', s2);
      const cid = (await p.request().query('SELECT TOP 1 CustomerNo FROM dbo.Cus_Party ORDER BY CustomerNo')).recordset[0].CustomerNo;
      r = await post('product/issue', { id: pid, qty: 1, price: 100, invoice: want.Inv, customer: cid }, 'STAFF');
      ok(r.status === 400, 'ตัดขายด้วยมือซ้ำกับใบที่ซิงก์แล้ว ไม่รับ', r.body);
      await p.request().input('F', sql.Date, stockFrom).query('UPDATE dbo.Pd_PurchaseSetting SET StockFrom = @F WHERE Id = 1');
      stockFrom = undefined;
    }

    console.log('+ ใบสินค้าที่อยู่ใน St_ItemTrack ไม่นับลูกหนี้ซ้ำ');
    prdInv = (await p.request().query('SELECT TOP 1 InvoiceNo FROM dbo.St_ItemTrack WHERE NULLIF(InvoiceNo, N\'\') IS NOT NULL ORDER BY InvoiceNo')).recordset[0].InvoiceNo;
    await p.request().input('I', sql.VarChar(30), prdInv).input('Id', sql.Int, pid).query(`
      INSERT dbo.Pd_SaleLine (InvoiceNo, InvoiceDate, QuotationNo, CustomerId, SaleName, ProductId, Qty, UnitPrice, UnitCostAtSale)
      VALUES (@I, CAST(GETDATE() AS DATE), NULL, 'X', N'ทดสอบ', @Id, 1, 100, 50);`);
    const dup = (await p.request().input('I', sql.NVarChar(30), prdInv).query(`SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @I AND Biz = 'PRD'`)).recordset[0].n;
    const acc = rowsOf((await get('account/data', 'ACCOUNT')).body).filter(x => x.InvoiceNo === prdInv);
    ok(dup === 0 && acc.every(x => x.Biz !== 'PRD'), 'ไม่มีแถว PRD ซ้ำกับใบ CAL ทั้งวิวและหน้าลูกหนี้', { dup, acc: acc.map(x => x.Biz) });

    console.log('3 เกินกำหนดนิยามเดียว');
    const acRows = rowsOf((await get('account/data', 'ACCOUNT')).body);
    const view = new Map((await p.request().query('SELECT InvoiceNo, Biz, IsOver FROM dbo.v_Ac_OpenInvoice')).recordset.map(x => [x.Biz + '|' + x.InvoiceNo, x.IsOver]));
    const bad = acRows.filter(x => x.Status !== 'PAID' && (x.Over === '1') !== (view.get(x.Biz + '|' + x.InvoiceNo) === 1));
    ok(acRows.length && bad.length === 0, 'หน้าลูกหนี้ / แดชบอร์ดใช้ IsOver จาก v_Ac_OpenInvoice', bad.slice(0, 3));
    const over = acRows.filter(x => x.Status !== 'PAID' && x.Over === '1').length;
    const viewOver = [...view.values()].filter(v => v === 1).length;
    ok(over === viewOver, 'จำนวนใบเกินกำหนดเท่ากับหน้าทวงหนี้', { over, viewOver });
    const stRows = rowsOf((await get('status/data', 'GM')).body);
    const overInv = new Set((await p.request().query("SELECT InvoiceNo FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1 AND Biz = 'CAL'")).recordset.map(x => x.InvoiceNo));
    const badSt = stRows.filter(x => !!x.WaitPay !== (!x.TaxInvoiceNo && overInv.has(x.InvoiceNo)));
    ok(stRows.length && badSt.length === 0, 'หน้าสถานะงาน "รอชำระ" ใช้นิยามเดียวกัน', badSt.slice(0, 2));

    console.log('4 Sale เห็นเฉพาะของตัวเองที่ server');
    const qa = (await get('quotation/data', 'GM')).body, qs = (await get('quotation/data', 'SALE')).body;
    const qCount = d => (d.q || []).length;
    ok(qCount(qs) > 0 && qCount(qs) < qCount(qa), 'Sale ได้ใบเสนอราคาน้อยกว่าผู้จัดการ', { sale: qCount(qs), gm: qCount(qa) });
    const other = (await p.request().input('Me', sql.NVarChar(100), saleKey(me)).query(`
      SELECT TOP 1 q.QNNo FROM dbo.Qt_Quotation q
      WHERE q.CustomerID NOT IN ${MY_CUST}
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ControlBy, N'')), N' ', N''), N'.', N'') <> @Me
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ReferSaleName, N'')), N' ', N''), N'.', N'') <> @Me`)).recordset[0];
    r = await get('quotation/doc?no=' + encodeURIComponent(other.QNNo), 'SALE');
    ok(r.status === 403, 'Sale เปิดใบของลูกค้าคนอื่นไม่ได้', r.status);
    r = await get('quotation/doc?no=' + encodeURIComponent(other.QNNo), 'GM');
    ok(r.status === 200, 'ผู้จัดการเปิดได้', r.status);
    const ra = rowsOf((await get('recall/data', 'GM')).body), rs = rowsOf((await get('recall/data', 'SALE')).body);
    ok(rs.every(x => own(x.CustomerID, x.SaleName)) && rs.length === ra.filter(x => own(x.CustomerID, x.SaleName)).length && rs.length < ra.length,
      'Recall : Sale เห็นเฉพาะเครื่องของลูกค้าตัวเองครบ', { sale: rs.length, all: ra.length });
    const sa = rowsOf((await get('status/data', 'GM')).body), ss = rowsOf((await get('status/data', 'SALE')).body);
    ok(ss.every(x => own(x.CustomerID, x.ControlBy)) && ss.length === sa.filter(x => own(x.CustomerID, x.ControlBy)).length && ss.length < sa.length,
      'สถานะงาน : Sale เห็นเฉพาะของลูกค้าตัวเองครบ', { sale: ss.length, all: sa.length });

    console.log('5 อบรมในรายได้ เงินเข้า และต้นทุน');
    reg = (await p.request().query(`SELECT TOP 1 g.RegId, g.PayStatus, g.PaidDate, g.ReceiptNo, g.Amount FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE c.Status <> 'CANCEL' AND ISNULL(g.Amount, 0) > 0 ORDER BY g.RegId`)).recordset[0];
    const month = today.slice(0, 7);
    const inc = async () => ((await get('finance/income-report', 'ACCOUNT')).body.rows.find(x => x.id === month) || { training: 0 }).training;
    const inc2 = async () => ((await get('account/income', 'ACCOUNT')).body.months.find(x => x.month === month) || { training: 0 }).training;
    const b1 = await inc(), b2 = await inc2();
    await p.request().input('Id', sql.Int, reg.RegId).query(`UPDATE dbo.Tr_Registration SET PayStatus = 'PAID', PaidDate = CAST(GETDATE() AS DATE), ReceiptNo = 'RC-CON-TEST' WHERE RegId = @Id`);
    const a1 = await inc(), a2 = await inc2();
    const amt = Number(reg.Amount);
    ok(Math.round((a1 - b1) * 100) === Math.round(amt * 100) && Math.round((a2 - b2) * 100) === Math.round(amt * 100), 'รับเงินอบรมเข้ารายได้เดือนนี้ (2 รายงาน)', { b1, a1, b2, a2, amt });
    const cf = (await get('finance/cash-flow', 'ACCOUNT')).body.rows.find(x => x.id === month);
    ok(cf && cf.inflow >= amt, 'เงินเข้ารายเดือนรวมค่าอบรม', cf);
    const rc = (await get('account/collect', 'ACCOUNT')).body.receipts.find(x => x.rv === 'RC-CON-TEST');
    ok(rc && rc.biz === 'TRN' && rc.amount === amt, 'ใบเสร็จอบรมอยู่ในรายการรับชำระ', rc);
    const tr = (await get('account/board', 'ACCOUNT')).body.training;
    const want = (await p.request().query(`SELECT Cost = ISNULL(SUM(f.TotalCost), 0), Rev = ISNULL(SUM(s.Revenue), 0) FROM dbo.Tr_Class c
      JOIN dbo.v_Tr_ClassSummary s ON s.ClassNo = c.ClassNo JOIN dbo.v_Tr_ClassFinance f ON f.ClassNo = c.ClassNo WHERE c.Status <> 'CANCEL'`)).recordset[0];
    ok(tr && Math.round(tr.cost) === Math.round(Number(want.Cost)) && Math.round(tr.gp) === Math.round(Number(want.Rev) - Number(want.Cost)), 'กำไรอบรมในแดชบอร์ดหักต้นทุนรุ่นจริง', { tr, want });
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.stack);
  } finally {
    try {
      if (reg) await p.request().input('Id', sql.Int, reg.RegId).input('S', sql.VarChar(10), reg.PayStatus).input('D', sql.Date, reg.PaidDate).input('R', sql.NVarChar(50), reg.ReceiptNo)
        .query('UPDATE dbo.Tr_Registration SET PayStatus = @S, PaidDate = @D, ReceiptNo = @R WHERE RegId = @Id');
      if (stockFrom !== undefined) await p.request().input('F', sql.Date, stockFrom).query('UPDATE dbo.Pd_PurchaseSetting SET StockFrom = @F WHERE Id = 1');
      await p.request().input('K', sql.VarChar(20), SKU).query(`
        DELETE a FROM dbo.Pd_ProductAlias a JOIN dbo.Pd_Product x ON x.ProductId = a.ProductId WHERE x.Sku = @K;
        DELETE s FROM dbo.Pd_SaleLine s JOIN dbo.Pd_Product x ON x.ProductId = s.ProductId WHERE x.Sku = @K;
        DELETE m FROM dbo.Pd_StockMove m JOIN dbo.Pd_Product x ON x.ProductId = m.ProductId WHERE x.Sku = @K;
        DELETE dbo.Pd_Product WHERE Sku = @K;`);
      const left = (await p.request().input('K', sql.VarChar(20), SKU).query('SELECT n = COUNT(*) FROM dbo.Pd_Product WHERE Sku = @K')).recordset[0].n;
      ok(left === 0, 'ลบข้อมูลทดสอบและคืนค่าเดิมแล้ว', left);
    } catch (e) { ok(false, 'ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
