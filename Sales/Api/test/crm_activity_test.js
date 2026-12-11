require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบบันทึกการติดต่อลูกค้ากลาง (/api/crm/activity, Crm_Activity.sql)
   ขอบเขต Sale · ตรวจข้อมูลเข้า · นัดขึ้น My Work แล้วปิดเมื่อบันทึกผล · ไทม์ไลน์ · ยกเลิกได้เฉพาะของตัวเอง · นับใน KPI ACTIVITY
   เขียนข้อมูลจริงที่ Subject ขึ้นต้น zz_act_test แล้วลบทิ้งตอนจบ
   รัน : npm run test:crm-activity     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'zz_act_test';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const hdr = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบติดต่อ ' + roles), 'X-Roles': roles });
async function get(path, roles, who) {
  const r = await fetch(BASE + path, { headers: hdr(roles, who) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles, who) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(roles, who) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = dt => new Date(dt.getTime() - dt.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const TODAY = iso(new Date());
const plus = n => { const x = new Date(); x.setDate(x.getDate() + n); return iso(x); };
const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');

async function kpiActivity(p, sale) {
  const from = TODAY.slice(0, 8) + '01';
  const r = await p.request().input('F', from).input('T', TODAY).input('S', sale)
    .query('EXEC dbo.sp_Kpi_Actual @From = @F, @To = @T, @SaleName = @S');
  const row = (r.recordset || []).find(x => x.KpiCode === 'ACTIVITY' && key(x.SaleName) === key(sale));
  return row ? Number(row.ActualValue) : 0;
}

(async () => {
  const p = await pool();
  try {
    await p.request().query(`DELETE dbo.Crm_Activity WHERE Subject LIKE '${TAG}%'`);
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const mine = (await get('crm/customers', 'SALE')).body.rows || [];
    const all = (await get('crm/customers', 'SALES_MGR')).body.rows || [];
    const myCid = mine[0] && mine[0].cid;
    const other = (all.find(x => !mine.some(m => m.cid === x.cid)) || {}).cid;
    if (!myCid) { console.log('ไม่มีลูกค้าของ Sale ทดสอบ ข้ามการทดสอบ'); return; }
    const otherQn = (await p.request().input('C', myCid).query(
      "SELECT TOP 1 QNNo FROM dbo.Qt_Quotation WHERE CustomerID <> @C AND CustomerID IS NOT NULL")).recordset[0];
    const kpi0 = await kpiActivity(p, me);

    console.log('ขอบเขต (' + me + ' · ลูกค้า ' + myCid + ')');
    if (other) {
      let r = await get('crm/activity?cid=' + encodeURIComponent(other), 'SALE');
      ok(r.status === 403, 'Sale เปิดบันทึกของลูกค้าคนอื่นไม่ได้ (403)', r.status);
      r = await post('crm/activity', { cid: other, kind: 'CALL', subject: TAG + ' other' }, 'SALE');
      ok(r.status === 403, 'Sale บันทึกให้ลูกค้าคนอื่นไม่ได้ (403)', r);
    }

    console.log('ตรวจข้อมูลเข้า');
    let r = await post('crm/activity', { cid: myCid, kind: 'FAX', subject: TAG }, 'SALE');
    ok(r.status === 400, 'ช่องทางไม่ถูกต้อง (400)', r);
    r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: '' }, 'SALE');
    ok(r.status === 400, 'ไม่มีเรื่องที่คุย (400)', r);
    r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: TAG, date: plus(1) }, 'SALE');
    ok(r.status === 400, 'วันที่ติดต่อในอนาคต (400)', r);
    r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: TAG, date: TODAY, next: plus(-1) }, 'SALE');
    ok(r.status === 400, 'นัดก่อนวันที่ติดต่อ (400)', r);
    if (otherQn) {
      r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: TAG, qn: otherQn.QNNo }, 'SALE');
      ok(r.status === 400, 'ใบเสนอราคาของลูกค้าอื่น (400)', r);
    }

    console.log('บันทึก → My Work → ปิดนัด');
    r = await post('crm/activity', { cid: myCid, kind: 'VISIT', contact: 'คุณทดสอบติดต่อ', subject: TAG + ' first', detail: 'd', next: TODAY, nextAction: TAG + ' call back' }, 'SALE');
    ok(r.status === 200 && r.body.id > 0, 'Sale บันทึกการติดต่อลูกค้าของตัวเองได้', r);
    const id1 = r.body.id;
    const row1 = (await p.request().input('I', id1).query('SELECT SaleName, CreatedBy FROM dbo.Crm_Activity WHERE ActivityID = @I')).recordset[0] || {};
    ok(key(row1.SaleName) === key(me) && row1.CreatedBy === 'ทดสอบติดต่อ SALE', 'ชื่อ Sale / ผู้บันทึกมาจากการเข้าระบบ', row1);

    r = await get('crm/my-work', 'SALE');
    const due = (r.body.due || []).find(x => x.kind === 'ACTIVITY' && x.act === id1);
    ok(!!due && due.title === myCid && due.why.startsWith(TAG + ' call back'), 'นัดที่ถึงกำหนดขึ้น "วันนี้ต้องทำ"', due || (r.body.due || []).filter(x => x.kind === 'ACTIVITY'));

    r = await get('crm/activity?cid=' + encodeURIComponent(myCid), 'SALE');
    ok(r.status === 200 && r.body.rows.some(x => x.id === id1 && x.canVoid) && Array.isArray(r.body.contacts), 'อ่านประวัติการติดต่อของลูกค้าได้', r.status);

    r = await get('crm/timeline?kind=ACTIVITY&cid=' + encodeURIComponent(myCid), 'SALE');
    ok(r.status === 200 && r.body.rows.some(x => x.title.includes(TAG + ' first')), 'ไทม์ไลน์ลูกค้ามีบันทึกการติดต่อ', r.body.rows && r.body.rows.slice(0, 2));

    r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: TAG + ' second', closeId: id1 }, 'SALE');
    ok(r.status === 200, 'บันทึกผลต่อจากนัดเดิม', r);
    const id2 = r.body.id;
    const done = (await p.request().input('I', id1).query('SELECT DoneAt FROM dbo.Crm_Activity WHERE ActivityID = @I')).recordset[0];
    ok(done && done.DoneAt, 'นัดเดิมปิดแล้ว');
    r = await get('crm/my-work', 'SALE');
    ok(!(r.body.due || []).some(x => x.kind === 'ACTIVITY' && x.act === id1), 'นัดที่ปิดแล้วหายจาก My Work');

    console.log('ยกเลิกรายการ');
    r = await post('crm/activity/void', { id: id2, reason: 'ผิด' }, 'SALE', 'ทดสอบติดต่อ คนอื่น');
    ok(r.status === 400, 'Sale คนอื่นยกเลิกบันทึกของเราไม่ได้ (400)', r);
    r = await post('crm/activity/void', { id: id2 }, 'SALE');
    ok(r.status === 400, 'ยกเลิกต้องมีเหตุผล (400)', r);
    r = await post('crm/activity/void', { id: id2, reason: 'ทดสอบ' }, 'SALE');
    ok(r.status === 200, 'ผู้บันทึกยกเลิกของตัวเองได้', r);

    console.log('KPI ACTIVITY');
    /* Kpi_Rules.sql : นับเฉพาะบันทึกที่ไม่ถูกยกเลิก และมีผู้ติดต่อหรือใบเสนอราคา */
    r = await post('crm/activity', { cid: myCid, kind: 'CALL', subject: TAG + ' no contact' }, 'SALE');
    ok(r.status === 200, 'บันทึกที่ไม่มีผู้ติดต่อบันทึกได้', r);
    const kpi1 = await kpiActivity(p, me);
    ok(kpi1 === kpi0 + 1, 'นับเฉพาะบันทึกที่ไม่ถูกยกเลิกและมีผู้ติดต่อ (+1)', { before: kpi0, after: kpi1 });
  } catch (e) {
    fail++; console.log('  FAIL', e.message);
  } finally {
    await p.request().query(`DELETE dbo.Crm_Activity WHERE Subject LIKE '${TAG}%'`);
    console.log(`\nผ่าน ${pass} · ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
