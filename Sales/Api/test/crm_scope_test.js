require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบขอบเขตข้อมูลของ Sale ในโมดูล crm และหน้าแรก crm (/api/crm/board)
   ส่วนใหญ่อ่านอย่างเดียว ยกเว้นบันทึกติดตาม Recall ของตัวเองหนึ่งครั้ง แล้วลบและคืนค่าเดิมตอนจบ  "ลูกค้าของฉัน" เทียบกับที่นับจากฐานเอง
   รัน : npm run test:crm-scope     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
async function call(path, roles) {
  const r = await fetch(BASE + path, { headers: roles ? { 'X-User': encodeURIComponent('ทดสอบขอบเขต ' + roles), 'X-Roles': roles } : {} });
  return { status: r.status, sunset: r.headers.get('sunset') || '', body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent('ทดสอบขอบเขต ' + roles), 'X-Roles': roles }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const key = s =>String(s || '').toLowerCase().replace(/[\s.]+/g, '');

(async () => {
  const p = await pool();
  try {
    /* Sale ของผู้ใช้ทดสอบ = Kpi_SalesPerson คนแรก (ดู test/_auth.js) */
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const K = key(me);
    const src = (await p.request().query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, S1 = s1.SaleName, S2 = s2.SaleName FROM dbo.Cus_Party p
      LEFT JOIN dbo.Kpi_SalesPerson s1 ON s1.SaleID = p.SaleID
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson s2 ON s2.SaleID = gs.SaleID;
      SELECT QNNo, CustomerID, ControlBy, ReferSaleName, QStatus FROM dbo.Qt_Quotation;
      SELECT CustomerID, Owner FROM dbo.Crm_Opportunity WHERE CustomerID IS NOT NULL;
      SELECT CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1;`)).recordsets;
    const mineSet = new Set();
    src[0].forEach(r => { if (key(r.S1) === K || key(r.S2) === K) mineSet.add(String(r.CustomerNo).trim()); });
    src[1].forEach(r => { if (key(r.ControlBy) === K || key(r.ReferSaleName) === K) mineSet.add(String(r.CustomerID || '').trim()); });
    src[2].forEach(r => { if (key(r.Owner) === K) mineSet.add(String(r.CustomerID).trim()); });
    const active = src[3].map(r => String(r.CustomerNo).trim());
    const myActive = active.filter(c => mineSet.has(c));
    const other = active.find(c => !mineSet.has(c));
    const myWait = src[1].filter(r => ['WAIT_PO', 'PARTIAL_PO'].includes(r.QStatus) && (key(r.ControlBy) === K || key(r.ReferSaleName) === K)).length;

    console.log('Sale เห็นเฉพาะลูกค้าของตัวเอง (' + me + ')');
    let r = await call('crm/customers', 'SALE');
    ok(r.status === 200 && r.body.seeAll === false && r.body.rows.every(x => mineSet.has(x.cid)), 'ลูกค้า 360 : ทุกแถวเป็นลูกค้าของฉัน', { n: (r.body.rows || []).length });
    ok(r.body.rows.length === myActive.length, 'ลูกค้า 360 : จำนวนตรงกับที่นับจากฐาน', { api: r.body.rows.length, db: myActive.length });
    if (other) {
      r = await call('crm/customer?cid=' + encodeURIComponent(other), 'SALE');
      ok(r.status === 403, 'เปิดลูกค้า 360 ของคนอื่นไม่ได้ (403)', r);
      r = await call('crm/timeline?cid=' + encodeURIComponent(other), 'SALE');
      ok(r.status === 403, 'ไทม์ไลน์ลูกค้าของคนอื่นไม่ได้ (403)', r.status);
      r = await call('crm/requests?cid=' + encodeURIComponent(other), 'SALE');
      ok(r.status === 403, 'คำขอลูกค้าของคนอื่นไม่ได้ (403)', r.status);
    }
    if (myActive[0]) {
      r = await call('crm/customer?cid=' + encodeURIComponent(myActive[0]), 'SALE');
      ok(r.status === 200 && r.body.customer && r.body.customer.cid === myActive[0], 'เปิดลูกค้า 360 ของตัวเองได้', r.status);
    }
    r = await call('crm/my-work?user=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(r.status === 200 && key(r.body.user) === K, 'งานของฉัน : ส่ง ?user= ของคนอื่นแล้วยังเห็นของตัวเอง', r.body.user);
    r = await call('crm/kpi', 'SALE');
    ok(r.status === 200 && r.body.rows.every(x => key(x.sale) === K), 'KPI ไปป์ไลน์ : เฉพาะใบของตัวเอง', (r.body.rows || []).slice(0, 3));
    r = await call('crm/overview', 'SALE');
    ok(r.status === 200 && r.body.seeAll === false, 'ภาพรวมการขาย : จำกัดตาม Sale', r.body.seeAll);
    r = await call('pipeline/data', 'SALE');
    ok(r.status === 200 && r.body.seeAll === false && r.body.rows.every(x => key(x.owner) === K) && r.body.sales.length === 1, 'ไปป์ไลน์ : เฉพาะดีลของตัวเอง', { n: (r.body.rows || []).length });
    r = await call('crm/quality', 'SALE');
    ok(r.status === 200 && r.body.surveys.every(x => mineSet.has(x.cid)) && r.body.complaints.every(x => mineSet.has(x.cid)), 'ความพึงพอใจ / ข้อร้องเรียน : เฉพาะลูกค้าของฉัน');
    r = await call('crm/agents', 'SALE');
    ok(r.status === 200 && r.body.rows.every(x => mineSet.has(x.userNo) || mineSet.has(x.agentNo)), 'นายหน้า : เฉพาะที่เกี่ยวกับลูกค้าของฉัน');
    r = await call('crm/commission', 'SALE');
    ok(r.status === 403, 'ค่าคอมตัวแทน : Sale ดูไม่ได้ (403)', r.status);
    r = await call('sales/quotations', 'SALE');
    ok(r.status === 403 && /2027/.test(r.sunset), 'เส้นทางเดิม /api/sales : Sale ดูไม่ได้ และมีวันเลิกใช้', r.status + ' ' + r.sunset);
    r = await call('crm/activities', 'SALES_MGR');
    ok(r.status === 404, 'เส้นทางอ่านเพิ่มเดิมของ crm (paths.js) ปิดแล้ว', r.status);

    console.log('ผู้จัดการ / บัญชี เห็นทั้งหมด');
    r = await call('crm/commission', 'ACCOUNT');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'ค่าคอมตัวแทน : บัญชีดูได้', r.status);
    r = await call('sales/quotations', 'SALES_MGR');
    ok(r.status === 200 && /2027/.test(r.sunset), 'เส้นทางเดิม /api/sales : ผู้จัดการดูได้ และมีวันเลิกใช้', r.status + ' ' + r.sunset);
    const dep = await call('logs/deprecated', 'ADMIN');
    const hit = (dep.body.rows || []).find(x => /^GET \/api\/sales(-quotation)?\/quotations$/.test(x.key));
    ok(dep.status === 200 && hit && hit.n >= 1 && hit.successor === '/quotation/', 'รายงานเส้นทางเก่าที่ยังถูกเรียก', dep.body.rows);
    r = await call('crm/customers', 'SALES_MGR');
    ok(r.status === 200 && r.body.seeAll === true && r.body.rows.length === active.length && !r.sunset, 'ลูกค้า 360 : ผู้จัดการเห็นลูกค้าทั้งหมด และเส้นทางนี้ยังไม่เลิกใช้', { api: r.body.rows && r.body.rows.length, db: active.length, sunset: r.sunset });
    if (other) {
      r = await call('crm/customer?cid=' + encodeURIComponent(other), 'SALES_MGR');
      ok(r.status === 200, 'ผู้จัดการเปิดลูกค้า 360 รายใดก็ได้', r.status);
    }

    console.log('บันทึกงาน Recall : Sale ทำได้เฉพาะงานของตัวเอง ชื่อผู้ติดต่อมาจากผู้ที่เข้าระบบ');
    const rc = (await p.request().input('Me', K).query(`
      SET NOCOUNT ON;
      SELECT t.RecallID, t.RecallStatus, e.CustomerID, e.SaleName,
             Mine = CASE WHEN EXISTS (SELECT 1 FROM ${require('../routes/scope').MY_CUST} AS m(c) WHERE m.c = e.CustomerID)
                           OR REPLACE(REPLACE(LOWER(e.SaleName), N' ', N''), N'.', N'') = @Me THEN 1 ELSE 0 END
      FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
      WHERE t.RecallStatus NOT IN ('RECEIVED', 'CANCELLED')`)).recordset;
    const otherRc = rc.find(x => !x.Mine);
    /* งานของตัวเองที่สถานะไม่เปลี่ยนเมื่อบันทึกติดตาม (ไม่ใช่ OPEN / OVERDUE) เพื่อคืนค่าเดิมได้ง่าย */
    const myRc = rc.find(x => x.Mine && !['OPEN', 'OVERDUE'].includes(x.RecallStatus)) || rc.find(x => x.Mine);
    const logBody = id => ({ ids: [id], date: new Date().toISOString().slice(0, 10), by: 'คนอื่นที่ไม่ใช่ฉัน', ch: 'PHONE', res: 'NO_ANSWER', note: 'zz_scope_test' });
    if (otherRc) {
      r = await post('recall/logs', logBody(otherRc.RecallID), 'SALE');
      ok(r.status === 403, 'บันทึกติดตาม Recall ของลูกค้าคนอื่นไม่ได้ (403)', r);
      r = await post('recall/status', { ids: [otherRc.RecallID], status: otherRc.RecallStatus === 'OVERDUE' ? 'OPEN' : otherRc.RecallStatus }, 'SALE');
      ok(r.status === 403, 'เปลี่ยนสถานะ Recall ของคนอื่นไม่ได้ (403)', r);
      r = await post('recall/qn', { id: otherRc.RecallID, qn: '' }, 'SALE');
      ok(r.status === 403, 'แก้เลข QN ของ Recall คนอื่นไม่ได้ (403)', r);
      r = await post('recall/quotes', { ids: [otherRc.RecallID], mode: 'qn' }, 'SALE');
      ok(r.status === 403, 'ออกใบร่างจาก Recall ของคนอื่นไม่ได้ (403)', r);
      if (myRc) {
        r = await post('recall/logs', { ...logBody(myRc.RecallID), ids: [myRc.RecallID, otherRc.RecallID] }, 'SALE');
        ok(r.status === 403, 'เลือกงานของตัวเองปนกับของคนอื่นก็บันทึกไม่ได้ (403)', r);
      }
    } else console.log('  (ข้าม: ไม่มีงาน Recall ของคนอื่นในฐานทดสอบ)');
    if (myRc) {
      const before = (await p.request().input('Id', myRc.RecallID).query(
        'SELECT RecallStatus, LastNotifyDate, Remark, UpdatedAt, H = (SELECT ISNULL(MAX(HistID), 0) FROM dbo.Rc_RecallStatusHist WHERE RecallID = @Id) FROM dbo.Rc_RecallTask WHERE RecallID = @Id')).recordset[0];
      try {
        r = await post('recall/logs', logBody(myRc.RecallID), 'SALE');
        ok(r.status === 200, 'บันทึกติดตาม Recall ของตัวเองได้', r);
        const lg = (await p.request().input('Id', myRc.RecallID).query(
          "SELECT TOP 1 ContactBy FROM dbo.Rc_ContactLog WHERE RecallID = @Id AND Note = N'zz_scope_test' ORDER BY LogID DESC")).recordset[0];
        ok(lg && key(lg.ContactBy) === K, 'ชื่อผู้ติดต่อเป็นชื่อ Sale ที่เข้าระบบ ไม่ใช่ชื่อที่ส่งมา', lg);
      } finally {
        await p.request().input('Id', myRc.RecallID).input('St', before.RecallStatus).input('Ln', before.LastNotifyDate)
          .input('Rm', before.Remark).input('Up', before.UpdatedAt).input('H', before.H).query(`
          DELETE dbo.Rc_ContactLog WHERE RecallID = @Id AND Note = N'zz_scope_test';
          DELETE dbo.Rc_RecallStatusHist WHERE RecallID = @Id AND HistID > @H;
          UPDATE dbo.Rc_RecallTask SET RecallStatus = @St, LastNotifyDate = @Ln, Remark = @Rm, UpdatedAt = @Up WHERE RecallID = @Id;`);
      }
    }
    console.log('หน้าแรก crm (/api/crm/board)');
    r = await call('crm/board');
    const B = r.body;
    ok(r.status === 200 && B.customers && B.pipeline && B.wait && B.recall && Array.isArray(B.bySale) && Array.isArray(B.care), 'ได้ข้อมูลครบทุกส่วน', B);
    ok(B.seeAll === true && B.sales.length > 0 && B.commission != null, 'ผู้จัดการเห็นทุกคน มีรายชื่อ Sale และค่าคอม', { seeAll: B.seeAll, comm: B.commission });
    ok(B.customers.n === active.length, 'จำนวนลูกค้าเท่ากับลูกค้าที่ใช้งานทั้งหมด', { api: B.customers.n, db: active.length });
    ok(B.care.length <= 10 && B.care.every((x, i) => i === 0 || B.care[i - 1].score <= x.score), 'ลูกค้าที่ต้องดูแลไม่เกิน 10 ราย เรียงคะแนนน้อยไปมาก', B.care.map(x => x.score));
    const allWait = src[1].filter(x => ['WAIT_PO', 'PARTIAL_PO'].includes(x.QStatus)).length;
    ok(B.wait.n === allWait, 'ใบรอ PO ตรงกับฐาน', { api: B.wait.n, db: allWait });
    r = await call('crm/board?sale=' + encodeURIComponent(me));
    ok(r.status === 200 && r.body.sale === me && r.body.bySale.every(x => x.key === K) && r.body.customers.n === myActive.length,
      'เลือก Sale แล้วเห็นเฉพาะของคนนั้น', { sale: r.body.sale, n: r.body.customers && r.body.customers.n, db: myActive.length });
    r = await call('crm/board?sale=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(r.status === 200 && r.body.seeAll === false && r.body.sale === me && r.body.sales.length === 0 && r.body.commission === null
      && r.body.customers.n === myActive.length && r.body.wait.n === myWait, 'Sale เห็นเฉพาะของตัวเอง แม้ส่ง ?sale= ของคนอื่น',
      { sale: r.body.sale, n: r.body.customers && r.body.customers.n, wait: r.body.wait, db: { n: myActive.length, wait: myWait } });
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
