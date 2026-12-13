require('./_auth');
/* Phase 4 : Customer Portal · Online Approval · QR Tracking · CSAT
   รัน : npm run test:phase4   (ต้อง npm start และติดตั้งขั้น 43 Quotation_Portal.sql แล้ว) */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000');
const API = BASE + '/api/';
const { pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
async function get(path, roles) {
  const r = await fetch(API + path, {
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบเฟส4 ' + roles), 'X-Roles': roles } : {},
  });
  const ct = r.headers.get('content-type') || '';
  const body = ct.includes('json') ? await r.json().catch(() => ({})) : await r.text();
  return { status: r.status, body, ct };
}
async function post(path, body, roles) {
  const r = await fetch(API + path, {
    method: 'POST',
    headers: Object.assign(
      { 'Content-Type': 'application/json' },
      roles ? { 'X-User': encodeURIComponent('ทดสอบเฟส4 ' + roles), 'X-Roles': roles } : {},
    ),
    body: JSON.stringify(body || {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function rawGet(path) {
  const r = await fetch(BASE + path, { headers: { 'X-No-Auth': '1' }, redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') };
}

(async () => {
  const p = await pool();
  try {
    const schema = (await p.request().query(`
      SELECT Link = OBJECT_ID('dbo.Cust_PortalLink','U'),
             Accept = OBJECT_ID('dbo.Qt_CustomerAccept','U'),
             Sp = OBJECT_ID('dbo.sp_Cust_PortalLink','P')`)).recordset[0];
    if (!schema.Link || !schema.Accept || !schema.Sp) {
      console.error('ยังไม่ได้ติดตั้ง Phase 4 · รัน npm run db:apply -- Quotation_Portal.sql ก่อน');
      process.exitCode = 2;
      return;
    }

    console.log('Public pages');
    ok((await rawGet('/portal/quote.html')).status === 200, 'เปิด /portal/quote.html โดยไม่ login');
    ok((await rawGet('/portal/track.html')).status === 200, 'เปิด /portal/track.html โดยไม่ login');
    ok((await rawGet('/portal/csat.html')).status === 200, 'เปิด /portal/csat.html โดยไม่ login');

    const sample = (await p.request().query(`
      SELECT TOP 1 q = QNNo, cid = CustomerID
      FROM dbo.Qt_Quotation
      WHERE QStatus NOT IN ('LOST','CANCELLED') AND QNNo IS NOT NULL
      ORDER BY COALESCE(InquiryDate, SubmitDate, CAST(CreatedAt AS DATE)) DESC`)).recordset[0];
    if (!sample) {
      ok(true, 'ข้าม portal (ไม่มีใบทดสอบ)');
    } else {
      console.log('Staff portal-link');
      let r = await post('crm/portal-link', { qn: sample.q, purpose: 'QUOTE', days: 7 }, 'SALE,ADMIN');
      ok(r.status === 200 && r.body.ok && r.body.token && r.body.href, 'สร้างลิงก์ QUOTE ได้', r.body);
      const token = r.body.token;
      const track = await post('crm/portal-link', { qn: sample.q, purpose: 'TRACK', days: 7 }, 'SALE,ADMIN');
      ok(track.status === 200 && track.body.token, 'สร้างลิงก์ TRACK ได้', track.body);
      const csat = await post('crm/portal-link', { qn: sample.q, purpose: 'CSAT', days: 7 }, 'SALE,ADMIN');
      ok(csat.status === 200 && csat.body.token, 'สร้างลิงก์ CSAT ได้', csat.body);

      r = await get('crm/portal-links?qn=' + encodeURIComponent(sample.q), 'SALE,ADMIN');
      ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.some(x => x.token === token), 'รายการลิงก์ของใบ', r.body);

      console.log('Public portal APIs');
      r = await get('portal/view?token=' + encodeURIComponent(token));
      ok(r.status === 200 && r.body.purpose === 'QUOTE' && r.body.qn === sample.q, 'ดูเมตาลิงก์โดยไม่ login', r.body);

      r = await get('portal/quote?token=' + encodeURIComponent(token));
      ok(r.status === 200 && r.body.quote && r.body.quote.no === sample.q, 'ดูใบผ่าน portal', r.body.quote && r.body.quote.no);

      r = await post('portal/accept', { token, note: 'ทดสอบเฟส4' });
      ok(r.status === 200 && r.body.ok && r.body.quote && r.body.quote.accepted, 'ลูกค้าอนุมัติใบได้', r.body);

      r = await post('portal/accept', { token, note: 'ซ้ำ' });
      ok(r.status === 200 && r.body.ok && r.body.already, 'อนุมัติซ้ำไม่พัง', r.body);

      r = await get('portal/track?token=' + encodeURIComponent(track.body.token));
      ok(r.status === 200 && r.body.job && Array.isArray(r.body.job.steps), 'ติดตามงานผ่าน portal', r.body.job && r.body.job.steps && r.body.job.steps.length);

      r = await get('portal/qr?token=' + encodeURIComponent(token));
      ok(r.status === 200 && String(r.ct).includes('svg') && String(r.body).includes('<svg'), 'ได้ QR SVG', r.ct);

      r = await get('portal/csat?token=' + encodeURIComponent(csat.body.token));
      ok(r.status === 200 && r.body.purpose === 'CSAT', 'โหลดแบบประเมินได้', r.body);

      r = await post('portal/csat', {
        token: csat.body.token, overall: 5, sales: 5, nps: 9, comment: 'ทดสอบเฟส4',
      });
      ok(r.status === 200 && r.body.ok, 'ส่ง CSAT ผ่าน portal ได้', r.body);

      r = await get('portal/quote?token=00000000000000000000000000000000');
      ok(r.status === 400 || r.status === 404 || (r.body && r.body.error), 'token ปลอมถูกปฏิเสธ', r.body);
    }
  } finally {
    await p.close();
  }
  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
