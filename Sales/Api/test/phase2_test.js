require('./_auth');
/* Phase 2 : Job Tracking 360° · Global Search · Smart Task (คะแนนความสำคัญใน my-work)
   อ่านอย่างเดียว + ตรวจโครงสร้างตอบกลับ  รัน : npm run test:phase2 */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const { pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
async function get(path, roles) {
  const r = await fetch(BASE + path, {
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบเฟส2 ' + roles), 'X-Roles': roles } : {},
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  try {
    console.log('Smart Task · งานของฉัน');
    let r = await get('crm/my-work');
    ok(r.status === 200 && Array.isArray(r.body.due) && Array.isArray(r.body.rows), 'ได้ due และ rows', r.body);
    ok((r.body.due || []).every(x => typeof x.pri === 'number'), 'งานวันนี้มีคะแนนความสำคัญ', (r.body.due || [])[0]);
    ok((r.body.rows || []).every(x => typeof x.pri === 'number'), 'ใบที่ยังเปิดมีคะแนนความสำคัญ', (r.body.rows || [])[0]);
    const dueOk = !(r.body.due || []).length || r.body.due.every((x, i) => !i || r.body.due[i - 1].pri >= x.pri);
    ok(dueOk, 'งานวันนี้เรียงคะแนนจากมากไปน้อย');

    console.log('Global Search');
    r = await get('crm/search?q=ab');
    ok(r.status === 200 && Array.isArray(r.body.groups), 'ค้นหาสั้นได้โครง groups', r.body);
    const sample = (await p.request().query(`
      SELECT TOP 1 q = QNNo FROM dbo.Qt_Quotation WHERE QNNo IS NOT NULL
      ORDER BY COALESCE(InquiryDate, SubmitDate, CAST(CreatedAt AS DATE)) DESC`)).recordset[0];
    if (sample) {
      r = await get('crm/search?q=' + encodeURIComponent(sample.q.slice(0, 6)));
      ok(r.status === 200 && (r.body.groups || []).some(g => g.kind === 'QUOTE' && g.rows.some(x => String(x.key).includes(sample.q.slice(0, 4)))),
        'ค้นหาด้วยต้น QN เจอใบเสนอราคา', { q: sample.q, body: r.body });
    } else ok(true, 'ข้ามค้นหา QN (ไม่มีใบในฐาน)');

    console.log('Job Tracking 360°');
    r = await get('crm/job-track?q=x');
    ok(r.status === 200 && Array.isArray(r.body.jobs) && Array.isArray(r.body.matches), 'คีย์สั้นได้โครงว่าง', r.body);
    if (sample) {
      r = await get('crm/job-track?q=' + encodeURIComponent(sample.q));
      const hit = (r.body.jobs || []).find(j => j.qn === sample.q);
      ok(r.status === 200 && hit && Array.isArray(hit.timeline),
        'ค้นหา QN ได้งานและไทม์ไลน์', hit || r.body);
      ok((r.body.jobs || []).every(j => j.href && j.qn), 'แต่ละงานมีลิงก์เปิดใบ');
    } else ok(true, 'ข้ามติดตาม QN (ไม่มีใบในฐาน)');

    r = await get('crm/job-track?q=' + encodeURIComponent('__no_such_job_zz__'));
    ok(r.status === 200 && r.body.jobs.length === 0, 'ค้นไม่เจอคืน jobs ว่าง');

    console.log('ขอบเขต Sale');
    r = await get('crm/search?q=QN', 'SALE');
    ok(r.status === 200 && Array.isArray(r.body.groups), 'Sale ค้นหาได้', r.status);
    r = await get('crm/job-track?q=QN', 'SALE');
    ok(r.status === 200 && Array.isArray(r.body.jobs), 'Sale เปิดติดตามงานได้', r.status);
  } finally {
    await p.close();
  }
  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
