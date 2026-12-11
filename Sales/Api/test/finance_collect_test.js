require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : สิทธิ์อ่านการเงิน, หนี้เกินกำหนดนิยามเดียว (v_Ac_OpenInvoice) และบันทึกการทวงหนี้ (/api/collect)
   บันทึกการทวงที่สร้างระหว่างทดสอบถูกลบตอนจบ (CreatedBy ขึ้นต้น "ทดสอบทวง")
   รัน : npm run test:finance-collect     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent('ทดสอบทวง ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent('ทดสอบทวง') };
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...H(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));
const r2 = v => Math.round(v * 100) / 100;

(async () => {
  const p = await pool();
  try {
    console.log('สิทธิ์อ่านการเงิน');
    for (const [path, roles, want] of [['account/collect', 'SALE', 403], ['account/board', 'SALE', 403], ['finance/invoices-receivables', 'SALE', 403],
      ['account/collect', 'STAFF', 403], ['account/collect', 'ACCOUNT', 200], ['account/board', 'SALES_MGR', 200], ['finance/invoices-receivables', 'GM', 200], ['account/tax', 'ADMIN', 200]]) {
      const r = await get(path, roles);
      ok(r.status === want, `${roles} เปิด /api/${path} ได้ ${want}`, r.status);
    }

    console.log('หนี้เกินกำหนดนิยามเดียว (วันที่ใบ + เครดิตเทอม)');
    const v = (await p.request().query(`
      SET NOCOUNT ON;
      SELECT n = COUNT(*), OverN = SUM(IsOver), Amt = SUM(Amount), OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END) FROM dbo.v_Ac_OpenInvoice;
      SELECT OverAmt = ISNULL(SUM(o.Amount), 0) FROM dbo.v_Ac_OpenInvoice o JOIN dbo.Cus_Party c ON c.CustomerNo = o.CustomerID WHERE c.IsActive = 1 AND o.IsOver = 1;
      SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1 AND (PromiseDate IS NULL OR PromiseDate <= CAST(GETDATE() AS DATE));`)).recordsets;
    const V = v[0][0];
    let r = await get('account/collect', 'ACCOUNT');
    const C = r.body;
    ok(C.chase.length === Math.min(V.OverN, 300), 'ใบที่ต้องทวง = ใบเกินกำหนดในวิว', { api: C.chase.length, db: V.OverN });
    ok(r2(C.credit.reduce((a, x) => a + x.over, 0)) === r2(V.OverAmt), 'เครดิตลูกค้า : ยอดเกินกำหนดรวมตรงกับวิว', { api: C.credit.reduce((a, x) => a + x.over, 0), db: V.OverAmt });
    r = await get('crm/customers', 'SALES_MGR');
    ok(r2(r.body.rows.reduce((a, x) => a + x.overAr, 0)) === r2(v[1][0].OverAmt), 'ลูกค้า 360 : หนี้เกินกำหนดรวมตรงกับวิว (ไม่ใช่ 30 วันจากวันที่ใบอีกแล้ว)',
      { api: r.body.rows.reduce((a, x) => a + x.overAr, 0), db: v[1][0].OverAmt });
    r = await get('crm/my-work');
    const invDue = (r.body.due || []).filter(x => x.kind === 'INVOICE');
    ok(invDue.length === Math.min(v[2][0].n, 80), 'งานของฉัน : ใบเกินกำหนดที่ยังไม่มีนัดจ่ายในอนาคต', { api: invDue.length, db: v[2][0].n });

    console.log('บันทึกการทวง');
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const inv = (await p.request().query(`
      SELECT o.InvoiceNo, o.CustomerID, o.Amount, o.SaleName, Own = sp.SaleName
      FROM dbo.v_Ac_OpenInvoice o
      LEFT JOIN dbo.Cus_Party c ON c.CustomerNo = o.CustomerID
      LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = c.SaleID
      WHERE o.IsOver = 1 ORDER BY o.Due`)).recordset;
    const mine = inv.find(x => key(x.Own) === key(me));
    const other = inv.find(x => key(x.Own) !== key(me) && key(x.SaleName) !== key(me)
      && !inv.some(y => y.CustomerID === x.CustomerID && (key(y.SaleName) === key(me) || key(y.Own) === key(me))));
    const t0 = plus(0);
    const base = inv[0];
    const bad = async (body, name) => { const x = await post('collect/log', { invoice: base.InvoiceNo, date: t0, channel: 'PHONE', result: 'NOANSWER', ...body }, 'ACCOUNT'); ok(x.status === 400, name, x); };
    await bad({ result: 'PROMISE' }, 'นัดจ่ายต้องมีวันนัด');
    await bad({ result: 'PROMISE', promise: plus(-1) }, 'วันนัดจ่ายก่อนวันที่ติดต่อไม่ได้');
    await bad({ date: plus(1) }, 'วันที่ติดต่อในอนาคตไม่ได้');
    await bad({ result: 'DISPUTE' }, 'ลูกค้าโต้แย้งต้องมีรายละเอียด');
    await bad({ promise: plus(3) }, 'ใส่วันนัดจ่ายกับผลอื่นไม่ได้');
    await bad({ result: 'PROMISE', promise: plus(3), promiseAmt: Number(base.Amount) + 1 }, 'ยอดนัดจ่ายเกินยอดค้างไม่ได้');
    await bad({ channel: 'FAX' }, 'ช่องทางที่ไม่มีไม่ได้');
    await bad({ invoice: 'ไม่มีใบนี้' }, 'ใบที่ไม่ได้ค้างชำระไม่ได้');
    r = await post('collect/log', { invoice: base.InvoiceNo, date: t0, channel: 'PHONE', result: 'NOANSWER' }, 'STAFF');
    ok(r.status === 403, 'เจ้าหน้าที่บันทึกการทวงไม่ได้', r.status);

    r = await post('collect/log', { invoice: base.InvoiceNo, date: t0, channel: 'PHONE', result: 'PROMISE', promise: plus(5), note: 'จะโอนต้นสัปดาห์' }, 'ACCOUNT');
    ok(r.status === 200 && r.body.id > 0, 'บัญชีบันทึก "ลูกค้านัดจ่าย" ได้', r.body);
    r = await get('collect/log?invoice=' + encodeURIComponent(base.InvoiceNo), 'ACCOUNT');
    ok(r.status === 200 && r.body.invoice.promise === plus(5) && r.body.rows[0].result === 'PROMISE' && r.body.rows[0].note === 'จะโอนต้นสัปดาห์', 'ประวัติและวันนัดจ่ายล่าสุด', r.body.invoice);
    r = await get('crm/my-work');
    ok(!(r.body.due || []).some(x => x.kind === 'INVOICE' && x.title === base.InvoiceNo), 'นัดจ่ายแล้ว ใบหายจากงานของฉันจนถึงวันนัด');
    r = await get('account/collect', 'ACCOUNT');
    const row = r.body.chase.find(x => x.invoice === base.InvoiceNo);
    ok(row && row.promise === plus(5) && row.result === 'PROMISE' && row.contacts >= 1, 'ใบที่ต้องทวงแสดงการทวงล่าสุดและวันนัด', row);
    r = await get('crm/timeline?cid=' + encodeURIComponent(base.CustomerID) + '&kind=COLLECT');
    ok(r.status === 200 && r.body.rows.some(x => x.ref === base.InvoiceNo && /นัดจ่าย/.test(x.title)), 'ไทม์ไลน์ลูกค้ามีการทวงหนี้', r.body.rows && r.body.rows[0]);

    console.log('Sale ทวงได้เฉพาะลูกค้าของตัวเอง (' + me + ')');
    if (other) {
      r = await get('collect/log?invoice=' + encodeURIComponent(other.InvoiceNo), 'SALE');
      ok(r.status === 403, 'เปิดใบของลูกค้าคนอื่นไม่ได้ (403)', r.status);
      r = await post('collect/log', { invoice: other.InvoiceNo, date: t0, channel: 'PHONE', result: 'NOANSWER' }, 'SALE');
      ok(r.status === 403, 'บันทึกใบของลูกค้าคนอื่นไม่ได้ (403)', r.status);
    }
    if (mine) {
      r = await post('collect/log', { invoice: mine.InvoiceNo, date: t0, channel: 'LINE', result: 'NOANSWER' }, 'SALE');
      ok(r.status === 200, 'บันทึกใบของลูกค้าตัวเองได้', r.body);
    }
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    await p.request().query(`DELETE dbo.Ac_CollectLog WHERE CreatedBy LIKE N'ทดสอบทวง%'`).catch(e => console.log('ลบข้อมูลทดสอบไม่ได้', e.message));
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
