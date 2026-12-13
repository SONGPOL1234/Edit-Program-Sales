require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : สิทธิ์โมดูลอบรม (Sale เห็นเฉพาะลูกค้าตัวเอง ไม่เห็นต้นทุน) และการวางบิล / รับเงินอบรมที่เข้าลูกหนี้ (v_Ac_OpenInvoice Biz TRN)
   ใช้การลงทะเบียนที่อบรมจบแล้วแต่ยังไม่วางบิล 1 รายการ แล้วคืนค่าเดิมตอนจบ บันทึกการทวงที่สร้างถูกลบ (CreatedBy ขึ้นต้น "ทดสอบอบรม")
   รัน : npm run test:training-access     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent('ทดสอบอบรม ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent('ทดสอบอบรม') };
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...H(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));
const TEST_NO = 'TTRN-' + Date.now().toString(36).toUpperCase();

(async () => {
  const p = await pool();
  let reg = null;
  try {
    console.log('สิทธิ์บันทึก');
    for (const [path, body, roles, want] of [
      ['training/course', {}, 'SALE', 403], ['training/course', {}, 'ACCOUNT', 403], ['training/course', {}, 'STAFF', 400],
      ['training/class-cost', {}, 'SALE', 403], ['training/certificates', {}, 'SALE', 403],
      ['training/pay', {}, 'STAFF', 403], ['training/pay', {}, 'SALE', 403], ['training/pay', {}, 'ACCOUNT', 400],
      ['training/target', {}, 'STAFF', 403], ['training/target', {}, 'ACCOUNT', 403],
      ['training/register', {}, 'ACCOUNT', 403], ['training/register', {}, 'SALE', 400],
    ]) {
      const r = await post(path, body, roles);
      ok(r.status === want, `${roles} POST /api/${path} ได้ ${want}`, r);
    }
    let r = await get('training/targets?year=2026', 'SALE');
    ok(r.status === 403, 'Sale ดูเป้าทีมไม่ได้', r.status);
    r = await get('training/targets?year=2026', 'SALES_MGR');
    ok(r.status === 200, 'ผู้จัดการดูเป้าทีมได้', r.status);

    console.log('Sale เห็นเฉพาะลูกค้าตัวเอง ไม่เห็นต้นทุน');
    const all = (await get('training/data', 'GM')).body;
    const sale = (await get('training/data', 'SALE')).body;
    ok(all.seeAll === true && sale.seeAll === false, 'seeAll ตามบทบาท', { all: all.seeAll, sale: sale.seeAll });
    ok(all.classes.some(c => c.cost != null) && sale.classes.every(c => c.cost == null && c.profit == null && c.costTrainer == null && c.breakEven == null), 'ต้นทุน กำไร ค่าวิทยากรของรุ่นไม่ส่งให้ Sale');
    ok(sale.trainers.every(t => t.fee == null), 'ค่าตอบแทนวิทยากรไม่ส่งให้ Sale');
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const { MY_CUST } = require('../routes/scope');
    const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
    const mine = new Set((await p.request().input('Me', sql.NVarChar(100), key(me)).query(`SELECT CustomerNo FROM ${MY_CUST} x`)).recordset.map(x => String(x.CustomerNo).trim()));
    ok(sale.regs.every(g => mine.has(g.cid) || key(g.refer) === key(me)), 'การลงทะเบียนเป็นของลูกค้าตัวเองหรือตัวเองส่งต่อ', sale.regs.map(g => g.cid));
    ok(sale.regs.length === all.regs.filter(g => mine.has(g.cid) || key(g.refer) === key(me)).length, 'ไม่ขาดรายการของตัวเอง', { sale: sale.regs.length });
    ok(sale.leads.every(l => mine.has(l.cid)), 'ลูกค้าเป้าหมายเฉพาะลูกค้าตัวเอง');
    const other = all.regs.find(g => !mine.has(g.cid) && key(g.refer) !== key(me));
    if (other) {
      r = await post('training/register', { classNo: other.classNo, customer: other.cid, names: [{ name: 'ทดสอบ' }] }, 'SALE');
      ok(r.status === 403, 'Sale ลงทะเบียนให้ลูกค้าคนอื่นไม่ได้ (403)', r);
    }

    console.log('วางบิลอบรมเข้าลูกหนี้');
    reg = (await p.request().query(`
      SELECT TOP 1 g.RegId, g.CustomerId, g.Amount, g.PayStatus, g.InvoiceNo, g.InvoiceDate, g.PaidDate, g.ReceiptNo, g.BilledBy
      FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      WHERE c.Status = 'DONE' AND ISNULL(g.PayStatus, '') = '' ORDER BY g.RegId`)).recordset[0];
    if (!reg) throw new Error('ไม่มีการลงทะเบียนที่จบแล้วและยังไม่วางบิลให้ทดสอบ');
    const calNo = (await p.request().query(`SELECT TOP 1 InvoiceNo FROM dbo.St_ItemTrack WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), '') IS NOT NULL`)).recordset[0];
    const inv0 = plus(-45);
    const bad = async (body, name) => { const x = await post('training/pay', { id: reg.RegId, status: 'INV', invoice: TEST_NO, invoiceDate: inv0, ...body }, 'ACCOUNT'); ok(x.status === 400, name, x); };
    await bad({ invoice: '' }, 'วางบิลต้องมีเลขใบแจ้งหนี้');
    await bad({ invoiceDate: '' }, 'วางบิลต้องมีวันที่ใบแจ้งหนี้');
    await bad({ invoiceDate: plus(2) }, 'วันที่ใบแจ้งหนี้ในอนาคตไม่ได้');
    await bad({ status: 'XX' }, 'สถานะที่ไม่มีไม่ได้');
    if (calNo) await bad({ invoice: calNo.InvoiceNo.trim() }, 'เลขซ้ำกับใบสอบเทียบไม่ได้');
    await bad({ id: 999999999 }, 'ไม่พบการลงทะเบียน');

    r = await post('training/pay', { id: reg.RegId, status: 'INV', invoice: TEST_NO, invoiceDate: inv0 }, 'ACCOUNT');
    ok(r.status === 200, 'บัญชีวางบิลได้', r);
    const v = (await p.request().input('No', sql.NVarChar(30), TEST_NO).query(`SELECT Biz, CustomerID, Amount, IsOver, DaysOver, Due = CONVERT(CHAR(10), Due, 23) FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @No`)).recordset[0];
    ok(v && v.Biz === 'TRN' && v.CustomerID.trim() === reg.CustomerId.trim() && Number(v.Amount) === Number(reg.Amount), 'ใบอบรมอยู่ในลูกหนี้ค้างชำระ (Biz TRN)', v);
    r = await get('training/data', 'ACCOUNT');
    const u = r.body.unpaid.find(x => x.id === reg.RegId);
    ok(u && u.pay === 'INV' && u.invoice === TEST_NO && u.openNo === TEST_NO && u.due === v.Due && u.over === !!v.IsOver, 'หน้าอบรม : ค้างชำระแสดงเลขใบ ครบกำหนด เกินกำหนด', u);
    r = await get('account/data', 'ACCOUNT');
    const F = r.body.fields, row = (r.body.rows || []).map(x => Object.fromEntries(F.map((f, i) => [f, x[i]]))).find(x => x.InvoiceNo === TEST_NO);
    ok(row && row.Biz === 'TRN' && row.Status === 'OPEN' && row.InvoiceDate === inv0, 'หน้าบัญชี : ใบอบรมอยู่ในรายการใบแจ้งหนี้', row);
    ok((r.body.lines || []).some(l => l[0] === TEST_NO && l[4] === 'TRN'), 'หน้าบัญชี : มีรายการย่อยของใบอบรม');
    r = await post('collect/log', { invoice: TEST_NO, date: plus(0), channel: 'PHONE', result: 'PROMISE', promise: plus(3) }, 'ACCOUNT');
    ok(r.status === 200, 'บันทึกการทวงใบอบรมได้', r);
    r = await get('training/data', 'ACCOUNT');
    ok((r.body.unpaid.find(x => x.id === reg.RegId) || {}).promise === plus(3), 'หน้าอบรมเห็นวันนัดจ่ายจากการทวง');

    await (async () => { const x = await post('training/pay', { id: reg.RegId, status: 'PAID', paidDate: plus(-50) }, 'ACCOUNT'); ok(x.status === 400, 'วันรับเงินก่อนวันที่ใบแจ้งหนี้ไม่ได้', x); })();
    await (async () => { const x = await post('training/pay', { id: reg.RegId, status: 'PAID' }, 'ACCOUNT'); ok(x.status === 400, 'รับเงินต้องมีวันรับเงิน', x); })();
    r = await post('training/pay', { id: reg.RegId, status: 'PAID', paidDate: plus(-1), receipt: 'RTEST-1' }, 'ACCOUNT');
    ok(r.status === 200, 'รับเงินได้ (เลขใบแจ้งหนี้คงเดิม)', r);
    const g = (await p.request().input('Id', sql.Int, reg.RegId).query(`SELECT PayStatus, InvoiceNo, ReceiptNo, PaidDate = CONVERT(CHAR(10), PaidDate, 23) FROM dbo.Tr_Registration WHERE RegId = @Id`)).recordset[0];
    ok(g.PayStatus === 'PAID' && g.InvoiceNo === TEST_NO && g.ReceiptNo === 'RTEST-1' && g.PaidDate === plus(-1), 'บันทึกเลขใบเสร็จและวันรับเงิน', g);
    const left = (await p.request().input('No', sql.NVarChar(30), TEST_NO).query(`SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @No`)).recordset[0].n;
    ok(left === 0, 'รับเงินแล้วใบออกจากลูกหนี้ค้างชำระ', left);
    r = await get('account/data', 'ACCOUNT');
    const paid = (r.body.rows || []).map(x => Object.fromEntries(F.map((f, i) => [f, x[i]]))).find(x => x.InvoiceNo === TEST_NO);
    ok(paid && paid.Status === 'PAID' && paid.TaxInvoiceNo === 'RTEST-1', 'หน้าบัญชี : ใบอบรมเป็นรับชำระแล้ว', paid);
    r = await post('training/pay', { id: reg.RegId, status: '' }, 'ACCOUNT');
    ok(r.status === 400, 'ล้างใบที่รับเงินแล้วต้องมีเหตุผล', r);
    r = await post('training/pay', { id: reg.RegId, status: '', reason: 'ทดสอบล้าง' }, 'ACCOUNT');
    ok(r.status === 400, 'ถอยจากรับเงินแล้วต้องเป็นผู้จัดการ', r);
    r = await post('training/pay', { id: reg.RegId, status: '', reason: 'ทดสอบล้าง' }, 'SALES_MGR');
    const z = (await p.request().input('Id', sql.Int, reg.RegId).query(`SELECT PayStatus, InvoiceNo, PaidDate FROM dbo.Tr_Registration WHERE RegId = @Id`)).recordset[0];
    ok(r.status === 200 && !z.PayStatus && z.InvoiceNo == null && z.PaidDate == null, 'ยังไม่วางบิล = ล้างข้อมูลบิล', z);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    if (reg) await p.request().input('Id', sql.NVarChar(30), String(reg.RegId)).query(`DELETE dbo.Tr_EditHist WHERE Tbl = 'BILL' AND RowId = @Id AND ChangedBy LIKE N'ทดสอบอบรม%'`).catch(e => console.log('ลบประวัติไม่ได้', e.message));
    await p.request().query(`DELETE dbo.Ac_CollectLog WHERE CreatedBy LIKE N'ทดสอบอบรม%'`).catch(e => console.log('ลบบันทึกการทวงไม่ได้', e.message));
    if (reg) await p.request().input('Id', sql.Int, reg.RegId).input('St', sql.VarChar(10), reg.PayStatus).input('No', sql.VarChar(30), reg.InvoiceNo)
      .input('IvD', sql.Date, reg.InvoiceDate).input('PD', sql.Date, reg.PaidDate).input('Rc', sql.NVarChar(30), reg.ReceiptNo).input('By', sql.NVarChar(100), reg.BilledBy)
      .query(`UPDATE dbo.Tr_Registration SET PayStatus = @St, InvoiceNo = @No, InvoiceDate = @IvD, PaidDate = @PD, ReceiptNo = @Rc, BilledBy = @By WHERE RegId = @Id`)
      .catch(e => console.log('คืนค่าการลงทะเบียนไม่ได้', e.message));
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
