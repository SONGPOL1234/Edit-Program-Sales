require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบแดชบอร์ดใบเสนอราคา (/api/quotation/dashboard) และวันยืนราคาในงานของฉัน (/api/crm/my-work)
   อ่านอย่างเดียว ไม่แก้ข้อมูล  ตัวเลขเทียบกับที่นับจากฐานเอง
   รัน : npm run test:dashboard     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
async function call(path, roles) {
  const r = await fetch(BASE + path, { headers: roles ? { 'X-User': encodeURIComponent('ทดสอบแดชบอร์ด ' + roles), 'X-Roles': roles } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');

(async () => {
  const p = await pool();
  try {
    console.log('แดชบอร์ดใบเสนอราคา');
    let r = await call('quotation/dashboard');
    const D = r.body;
    ok(r.status === 200 && Array.isArray(D.byStatus) && Array.isArray(D.monthly) && Array.isArray(D.bySale) && D.pending && Array.isArray(D.top),
      'ได้ข้อมูลครบทุกส่วน', D);
    ok(D.seeAll === true && Array.isArray(D.sales) && D.sales.length > 0, 'ผู้จัดการเห็นทุกคน และมีรายชื่อ Sale ให้เลือก', { seeAll: D.seeAll, n: (D.sales || []).length });
    ok(D.top.length <= 10 && D.top.every((x, i) => i === 0 || D.top[i - 1].amount >= x.amount), 'ใบรอ PO มูลค่าสูงสุดไม่เกิน 10 ใบ เรียงจากมากไปน้อย', D.top.map(x => x.amount));
    ok(D.monthly.length <= 12 && D.monthly.every(m => m.ym >= D.from.slice(0, 7)), 'รายเดือนอยู่ในช่วง 12 เดือน', { from: D.from, ym: D.monthly.map(m => m.ym) });

    /* ตัวเลขวันยืนราคาและใบรอ PO เทียบกับที่นับจากฐานเอง */
    const x = (await p.request().query(`
      DECLARE @t DATE = CAST(GETDATE() AS DATE);
      SELECT OpenN = SUM(CASE WHEN QStatus IN ('WAIT_PO','PARTIAL_PO') THEN 1 ELSE 0 END),
             Expired = SUM(CASE WHEN QStatus IN ('WAIT_PO','PARTIAL_PO') AND COALESCE(DueDate, DATEADD(DAY, 30, SubmitDate)) < @t THEN 1 ELSE 0 END),
             Soon = SUM(CASE WHEN QStatus IN ('WAIT_PO','PARTIAL_PO') AND COALESCE(DueDate, DATEADD(DAY, 30, SubmitDate)) BETWEEN @t AND DATEADD(DAY, 7, @t) THEN 1 ELSE 0 END),
             Drafts = SUM(CASE WHEN QStatus = 'DRAFT' THEN 1 ELSE 0 END)
      FROM dbo.v_Qt_QuotationList`)).recordset[0];
    ok(D.pending.open === x.OpenN - x.Expired && D.pending.drafts === x.Drafts, 'จำนวนใบรอ PO (ไม่นับใบหมดอายุ) และใบร่างตรงกับฐาน', { api: D.pending, db: x });
    ok(Array.isArray(D.byType) && D.byType.reduce((a, t) => a + t.won, 0) === D.monthly.reduce((a, m) => a + m.won, 0), 'ตามประเภทงานรวมได้งานเท่ากับรายเดือน', D.byType);
    ok(D.pending.expired === x.Expired && D.pending.expSoon === x.Soon, 'ราคาหมดอายุ / ใกล้หมดอายุ ตรงกับฐาน (Due Date หรือวันส่ง + 30 วัน)', { api: D.pending, db: x });
    const wonN = D.byStatus.filter(s => ['PARTIAL', 'PO', 'JOB', 'INV'].includes(s.st)).reduce((a, s) => a + s.n, 0);
    const mWon = D.monthly.reduce((a, m) => a + m.won, 0);
    ok(wonN === mWon, 'ใบได้งานรวมตามสถานะ เท่ากับรวมรายเดือน', { wonN, mWon });

    r = await call('quotation/dashboard?months=100');
    ok(r.status === 200 && r.body.months === 36, 'ช่วงเวลาไม่เกิน 36 เดือน', r.body.months);

    const one = D.bySale.filter(s => s.sale !== '(ไม่ระบุ)').sort((a, b) => b.sent - a.sent)[0];
    if (one) {
      r = await call('quotation/dashboard?sale=' + encodeURIComponent(one.sale));
      ok(r.status === 200 && r.body.bySale.length === 1 && key(r.body.bySale[0].sale) === key(one.sale) && r.body.bySale[0].sent === one.sent,
        'กรอง Sale แล้วเห็นเฉพาะใบของคนนั้น', r.body.bySale);
      ok(r.body.sales.length === D.sales.length, 'กรองแล้วยังมีรายชื่อ Sale ครบให้เลือก', r.body.sales.length);
    }

    /* Sale เห็นเฉพาะใบของตัวเอง แม้ส่ง ?sale= ของคนอื่น */
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0];
    r = await call('quotation/dashboard?sale=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(r.status === 200 && r.body.seeAll === false && key(r.body.sale) === key(me && me.SaleName) && r.body.sales.length === 0
      && r.body.bySale.every(s => key(s.sale) === key(me.SaleName)), 'Sale เห็นเฉพาะใบของตัวเอง', { sale: r.body.sale, bySale: r.body.bySale });

    console.log('วันยืนราคาในงานของฉัน');
    r = await call('crm/my-work');
    const w = r.body.rows || [];
    const waits = w.filter(q => q.st === 'WAIT_PO' || q.st === 'PARTIAL_PO');
    ok(r.status === 200 && waits.every(q => q.valid || !q.due), 'ใบรอ PO มีวันยืนราคา', waits.slice(0, 3));
    ok(w.filter(q => q.st === 'DRAFT').every(q => !q.valid), 'ใบร่างไม่นับวันยืนราคา');
    const exp = (r.body.due || []).filter(d => /^ราคา/.test(d.why));
    const y = (await p.request().query(`
      DECLARE @t DATE = CAST(GETDATE() AS DATE);
      SELECT n = COUNT(*) FROM dbo.Qt_Quotation q
      WHERE q.QStatus IN ('WAIT_PO','PARTIAL_PO') AND COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate)) BETWEEN DATEADD(DAY, -30, @t) AND DATEADD(DAY, 7, @t)`)).recordset[0];
    ok(exp.length === Math.min(y.n, 80) && exp.every(d => d.kind === 'QUOTE'), 'วันนี้ต้องทำ : เตือนราคาใกล้หมดอายุ / หมดอายุไม่เกิน 30 วัน', { api: exp.length, db: y.n });
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
