require('./_auth');
/* Phase 3 : Document Center · Stock Reservation · Profit · Workflow
   รัน : npm run test:phase3 */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const { pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
async function get(path, roles) {
  const r = await fetch(BASE + path, {
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบเฟส3 ' + roles), 'X-Roles': roles } : {},
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body) {
  const r = await fetch(BASE + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  try {
    console.log('Document Center');
    let r = await get('crm/docs?q=ab');
    ok(r.status === 200 && Array.isArray(r.body.folders), 'ค้นหาเอกสารได้โครง folders', r.body);
    const sample = (await p.request().query(`
      SELECT TOP 1 q = QNNo FROM dbo.Qt_Quotation WHERE QNNo IS NOT NULL
      ORDER BY COALESCE(InquiryDate, SubmitDate, CAST(CreatedAt AS DATE)) DESC`)).recordset[0];
    if (sample) {
      r = await get('crm/docs?q=' + encodeURIComponent(sample.q));
      ok(r.status === 200 && r.body.folders.some(f => f.qn === sample.q && Array.isArray(f.docs)),
        'ค้นหา QN ได้โฟลเดอร์เอกสาร', r.body.folders[0]);
    } else ok(true, 'ข้าม docs QN');

    console.log('Stock Reservation');
    r = await get('product/reserves');
    ok(r.status === 200 && Array.isArray(r.body.rows) && Array.isArray(r.body.products), 'ได้รายการจอง', r.body);
    r = await post('product/reserve-sync', {});
    ok(r.status === 200 && r.body.ok && typeof r.body.updated === 'number', 'ซิงก์ยอดจองได้', r.body);

    console.log('Profit estimate vs actual');
    r = await get('account/profit');
    ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.summary, 'ได้รายงานกำไร', r.body.summary);
    ok(r.body.rows.every(x => 'estGP' in x && 'hasActual' in x), 'แต่ละแถวมีประมาณการและธงต้นทุนจริง');

    console.log('Workflow');
    r = await get('crm/workflow');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'อ่านเหตุการณ์ workflow ได้', r.body);
  } finally {
    await p.close();
  }
  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
