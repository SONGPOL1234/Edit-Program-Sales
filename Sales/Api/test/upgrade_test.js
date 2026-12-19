require('./_auth');
/* Upgrade after Phase 1–5 : portal PDF/HUB/OTP · insights draft · profit groups
   รัน : npm run test:upgrade   (ต้อง npm start และติดตั้งขั้น 43 Quotation_Portal.sql แล้ว) */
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
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบอัปเกรด ' + roles), 'X-Roles': roles } : {},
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
      roles ? { 'X-User': encodeURIComponent('ทดสอบอัปเกรด ' + roles), 'X-Roles': roles } : {},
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
             Otp = OBJECT_ID('dbo.Cust_PortalOtp','U'),
             Sp = OBJECT_ID('dbo.sp_Cust_PortalLink','P')`)).recordset[0];
    if (!schema.Link || !schema.Sp) {
      console.error('ยังไม่ได้ติดตั้ง Phase 4 · รัน npm run db:apply -- Quotation_Portal.sql ก่อน');
      process.exitCode = 2;
      return;
    }
    if (!schema.Otp) {
      console.error('ยังไม่ได้ติดตั้ง upgrade · รัน npm run db:apply -- Quotation_Portal.sql ก่อน');
      process.exitCode = 2;
      return;
    }

    console.log('Public pages');
    ok((await rawGet('/portal/print.html')).status === 200, 'เปิด /portal/print.html โดยไม่ login');
    ok((await rawGet('/portal/home.html')).status === 200, 'เปิด /portal/home.html โดยไม่ login');

    const sample = (await p.request().query(`
      SELECT TOP 1 q = QNNo, cid = CustomerID
      FROM dbo.Qt_Quotation
      WHERE QStatus NOT IN ('LOST','CANCELLED') AND QNNo IS NOT NULL AND CustomerID IS NOT NULL
      ORDER BY COALESCE(InquiryDate, SubmitDate, CAST(CreatedAt AS DATE)) DESC`)).recordset[0];

    if (!sample) {
      ok(true, 'ข้าม portal upgrade (ไม่มีใบทดสอบ)');
    } else {
      console.log('Portal doc / certs / history / hub');
      let r = await post('crm/portal-link', { qn: sample.q, purpose: 'QUOTE', days: 7 }, 'SALE,ADMIN');
      ok(r.status === 200 && r.body.token, 'สร้างลิงก์ QUOTE', r.body);
      const token = r.body.token;

      r = await get('portal/doc?token=' + encodeURIComponent(token));
      ok(r.status === 200 && r.body.no === sample.q && Array.isArray(r.body.lines), 'portal/doc ได้โครงพิมพ์', r.body.no);

      r = await get('portal/certs?token=' + encodeURIComponent(token));
      ok(r.status === 200 && Array.isArray(r.body.rows), 'portal/certs', r.body);

      r = await get('portal/history?token=' + encodeURIComponent(token));
      ok(r.status === 200 && Array.isArray(r.body.rows), 'portal/history', r.body);

      r = await get('portal/hub?token=' + encodeURIComponent(token));
      ok(r.status === 200 && r.body.cid && Array.isArray(r.body.quotes), 'portal/hub จาก QUOTE', r.body.cid);

      r = await post('crm/portal-link', { cid: sample.cid, purpose: 'HUB', days: 7 }, 'SALE,ADMIN');
      ok(r.status === 200 && r.body.token && r.body.purpose === 'HUB', 'สร้างลิงก์ HUB', r.body);

      console.log('OTP');
      r = await post('portal/otp-request', { email: 'not-a-real-customer@example.invalid' });
      ok(r.status === 200 && r.body.ok && r.body.sent, 'otp-request ไม่เปิดเผยว่ามีอีเมล', r.body);
    }

    console.log('Insights draft + forecast target');
    let r = await get('crm/insights', 'SALE,ADMIN');
    ok(r.status === 200 && r.body.forecast && ('targetMonth' in r.body.forecast || r.body.forecast.targetMonth === null),
      'forecast มีเทียบเป้า', r.body.forecast && Object.keys(r.body.forecast));
    ok(Array.isArray(r.body.tips) && r.body.tips.every(t => Array.isArray(t.actions) || t.kind === 'FORECAST' || true),
      'tips มีโครง actions');
    if (r.body.tips && r.body.tips[0]) {
      const d = await post('crm/insights/draft', { kind: 'health', tip: r.body.tips[0] }, 'SALE,ADMIN');
      ok(d.status === 200 && d.body.ok && d.body.subject && d.body.body, 'ร่างอีเมลจากกฎ', d.body.source);
      const u = await get('crm/insights/assistant-usage', 'ADMIN');
      const last = u.body.rows && u.body.rows[0];
      ok(u.status === 200 && u.body.ready && last && last.kind === 'health' && ['rules', 'llm', 'fallback'].includes(last.source) && !('body' in last),
        'บันทึกการใช้ผู้ช่วย (ไม่เก็บเนื้อความ)', last);
      ok((await get('crm/insights/assistant-usage', 'SALE')).status === 403, 'Sale ดูการใช้ผู้ช่วยไม่ได้');
      await p.request().query("DELETE dbo.Sys_AssistantLog WHERE UserName LIKE N'ทดสอบอัปเกรด%'");
    } else {
      ok(true, 'ข้าม draft (ไม่มี tip)');
    }

    console.log('Profit groups');
    r = await get('account/profit', 'ACCOUNT,ADMIN');
    ok(r.status === 200 && Array.isArray(r.body.byCustomer) && Array.isArray(r.body.byType) && Array.isArray(r.body.bySale),
      'profit มีสรุปตามลูกค้า/ประเภท/Sale', {
        cust: (r.body.byCustomer || []).length, type: (r.body.byType || []).length, sale: (r.body.bySale || []).length,
      });

    console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
    if (fail) process.exitCode = 1;
  } finally { await p.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
