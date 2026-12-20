require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : เครื่องมือเพิ่มยอดขาย (Database/Sales_Growth.sql ขั้น 61)
   - ติดตามใบเสนอราคา 3 / 7 / 14 / 30 วัน (v_Qt_FollowState) : รายงาน งานของฉัน และ dashboard นับตรงกัน  การติดต่อที่อ้าง QN นับเป็นการติดตาม
   - วิเคราะห์ชนะ / แพ้  - งานแนะนำในงานของฉัน + ข้าม  - ชุดรายการสำเร็จรูป  - เป้าลูกค้าหลัก
   - ส่งใบทางอีเมล + ลูกค้าเปิดดูทางพอร์ทัล (Qt_QuoteOpen) : รายงาน หน้าใบ และงานแนะนำ OPENED
   - เช็กอินเข้าพบ (พิกัด ตั้งพิกัดลูกค้าครั้งแรก ระยะ รูป) ลูกค้าใกล้ฉัน รายงานการเข้าพบ  - เส้นทางเก่า /api/crm (paths.js) ปิดแล้ว
   ข้อมูลที่สร้างลบทิ้งตอนจบ (ชุด เป้า บันทึกการติดต่อ รูป พิกัดลูกค้า การข้าม)
   รัน : npm run test:sales-growth     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบเพิ่มยอด ' + roles), 'X-Roles': roles, 'Content-Type': 'application/json' });
async function get(p, roles = 'SALES_MGR', who) {
  const r = await fetch(BASE + p, { headers: H(roles, who) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(p, body, roles = 'SALES_MGR', who) {
  const r = await fetch(BASE + p, { method: 'POST', headers: H(roles, who), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
const today = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

(async () => {
  const p = await pool();
  const kitIds = [], actIds = [], planKeys = [];
  let geoCust = null, geoOld = null;
  const MAIL_TO = 'zz-sales-growth@example.com';
  let openQn = null, openHad = false, linkMax = 0, wfMax = 0;
  const year = new Date().getFullYear();
  try {
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const K = key(me);
    const src = (await p.request().query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, S1 = s1.SaleName, S2 = s2.SaleName, p.IsActive FROM dbo.Cus_Party p
      LEFT JOIN dbo.Kpi_SalesPerson s1 ON s1.SaleID = p.SaleID
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson s2 ON s2.SaleID = gs.SaleID;
      SELECT QNNo, CustomerID, ControlBy, ReferSaleName, QStatus FROM dbo.Qt_Quotation;
      SELECT CustomerID, Owner FROM dbo.Crm_Opportunity WHERE CustomerID IS NOT NULL;`)).recordsets;
    const mineSet = new Set();
    src[0].forEach(r => { if (key(r.S1) === K || key(r.S2) === K) mineSet.add(String(r.CustomerNo).trim()); });
    src[1].forEach(r => { if (key(r.ControlBy) === K || key(r.ReferSaleName) === K) mineSet.add(String(r.CustomerID || '').trim()); });
    src[2].forEach(r => { if (key(r.Owner) === K) mineSet.add(String(r.CustomerID).trim()); });
    const active = src[0].filter(r => r.IsActive).map(r => String(r.CustomerNo).trim());
    const mine = active.find(c => mineSet.has(c));
    const other = active.find(c => !mineSet.has(c));

    console.log('ติดตามใบเสนอราคา (3 / 7 / 14 / 30 วัน)');
    let r = await get('quotation/followup-report');
    const fs0 = (await p.request().query('SELECT n = COUNT(*), due = SUM(IsDue) FROM dbo.v_Qt_FollowState')).recordset[0];
    ok(r.status === 200 && r.body.rows.length === fs0.n && r.body.rows.filter(x => x.due).length === fs0.due, 'รายงาน : ทุกใบรอ PO และจำนวนที่ต้องตามตรงกับวิว', { api: r.body.rows && r.body.rows.length, db: fs0 });
    ok(r.body.rows.every(x => x.lv === (x.age >= 30 ? 30 : x.age >= 14 ? 14 : x.age >= 7 ? 7 : x.age >= 3 ? 3 : 0)), 'ขั้นติดตาม = 3 / 7 / 14 / 30 วันตามอายุใบ');
    ok(r.body.bySale.reduce((a, x) => a + x.n, 0) === r.body.rows.length, 'สรุปราย Sale รวมได้ทุกใบ');
    const sr = await get('quotation/followup-report', 'SALE');
    ok(sr.status === 200 && sr.body.rows.every(x => mineSet.has(x.cid) || key(x.sale) === K) && !sr.body.seeAll, 'Sale เห็นเฉพาะใบของตัวเอง', { n: (sr.body.rows || []).length });
    const mw = await get('crm/my-work');
    const dueQ = new Set((mw.body.due || []).filter(x => x.kind === 'QUOTE' && /ติดตาม|วัน ยังไม่/.test(x.why || '')).map(x => x.title));
    const want = r.body.rows.filter(x => x.due).map(x => x.no);
    ok(want.slice(0, 80).every(no => dueQ.has(no)) || want.length > 80, 'งานของฉันขึ้นใบที่ต้องตามชุดเดียวกับรายงาน', { want: want.length, got: dueQ.size });
    const dash = await get('quotation/dashboard?months=12');
    ok(dash.status === 200 && dash.body.pending.followUps === fs0.due, 'หน้า dashboard นับใบที่ต้องตามจากวิวเดียวกัน', { dash: dash.body.pending && dash.body.pending.followUps, db: fs0.due });
    /* บันทึกการติดต่อที่อ้าง QN นับเป็นการติดตาม : ใบที่ต้องตามหายจากรายการ */
    const dueRow = r.body.rows.find(x => x.due && !x.next);
    if (dueRow) {
      const a = await post('crm/activity', { cid: dueRow.cid, kind: 'CALL', subject: 'ทดสอบติดตามใบ', qn: dueRow.no });
      if (a.body.id) actIds.push(a.body.id);
      const after = (await p.request().input('No', sql.NVarChar(30), dueRow.no).query('SELECT IsDue, Touches FROM dbo.v_Qt_FollowState WHERE QNNo = @No')).recordset[0];
      ok(a.status === 200 && after.IsDue === 0 && after.Touches >= 1, 'บันทึกการติดต่อที่อ้าง QN นับเป็นการติดตาม', { a: a.body, after });
      const doc = await get('quotation/doc?no=' + encodeURIComponent(dueRow.no));
      ok(doc.status === 200 && doc.body.ct === today(), 'หน้าใบได้วันที่ติดต่อที่อ้าง QN (ใช้คำนวณต้องตามแบบเดียวกับวิว)', doc.body.ct);
    }

    console.log('ส่งใบทางอีเมล และลูกค้าเปิดดูทางพอร์ทัล');
    const cand = r.body.rows.find(x => !x.opens && x.cid && (!dueRow || x.no !== dueRow.no) && (!x.last || x.last < today()));
    if (cand) {
      openQn = cand.no;
      openHad = !!(await p.request().input('No', sql.NVarChar(30), openQn).query('SELECT 1 AS x FROM dbo.Qt_QuoteOpen WHERE QNNo = @No')).recordset[0];
      linkMax = (await p.request().query('SELECT m = ISNULL(MAX(LinkId), 0) FROM dbo.Cust_PortalLink')).recordset[0].m;
      wfMax = (await p.request().query("SELECT m = ISNULL(MAX(EventId), 0) FROM dbo.Sys_WorkflowEvent")).recordset[0].m;
      let m = await post('quotation/send', { no: openQn, to: MAIL_TO, startClock: false });
      const ob = (await p.request().input('No', sql.NVarChar(30), openQn).input('To', sql.NVarChar(200), '%' + MAIL_TO + '%')
        .query("SELECT TOP 1 Payload FROM dbo.Sys_Outbox WHERE EventType = 'QUOTE' AND RefNo = @No AND Payload LIKE @To ORDER BY OutboxID DESC")).recordset[0];
      ok(m.status === 200 && ob && /\/portal\//.test(ob.Payload), 'ส่งอีเมล : เข้าคิว outbox พร้อมลิงก์พอร์ทัล', m.body);
      const tok = (await p.request().input('No', sql.NVarChar(30), openQn).query(`SELECT TOP 1 Token FROM dbo.Cust_PortalLink
        WHERE QNNo = @No AND Purpose = 'QUOTE' AND RevokedAt IS NULL AND Expires >= CAST(GETDATE() AS DATE) ORDER BY LinkId DESC`)).recordset[0].Token;
      let rep = await get('quotation/followup-report');
      let row = rep.body.rows.find(x => x.no === openQn);
      ok(row && row.mailed.slice(0, 10) === today() && row.mailTo === MAIL_TO && !row.opens && !row.hot, 'รายงาน : ส่งอีเมลแล้ว ลูกค้ายังไม่เปิด', row);
      const v1 = await fetch(BASE + 'portal/quote?token=' + tok);
      const v2 = await fetch(BASE + 'portal/quote?token=' + tok);
      const op = (await p.request().input('No', sql.NVarChar(30), openQn).query('SELECT Opens FROM dbo.Qt_QuoteOpen WHERE QNNo = @No')).recordset[0];
      ok(v1.status === 200 && v2.status === 200 && op && op.Opens === 1, 'ลูกค้าเปิดใบจากลิงก์ : บันทึก และเปิดซ้ำภายใน 30 นาทีนับครั้งเดียว', op);
      const wf = (await p.request().input('No', sql.NVarChar(30), openQn).input('M', sql.BigInt, wfMax)
        .query("SELECT n = COUNT(*) FROM dbo.Sys_WorkflowEvent WHERE EventType = 'CUSTOMER_OPEN' AND RefNo = @No AND EventId > @M")).recordset[0].n;
      ok(wf === (openHad ? 0 : 1), 'เปิดครั้งแรกบันทึกเหตุการณ์ CUSTOMER_OPEN ครั้งเดียว', wf);
      rep = await get('quotation/followup-report');
      row = rep.body.rows.find(x => x.no === openQn);
      ok(row && row.opens === 1 && row.hot && rep.body.bySale.reduce((a, x) => a + x.hot, 0) >= 1, 'รายงาน : ลูกค้าเปิดดูแล้ว ยังไม่ติดต่อ', row);
      const doc = await get('quotation/doc?no=' + encodeURIComponent(openQn));
      ok(doc.body.opens === 1 && doc.body.opened.slice(0, 10) === today() && doc.body.mailed.includes(MAIL_TO), 'หน้าใบ : เห็นอีเมลที่ส่งและการเปิดดู', { o: doc.body.opens, m: doc.body.mailed });
      const sg = await get('crm/my-work/suggest');
      const hotRow = (sg.body.rows || []).find(x => x.kind === 'OPENED' && x.ref === openQn);
      ok(hotRow && hotRow.qn === openQn && hotRow.cid === cand.cid, 'งานแนะนำ : ลูกค้าเปิดดูใบ ยังไม่ติดต่อ', hotRow);
      await post('crm/suggest-dismiss', { kind: 'OPENED', ref: openQn, days: 7 });
      const sg2 = await get('crm/my-work/suggest');
      ok(!sg2.body.rows.some(x => x.kind === 'OPENED' && x.ref === openQn), 'ข้ามงานแนะนำรายใบด้วยเลข QN');
      const a = await post('crm/activity', { cid: cand.cid, kind: 'CALL', subject: 'ทดสอบโทรหลังลูกค้าเปิดใบ', qn: openQn });
      if (a.body.id) actIds.push(a.body.id);
      rep = await get('quotation/followup-report');
      ok(!rep.body.rows.find(x => x.no === openQn).hot, 'ติดต่อแล้ว ไม่ขึ้นว่าเปิดดูแล้วยังไม่ติดต่อ');
      ok((await post('quotation/send', { no: openQn, to: 'ไม่ใช่อีเมล' })).status === 400, 'อีเมลผิดรูปแบบไม่รับ');
    } else console.log('  (ข้าม : ไม่มีใบรอ PO ที่เหมาะสำหรับทดสอบ)');

    console.log('วิเคราะห์ชนะ / แพ้');
    r = await get('quotation/winloss?months=24');
    const s = r.body.summary || {};
    ok(r.status === 200 && s.n === s.won + s.lost + s.open, 'สรุป : ส่ง = ได้ + แพ้ + รอ', s);
    ok(['bySource', 'byCustomer', 'byBand', 'byTouch', 'byType'].every(k => r.body[k].reduce((a, x) => a + x.won, 0) === s.won), 'ทุกมุมมองรวมใบที่ได้ตรงกับยอดสรุป');
    ok(r.body.byBand.every(x => x.lostPrice <= x.lost) && r.body.lostReasons.reduce((a, x) => a + x.n, 0) === s.lost, 'แพ้ด้านราคาไม่เกินใบที่แพ้ และเหตุผลรวมครบ');
    ok(r.body.byTouch.every(x => x.open === 0), 'ตามจำนวนครั้งที่ติดตาม : นับเฉพาะใบที่ปิดแล้ว');
    const sw = await get('quotation/winloss?months=24&sale=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(sw.status === 200 && !sw.body.seeAll && sw.body.sale === '', 'Sale เลือกดูของคนอื่นไม่ได้ (ได้ของตัวเอง)');

    console.log('งานแนะนำ');
    r = await get('crm/my-work/suggest');
    const rows = r.body.rows || [];
    ok(r.status === 200 && rows.length > 0 && rows.every(x => ['WINBACK', 'CROSS', 'RECALL', 'ACCOUNT', 'OPENED'].includes(x.kind) && x.cid && x.value >= 0), 'มีงานแนะนำ ชนิดและมูลค่าถูกต้อง', rows.slice(0, 2));
    ok(rows.every((x, i) => !i || rows[i - 1].value >= x.value), 'เรียงตามมูลค่าที่คาดว่าได้');
    const ss = await get('crm/my-work/suggest', 'SALE');
    ok(ss.status === 200 && ss.body.rows.every(x => mineSet.has(x.cid)), 'Sale เห็นงานแนะนำเฉพาะลูกค้าของตัวเอง', ss.body.rows && ss.body.rows.filter(x => !mineSet.has(x.cid)).slice(0, 3));
    if (rows[0]) {
      const d = await post('crm/suggest-dismiss', { kind: rows[0].kind, ref: rows[0].cid, days: 7 });
      const again = await get('crm/my-work/suggest');
      ok(d.status === 200 && !again.body.rows.some(x => x.kind === rows[0].kind && x.cid === rows[0].cid) && again.body.hidden >= 1, 'ข้ามแล้วไม่ขึ้นอีก (ของผู้ใช้คนนั้น)');
      const otherUser = await get('crm/my-work/suggest', 'SALES_MGR', 'ทดสอบเพิ่มยอด คนอื่น');
      ok(otherUser.body.rows.some(x => x.kind === rows[0].kind && x.cid === rows[0].cid), 'ผู้ใช้อื่นยังเห็นรายการที่คนแรกข้าม');
    }
    ok((await post('crm/suggest-dismiss', { kind: 'WINBACK', ref: 'C1', days: 5 })).status === 400, 'ข้ามได้เฉพาะ 7 / 30 / 90 วัน');

    console.log('ชุดรายการสำเร็จรูป');
    const lines = [{ desc: 'Digital Multimeter', manuf: 'Fluke', model: '87V', sn: 'SN1', calid: 'X1', qty: 2, up: 1500, disc: 10, svc: '', type: 'In-Lab' },
      { desc: 'Pressure Gauge', model: 'PG-10', qty: 1, up: 800 }];
    r = await post('quotation/kit', { name: 'ชุดทดสอบ (ทั่วไป)', lines }, 'SALE');
    if (r.body.id) kitIds.push(r.body.id);
    ok(r.status === 200 && r.body.n === 2 && r.body.amount === 3500, 'สร้างชุดทั่วไป : ยอดตามสูตรเดียวกับใบเสนอราคา (ส่วนลด %)', r.body);
    if (mine) {
      r = await post('quotation/kit', { name: 'ชุดของลูกค้าทดสอบ', cid: mine, lines: lines.slice(0, 1) }, 'SALE');
      if (r.body.id) kitIds.push(r.body.id);
      ok(r.status === 200, 'Sale สร้างชุดของลูกค้าตัวเองได้', r.body);
    }
    if (other) ok((await post('quotation/kit', { name: 'x', cid: other, lines }, 'SALE')).status === 403, 'Sale สร้างชุดของลูกค้าคนอื่นไม่ได้');
    ok((await post('quotation/kit', { name: 'x', lines: [] }, 'SALE')).status === 400, 'ชุดต้องมีบรรทัด');
    ok((await post('quotation/kit', { name: 'x', lines: [{ desc: 'a', qty: 1, up: 1, disc: 150 }] }, 'SALE')).status === 400, 'ส่วนลดเกิน 100% ไม่รับ');
    r = await get('quotation/kits' + (mine ? '?cid=' + encodeURIComponent(mine) : ''), 'SALE');
    const mk = (r.body.rows || []).filter(x => kitIds.includes(x.id));
    ok(r.status === 200 && mk.length === kitIds.length && (!mine || mk[0].cid === mine), 'รายการชุด : ชุดของลูกค้าขึ้นก่อนชุดทั่วไป', mk.map(x => x.cid));
    ok(mk.every(x => x.canEdit) && JSON.stringify(mk.find(x => !x.cid).lines[0]).includes('87V'), 'ผู้สร้างแก้ได้ และเก็บรายละเอียดบรรทัด');
    ok((await post('quotation/kit-used', { id: kitIds[0] }, 'SALE')).status === 200
      && (await p.request().input('Id', sql.Int, kitIds[0]).query('SELECT UsedCount FROM dbo.Qt_Kit WHERE KitID = @Id')).recordset[0].UsedCount === 1, 'นับการใช้ชุด');
    ok((await post('quotation/kit-void', { id: kitIds[0] }, 'SALE', 'ทดสอบเพิ่มยอด Sale อีกคน')).status === 400, 'คนอื่นเลิกใช้ชุดที่ตัวเองไม่ได้สร้างไม่ได้');
    ok((await post('quotation/kit-void', { id: kitIds[0] }, 'SALE')).status === 200
      && !(await get('quotation/kits', 'SALE')).body.rows.some(x => x.id === kitIds[0]), 'ผู้สร้างเลิกใช้ได้ และไม่แสดงอีก');
    ok((await post('quotation/kit', { name: 'x', lines }, 'STAFF')).status === 403, 'เจ้าหน้าที่ (ไม่ใช่ Sale) สร้างชุดไม่ได้');

    console.log('เป้าลูกค้าหลัก');
    const planCust = mine || active[0];
    r = await post('crm/account-plan', { cid: planCust, year, target: 1000000, note: 'ทดสอบ' }, mine ? 'SALE' : 'SALES_MGR');
    planKeys.push(planCust);
    ok(r.status === 200, 'ตั้งเป้าลูกค้าได้', r.body);
    r = await get('crm/account-plan?year=' + year, mine ? 'SALE' : 'SALES_MGR');
    const pr = (r.body.rows || []).find(x => x.cid === planCust);
    const dbv = (await p.request().input('C', sql.NVarChar(30), planCust).input('Y', sql.SmallInt, year)
      .query('SELECT Actual, OpenQuote FROM dbo.v_Cus_AccountPlan WHERE CustomerNo = @C AND PlanYear = @Y')).recordset[0];
    ok(pr && pr.target === 1000000 && Math.abs(pr.actual - Number(dbv.Actual)) < 0.01 && Math.abs(pr.openQuote - Number(dbv.OpenQuote)) < 0.01, 'ยอดจริงและใบรอ PO ตรงกับวิว', { pr, dbv });
    ok(pr && ['DONE', 'ON', 'BEHIND', 'FAR'].includes(pr.st) && pr.expected <= pr.target, 'สถานะเทียบแผนตามสัดส่วนเวลา', pr && { st: pr.st, expected: pr.expected });
    r = await post('crm/account-plan', { cid: planCust, year, target: 2000000 }, mine ? 'SALE' : 'SALES_MGR');
    ok(r.status === 200 && (await get('crm/account-plan?year=' + year)).body.rows.find(x => x.cid === planCust).target === 2000000, 'แก้เป้าเดิม (ไม่สร้างซ้ำ)');
    if (other) {
      ok((await post('crm/account-plan', { cid: other, year, target: 5 }, 'SALE')).status === 403, 'Sale ตั้งเป้าลูกค้าคนอื่นไม่ได้');
      ok(!(await get('crm/account-plan?year=' + year, 'SALE')).body.rows.some(x => !mineSet.has(x.cid)), 'Sale เห็นเป้าเฉพาะลูกค้าตัวเอง');
    }
    ok((await post('crm/account-plan', { cid: planCust, year, target: 0 })).status === 400, 'เป้าต้องมากกว่า 0');
    if (pr && pr.expected > 0) {
      /* เป้าสูงมาก = ต่ำกว่าแผน → ขึ้นในงานแนะนำของผู้ใช้ (เว้นแต่ข้ามไว้) */
      await post('crm/account-plan', { cid: planCust, year, target: 1e10 });
      const sg = await get('crm/my-work/suggest', 'SALES_MGR', 'ทดสอบเพิ่มยอด คนอื่น');
      ok(sg.body.rows.some(x => x.kind === 'ACCOUNT' && x.cid === planCust) || sg.body.rows.length >= 60, 'ลูกค้าหลักที่ต่ำกว่าแผนขึ้นในงานแนะนำ');
    }
    r = await post('crm/account-plan-delete', { cid: planCust, year });
    ok(r.status === 200 && !(await get('crm/account-plan?year=' + year)).body.rows.some(x => x.cid === planCust), 'ลบเป้าได้');
    planKeys.length = 0;

    console.log('เช็กอินเข้าพบ');
    geoCust = mine || active[0];
    geoOld = (await p.request().input('C', sql.NVarChar(30), geoCust).query('SELECT GeoLat, GeoLng, GeoSetBy, GeoSetAt FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
    await p.request().input('C', sql.NVarChar(30), geoCust).query('UPDATE dbo.Cus_Party SET GeoLat = NULL, GeoLng = NULL WHERE CustomerNo = @C');
    const role = mine ? 'SALE' : 'SALES_MGR';
    r = await post('crm/activity', { cid: geoCust, kind: 'VISIT', subject: 'ทดสอบเช็กอิน', lat: 13.7563, lng: 100.5018, acc: 20 }, role);
    if (r.body.id) actIds.push(r.body.id);
    ok(r.status === 200 && r.body.geoSet === true, 'เช็กอินครั้งแรก (แม่นยำ) ตั้งเป็นพิกัดลูกค้า', r.body);
    r = await post('crm/activity', { cid: geoCust, kind: 'VISIT', subject: 'ทดสอบเช็กอินไกล', lat: 13.7663, lng: 100.5018, acc: 30 }, role);
    if (r.body.id) actIds.push(r.body.id);
    ok(r.status === 200 && !r.body.geoSet && r.body.dist > 1000 && r.body.dist < 1200, 'เช็กอินครั้งต่อไปบอกระยะจากพิกัดลูกค้า (≈1.1 กม.)', r.body);
    const farId = r.body.id;
    ok((await post('crm/activity', { cid: geoCust, kind: 'CALL', subject: 'x', lat: 13.7, lng: 100.5 }, role)).status === 400, 'พิกัดใช้กับการเข้าพบเท่านั้น');
    ok((await post('crm/activity', { cid: geoCust, kind: 'VISIT', subject: 'x', lat: 95, lng: 100.5 }, role)).status === 400, 'พิกัดผิดช่วงไม่รับ');
    const yd = new Date(Date.now() - 864e5 * 2).toISOString().slice(0, 10);
    ok((await post('crm/activity', { cid: geoCust, kind: 'VISIT', subject: 'x', date: yd, lat: 13.7, lng: 100.5 }, role)).status === 400, 'เช็กอินย้อนหลังไม่ได้');
    if (other && mine) ok((await post('crm/activity', { cid: other, kind: 'VISIT', subject: 'x', lat: 13.7, lng: 100.5 }, 'SALE')).status === 403, 'Sale เช็กอินลูกค้าคนอื่นไม่ได้');

    console.log('รูปประกอบ');
    const up = (id, buf, roles = role, who) => fetch(BASE + 'crm/activity/photo?id=' + id, { method: 'POST', headers: { ...H(roles, who), 'Content-Type': 'application/octet-stream' }, body: buf });
    ok((await up(farId, Buffer.from('%PDF-1.4 x'))).status === 400, 'รับเฉพาะ JPG / PNG');
    ok((await up(farId, JPG, role, 'ทดสอบเพิ่มยอด ผู้อื่น')).status === 400, 'แนบรูปได้เฉพาะบันทึกที่ตัวเองสร้าง');
    let u = await up(farId, JPG);
    ok(u.status === 200, 'แนบรูปได้', u.status);
    ok((await up(farId, JPG)).status === 400, 'แนบรูปซ้ำไม่ได้');
    const ph = await fetch(BASE + 'crm/activity/photo?id=' + farId, { headers: H(role) });
    const got = Buffer.from(await ph.arrayBuffer());
    ok(ph.status === 200 && /image\/jpeg/.test(ph.headers.get('content-type')) && got.equals(JPG), 'เปิดรูปได้ ไฟล์ตรงกับที่ส่ง');
    if (other && mine) {
      const oa = await post('crm/activity', { cid: other, kind: 'NOTE', subject: 'ทดสอบสิทธิ์รูป' });
      if (oa.body.id) actIds.push(oa.body.id);
      ok((await fetch(BASE + 'crm/activity/photo?id=' + oa.body.id, { headers: H('SALE') })).status === 403, 'Sale เปิดรูปของลูกค้าคนอื่นไม่ได้');
    }

    console.log('ลูกค้าใกล้ฉัน / รายงานการเข้าพบ');
    r = await get('crm/nearby?lat=13.7570&lng=100.5020&km=5', role);
    const near = (r.body.rows || []).find(x => x.cid === geoCust);
    ok(r.status === 200 && near && near.km < 0.2 && near.lastVisit === today(), 'ลูกค้าที่มีพิกัดขึ้นในระยะ พร้อมวันเข้าพบล่าสุด', near);
    ok(r.body.rows.every((x, i) => !i || r.body.rows[i - 1].km <= x.km), 'เรียงจากใกล้ไปไกล');
    ok((await get('crm/nearby?lat=abc&lng=1', role)).status === 400, 'พิกัดผิดไม่รับ');
    r = await get('crm/visits?from=' + today() + '&to=' + today(), role);
    const vNear = (r.body.rows || []).find(x => x.id === actIds[actIds.length - (other && mine ? 3 : 2)]);
    const vFar = (r.body.rows || []).find(x => x.id === farId);
    ok(r.status === 200 && vNear && vNear.geoSt === 'NEAR' && vFar && vFar.geoSt === 'FAR' && vFar.photo, 'รายงาน : อยู่ที่ลูกค้า / ห่างจากลูกค้า / มีรูป', { vNear, vFar });
    r = await post('crm/customer-geo', { cid: geoCust, lat: 13.7663, lng: 100.5018 }, role);
    const nv = await get('crm/visits?from=' + today() + '&to=' + today(), role);
    ok(r.status === 200 && nv.body.rows.find(x => x.id === farId).geoSt === 'NEAR', 'ตั้งพิกัดลูกค้าใหม่แล้วระยะเปลี่ยนตาม');
    if (other && mine) ok((await post('crm/customer-geo', { cid: other, lat: 1, lng: 1 }, 'SALE')).status === 403, 'Sale ตั้งพิกัดลูกค้าคนอื่นไม่ได้');

    console.log('เส้นทางเก่าของ /api/crm (paths.js) ปิดแล้ว');
    for (const x of ['activities', 'leads', 'tasks', 'screen-index/api', 'sales-forecast']) ok((await get('crm/' + x)).status === 404, '/api/crm/' + x + ' : 404');
  } catch (e) { fail++; console.log('  FAIL ข้อผิดพลาด', e.stack); }
  finally {
    try {
      for (const id of kitIds) await p.request().input('Id', sql.Int, id).query('DELETE dbo.Qt_Kit WHERE KitID = @Id');
      for (const c of planKeys) await p.request().input('C', sql.NVarChar(30), c).query('DELETE dbo.Cus_AccountPlan WHERE CustomerNo = @C');
      for (const id of actIds) {
        const ph = (await p.request().input('Id', sql.Int, id).query('SELECT PhotoPath FROM dbo.Crm_Activity WHERE ActivityID = @Id')).recordset[0];
        if (ph && ph.PhotoPath) fs.rmSync(path.join(FILES_DIR, ph.PhotoPath), { force: true });
        await p.request().input('Id', sql.Int, id).query('DELETE dbo.Crm_Activity WHERE ActivityID = @Id');
      }
      if (geoCust && geoOld) await p.request().input('C', sql.NVarChar(30), geoCust).input('La', sql.Decimal(9, 6), geoOld.GeoLat).input('Lo', sql.Decimal(9, 6), geoOld.GeoLng)
        .input('B', sql.NVarChar(100), geoOld.GeoSetBy).input('A', sql.DateTime2, geoOld.GeoSetAt)
        .query('UPDATE dbo.Cus_Party SET GeoLat = @La, GeoLng = @Lo, GeoSetBy = @B, GeoSetAt = @A WHERE CustomerNo = @C');
      await p.request().query("DELETE d FROM dbo.Crm_SuggestDismiss d WHERE d.LoginName LIKE 'zz[_]t[_]%'");
      if (openQn) {
        const q = p.request().input('No', sql.NVarChar(30), openQn).input('To', sql.NVarChar(200), MAIL_TO).input('Lk', sql.BigInt, linkMax).input('Wf', sql.BigInt, wfMax);
        await q.query(`DELETE dbo.Qt_QuoteMail WHERE QNNo = @No AND SentTo = @To;
          DELETE dbo.Sys_Outbox WHERE EventType = 'QUOTE' AND RefNo = @No AND Payload LIKE N'%' + @To + N'%';
          DELETE dbo.Sys_WorkflowEvent WHERE RefNo = @No AND EventId > @Wf;
          DELETE dbo.Cust_PortalLink WHERE QNNo = @No AND LinkId > @Lk;
          ${openHad ? '' : 'DELETE dbo.Qt_QuoteOpen WHERE QNNo = @No;'}`);
      }
    } catch (e) { fail++; console.log('  FAIL ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
