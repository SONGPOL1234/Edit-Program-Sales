require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบการแก้ / ยกเลิกข้อมูล CRM (Database/Crm_Edit.sql)
   1 ลูกค้า : จำกัดบทบาทและขอบเขตการแก้   2 ข้อร้องเรียน : แก้ข้ามลูกค้าไม่ได้ ช่องที่ไม่ส่งไม่หาย
   3 CSAT แก้ / ยกเลิก / เดือนปิด KPI    4 บันทึกการติดต่อ แก้ / ยกเลิก   5 สัญญา แก้   6 ค่าคอม / นายหน้า แก้
   7 ดีล เปิดใหม่ / ยกเลิก   8 บันทึกติดตาม Recall แก้ / ยกเลิก
   ข้อมูลทดสอบขึ้นต้น zz_edit_test แล้วลบทิ้งตอนจบ
   รัน : npm run test:crm-edit     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'zz_edit_test';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const hdr = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบแก้ ' + roles), 'X-Roles': roles });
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
const MGR = 'SALES_MGR', OTHER = 'ทดสอบแก้ คนอื่น';

async function cleanup(p) {
  await p.request().input('T', TAG + '%').query(`
    DELETE dbo.Kpi_CsatSurveyHist WHERE SurveyID IN (SELECT SurveyID FROM dbo.Kpi_CsatSurvey WHERE Comment LIKE @T) OR OldJson LIKE N'%${TAG}%';
    DELETE dbo.Kpi_CsatSurvey WHERE Comment LIKE @T;
    DELETE dbo.Kpi_Complaint WHERE Description LIKE @T;
    DELETE dbo.Crm_ActivityHist WHERE ActivityID IN (SELECT ActivityID FROM dbo.Crm_Activity WHERE Subject LIKE @T);
    DELETE dbo.Crm_Activity WHERE Subject LIKE @T;
    DELETE dbo.Cus_ServiceContractHist WHERE ContractId IN (SELECT ContractId FROM dbo.Cus_ServiceContract WHERE Title LIKE @T);
    DELETE dbo.Cus_ServiceContract WHERE Title LIKE @T;
    DELETE dbo.Cus_Commission WHERE DocNo LIKE @T;
    DELETE dbo.Crm_OppVoid WHERE Title LIKE @T;
    DELETE dbo.Crm_OppHist WHERE OppID IN (SELECT OppID FROM dbo.Crm_Opportunity WHERE Title LIKE @T);
    DELETE dbo.Crm_Opportunity WHERE Title LIKE @T;
    DELETE dbo.Rc_ContactLogHist WHERE OldJson LIKE N'%${TAG}%';
    DELETE dbo.Rc_ContactLog WHERE Note LIKE @T;`);
}

(async () => {
  const p = await pool();
  const one = async (q, inp = {}) => { const r = p.request(); for (const [k, v] of Object.entries(inp)) r.input(k, v); return (await r.query(q)).recordset[0]; };
  let agentOld = null;
  try {
    await cleanup(p);
    const mine = (await get('crm/customers', 'SALE')).body.rows || [];
    const all = (await get('crm/customers', MGR)).body.rows || [];
    const myCid = mine[0] && mine[0].cid;
    const other = (all.find(x => !mine.some(m => m.cid === x.cid)) || {}).cid;
    if (!myCid || !other) { console.log('ไม่มีลูกค้าของ Sale ทดสอบ / ลูกค้าคนอื่น ข้ามการทดสอบ'); return; }

    console.log('1 ลูกค้า : บทบาทและขอบเขตการแก้ (' + myCid + ' / ' + other + ')');
    let r = await post('customer/save', { cid: myCid, remark: TAG }, 'STAFF');
    ok(r.status === 403, 'STAFF แก้ข้อมูลลูกค้าไม่ได้ (403)', r);
    r = await post('customer/contact', { cid: myCid, name: TAG }, 'STAFF');
    ok(r.status === 403, 'STAFF เพิ่มผู้ติดต่อไม่ได้ (403)', r);
    r = await post('customer/address', { cid: myCid, type: 'DELIVERY', text: TAG }, 'STAFF');
    ok(r.status === 403, 'STAFF แก้ที่อยู่ไม่ได้ (403)', r);
    r = await post('customer/review', { cid: myCid }, 'SALE');
    ok(r.status === 403, 'Sale ยืนยันตรวจข้อมูลลูกค้าไม่ได้ (403)', r);
    const otherOwned = await one(`SELECT TOP 1 o = 1 FROM dbo.Cus_Party p LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      WHERE p.CustomerNo = @C AND (p.SaleID IS NOT NULL OR gs.SaleID IS NOT NULL)`, { C: other });
    if (otherOwned) {
      r = await post('customer/save', { cid: other, remark: TAG }, 'SALE');
      ok(r.status === 403, 'Sale แก้ลูกค้าของ Sale คนอื่นไม่ได้ (403)', r);
      r = await post('customer/contact', { cid: other, name: TAG }, 'SALE');
      ok(r.status === 403, 'Sale เพิ่มผู้ติดต่อให้ลูกค้าคนอื่นไม่ได้ (403)', r);
    }

    console.log('2 ข้อร้องเรียน');
    const q = (await get('crm/quality', MGR)).body;
    const cat = q.categories[0].code;
    r = await post('crm/complaint', { date: TODAY, cid: other, category: cat, text: TAG + ' complaint', status: 'INVEST', cause: TAG + ' cause', correction: TAG + ' fix', sales: true }, MGR);
    ok(r.status === 200, 'ผู้จัดการบันทึกข้อร้องเรียน', r);
    const cp = await one('SELECT ComplaintID, CustomerID FROM dbo.Kpi_Complaint WHERE Description = @D', { D: TAG + ' complaint' });
    r = await post('crm/complaint', { id: cp.ComplaintID, cid: myCid, status: 'OPEN' }, 'SALE');
    ok(r.status === 403, 'Sale ย้ายข้อร้องเรียนของลูกค้าคนอื่นมาเป็นของตัวเองไม่ได้ (403)', r);
    r = await post('crm/complaint', { id: cp.ComplaintID, status: 'INVEST', text: TAG + ' complaint' }, MGR);
    ok(r.status === 200, 'แก้สถานะโดยไม่ส่งสาเหตุ / การแก้ไข', r);
    const cp2 = await one('SELECT CustomerID, RootCause, Correction, IsSalesCaused FROM dbo.Kpi_Complaint WHERE ComplaintID = @I', { I: cp.ComplaintID });
    ok(String(cp2.CustomerID).trim() === String(cp.CustomerID).trim(), 'ลูกค้าเดิมไม่เปลี่ยน', cp2);
    ok(cp2.RootCause === TAG + ' cause' && cp2.Correction === TAG + ' fix' && cp2.IsSalesCaused === true, 'สาเหตุ / การแก้ไข / เกิดจาก Sale ยังอยู่', cp2);

    console.log('3 CSAT');
    r = await post('crm/csat', { date: TODAY, cid: myCid, overall: 4, comment: TAG + ' csat' }, 'SALE');
    ok(r.status === 200, 'Sale บันทึกผลสำรวจ', r);
    const sv = await one('SELECT SurveyID FROM dbo.Kpi_CsatSurvey WHERE Comment = @C', { C: TAG + ' csat' });
    const row = ((await get('crm/quality', 'SALE')).body.surveys || []).find(x => x.id === sv.SurveyID);
    ok(row && row.canEdit === true, 'ผลสำรวจของตัวเองแก้ได้ (canEdit)', row);
    r = await post('crm/csat', { id: sv.SurveyID, date: TODAY, cid: myCid, overall: 1, comment: TAG + ' csat' }, 'SALE', OTHER);
    ok(r.status === 400, 'Sale คนอื่นแก้ผลสำรวจที่ไม่ได้บันทึกไม่ได้ (400)', r);
    r = await post('crm/csat', { id: sv.SurveyID, date: TODAY, cid: myCid, overall: 2, comment: TAG + ' csat', reason: 'ลงคะแนนผิด' }, 'SALE');
    ok(r.status === 200, 'แก้คะแนนผลสำรวจของตัวเอง', r);
    ok((await one('SELECT S = ScoreOverall FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @I', { I: sv.SurveyID })).S === 2, 'คะแนนในฐานเปลี่ยนเป็น 2');
    ok((await one("SELECT n = COUNT(*) FROM dbo.Kpi_CsatSurveyHist WHERE SurveyID = @I AND Action = 'EDIT'", { I: sv.SurveyID })).n === 1, 'ค่าเดิมเก็บในประวัติ');
    const closed = await one("SELECT TOP 1 D = DATEFROMPARTS(KpiYear, KpiMonth, 15) FROM dbo.Kpi_MonthGate WHERE Status = 'C' ORDER BY KpiYear DESC, KpiMonth DESC");
    if (closed) {
      r = await post('crm/csat', { id: sv.SurveyID, date: iso(closed.D), cid: myCid, overall: 2, comment: TAG + ' csat' }, 'SALE');
      ok(r.status === 400 && /ปิดผล KPI/.test(r.body.error), 'ย้ายไปเดือนที่ปิด KPI แล้วไม่ได้ (400)', r);
    }
    r = await post('crm/csat-void', { id: sv.SurveyID, reason: '' }, 'SALE');
    ok(r.status === 400, 'ยกเลิกต้องมีเหตุผล (400)', r);
    r = await post('crm/csat-void', { id: sv.SurveyID, reason: 'ลงซ้ำ' }, 'SALE');
    ok(r.status === 200, 'ยกเลิกผลสำรวจของตัวเอง', r);
    ok(!(await one('SELECT SurveyID FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @I', { I: sv.SurveyID })), 'ผลสำรวจออกจากตาราง (ไม่นับ KPI)');
    ok((await one("SELECT n = COUNT(*) FROM dbo.Kpi_CsatSurveyHist WHERE SurveyID = @I AND Action = 'VOID'", { I: sv.SurveyID })).n === 1, 'ยกเลิกแล้วเก็บในประวัติ');

    console.log('4 บันทึกการติดต่อ');
    r = await post('crm/activity', { cid: myCid, kind: 'CALL', date: TODAY, subject: TAG + ' act' }, 'SALE');
    ok(r.status === 200, 'บันทึกการติดต่อ', r);
    const act = await one('SELECT ActivityID FROM dbo.Crm_Activity WHERE Subject = @S', { S: TAG + ' act' });
    const ar = ((await get('crm/activity?cid=' + encodeURIComponent(myCid), 'SALE')).body.rows || []).find(x => x.id === act.ActivityID);
    ok(ar && ar.canEdit === true, 'รายการของตัวเองแก้ได้ (canEdit)', ar);
    r = await post('crm/activity/edit', { id: act.ActivityID, kind: 'VISIT', date: TODAY, subject: TAG + ' act' }, 'SALE', OTHER);
    ok(r.status >= 400, 'Sale คนอื่นแก้ไม่ได้', r);
    r = await post('crm/activity/edit', { id: act.ActivityID, kind: 'VISIT', date: TODAY, subject: TAG + ' act edited', next: TODAY, nextAction: 'โทรถาม', reason: 'ลงช่องทางผิด' }, 'SALE');
    ok(r.status === 200, 'แก้ช่องทาง / เรื่อง / นัด', r);
    const a2 = await one('SELECT Kind, Subject, N = CONVERT(CHAR(10), NextDate, 23) FROM dbo.Crm_Activity WHERE ActivityID = @I', { I: act.ActivityID });
    ok(a2.Kind === 'VISIT' && a2.Subject === TAG + ' act edited' && a2.N === TODAY, 'ค่าในฐานเปลี่ยนตามที่แก้', a2);
    ok((await one('SELECT n = COUNT(*) FROM dbo.Crm_ActivityHist WHERE ActivityID = @I', { I: act.ActivityID })).n === 1, 'ค่าเดิมเก็บในประวัติ');
    r = await post('crm/activity/void', { id: act.ActivityID, reason: 'ลงผิดลูกค้า' }, 'SALE');
    ok(r.status === 200, 'ยกเลิกรายการ', r);
    r = await post('crm/activity/edit', { id: act.ActivityID, kind: 'CALL', date: TODAY, subject: TAG + ' act' }, 'SALE');
    ok(r.status === 400, 'รายการที่ยกเลิกแล้วแก้ไม่ได้ (400)', r);

    console.log('5 สัญญาบริการ');
    r = await post('crm/contract', { cid: myCid, title: TAG + ' contract', start: TODAY, end: TODAY, amount: 1000 }, 'SALE');
    ok(r.status === 200 && r.body.id, 'Sale สร้างสัญญา', r);
    const cid0 = r.body.id;
    r = await post('crm/contract', { id: cid0, cid: other, title: TAG + ' contract', start: TODAY, end: TODAY, amount: 1 }, 'SALE');
    ok(r.status === 403, 'แก้สัญญาโดยอ้างลูกค้าคนอื่นไม่ได้ (403)', r);
    r = await post('crm/contract', { id: cid0, cid: myCid, title: TAG + ' contract v2', start: TODAY, end: TODAY, amount: 2500 }, 'SALE');
    ok(r.status === 200, 'แก้ชื่อ / มูลค่าสัญญา', r);
    const c2 = await one('SELECT Title, A = CAST(Amount AS INT) FROM dbo.Cus_ServiceContract WHERE ContractId = @I', { I: cid0 });
    ok(c2.Title === TAG + ' contract v2' && c2.A === 2500, 'ค่าในฐานเปลี่ยนตามที่แก้', c2);
    ok((await one('SELECT n = COUNT(*) FROM dbo.Cus_ServiceContractHist WHERE ContractId = @I', { I: cid0 })).n === 1, 'ค่าเดิมเก็บในประวัติ');
    r = await post('crm/contract-end', { id: cid0 }, 'SALE');
    ok(r.status === 200, 'ปิดสัญญา', r);
    r = await post('crm/contract', { id: cid0, cid: myCid, title: TAG + ' contract v3', start: TODAY, end: TODAY, amount: 1 }, 'SALE');
    ok(r.status === 400, 'สัญญาที่ปิดแล้วแก้ไม่ได้ (400)', r);

    console.log('6 ค่าคอม / นายหน้า');
    const link = await one(`SELECT TOP 1 l.LinkID, l.NotifyVia, l.Remark, AgentNo = a.CustomerNo, UserNo = u.CustomerNo FROM dbo.Cus_AgentLink l
      JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID WHERE l.EndDate IS NULL ORDER BY l.LinkID`);
    if (link) {
      agentOld = link;
      r = await post('crm/agents', { id: link.LinkID, via: 'BOTH', remark: TAG + ' link' }, MGR);
      ok(r.status === 200, 'แก้ช่องทางแจ้ง / หมายเหตุของนายหน้า', r);
      const l2 = await one('SELECT NotifyVia, Remark FROM dbo.Cus_AgentLink WHERE LinkID = @I', { I: link.LinkID });
      ok(l2.NotifyVia === 'BOTH' && l2.Remark === TAG + ' link', 'ค่าในฐานเปลี่ยน', l2);
      r = await post('crm/agents', { id: link.LinkID, via: 'FAX' }, MGR);
      ok(r.status === 400, 'ช่องทางแจ้งไม่ถูกต้อง (400)', r);

      r = await post('crm/commission', { agentNo: link.AgentNo, userNo: link.UserNo, doc: TAG + '-C1', date: TODAY, base: 1000, pct: 5 }, MGR);
      ok(r.status === 200, 'บันทึกค่าคอม', r);
      const cm = await one('SELECT CommID FROM dbo.Cus_Commission WHERE DocNo = @D', { D: TAG + '-C1' });
      if (cm) {
        r = await post('crm/commission', { id: cm.CommID, doc: TAG + '-C1', date: TODAY, base: 2000, pct: 10, wht: 6 }, 'SALE');
        ok(r.status === 403, 'Sale แก้ค่าคอมไม่ได้ (403)', r);
        r = await post('crm/commission', { id: cm.CommID, doc: TAG + '-C1', date: TODAY, base: 2000, pct: 10, wht: 6 }, MGR);
        ok(r.status === 200, 'แก้ค่าคอมที่ยังรออนุมัติ', r);
        const m2 = await one('SELECT A = CAST(CommAmount AS INT), W = CAST(WHTAmount AS INT) FROM dbo.Cus_Commission WHERE CommID = @I', { I: cm.CommID });
        ok(m2.A === 200 && m2.W === 6, 'ยอดค่าคอมคำนวณใหม่ (2,000 × 10% = 200)', m2);
        r = await post('crm/commission-status', { id: cm.CommID, status: 'APPROVED' }, MGR);
        ok(r.status === 200, 'อนุมัติค่าคอม', r);
        r = await post('crm/commission', { id: cm.CommID, doc: TAG + '-C1', date: TODAY, base: 1, pct: 1 }, MGR);
        ok(r.status === 400, 'อนุมัติแล้วแก้ไม่ได้ (400)', r);
      }
    } else console.log('  (ไม่มีความสัมพันธ์นายหน้าที่ยังใช้งาน ข้าม)');

    console.log('7 ดีล : เปิดใหม่ / ยกเลิก');
    const pd = (await get('pipeline/data', 'SALE')).body;
    const lostCode = Object.keys(pd.reasons || {})[0];
    r = await post('pipeline/save', { title: TAG + ' opp1', cid: myCid, value: 1000 }, 'SALE');
    ok(r.status === 200 && r.body.id, 'Sale สร้างดีล', r);
    const o1 = r.body.id;
    r = await post('pipeline/void', { id: o1, reason: '' }, 'SALE');
    ok(r.status === 400, 'ยกเลิกดีลต้องมีเหตุผล (400)', r);
    r = await post('pipeline/void', { id: o1, reason: 'สร้างซ้ำ' }, 'SALE');
    ok(r.status === 200, 'เจ้าของยกเลิกดีลที่ยังเปิดได้', r);
    ok(!(await one('SELECT OppID FROM dbo.Crm_Opportunity WHERE OppID = @I', { I: o1 })), 'ดีลออกจากไปป์ไลน์');
    ok((await one('SELECT n = COUNT(*) FROM dbo.Crm_OppVoid WHERE OppID = @I', { I: o1 })).n === 1, 'ดีลที่ยกเลิกเก็บใน Crm_OppVoid');

    r = await post('pipeline/save', { title: TAG + ' opp2', cid: myCid, value: 1000 }, 'SALE');
    const o2 = r.body.id;
    const st0 = (await one('SELECT Stage FROM dbo.Crm_Opportunity WHERE OppID = @I', { I: o2 })).Stage;
    r = await post('pipeline/stage', { id: o2, stage: 'LOST', reason: lostCode, note: TAG }, 'SALE');
    ok(r.status === 200, 'ปิดดีลเป็นไม่ได้งาน', r);
    r = await post('pipeline/reopen', { id: o2, reason: 'ลูกค้ากลับมาคุย' }, 'SALE');
    ok(r.status === 403, 'Sale เปิดดีลที่ปิดแล้วไม่ได้ (403)', r);
    r = await post('pipeline/void', { id: o2, reason: 'x' }, 'SALE');
    ok(r.status === 400, 'Sale ยกเลิกดีลที่ปิดแล้วไม่ได้ (400)', r);
    r = await post('pipeline/reopen', { id: o2, reason: '' }, MGR);
    ok(r.status === 400, 'เปิดดีลใหม่ต้องมีเหตุผล (400)', r);
    r = await post('pipeline/reopen', { id: o2, reason: 'ลูกค้ากลับมาคุย' }, MGR);
    ok(r.status === 200 && r.body.stage === st0, 'ผู้จัดการเปิดดีลกลับไปขั้นก่อนปิด (' + st0 + ')', r);
    const o2r = await one('SELECT Stage, L = LostReasonCode FROM dbo.Crm_Opportunity WHERE OppID = @I', { I: o2 });
    ok(o2r.Stage === st0 && !o2r.L, 'ล้างเหตุผลไม่ได้งาน', o2r);
    r = await post('pipeline/reopen', { id: o2, reason: 'ซ้ำ' }, MGR);
    ok(r.status === 400, 'ดีลที่ยังเปิดอยู่เปิดใหม่ไม่ได้ (400)', r);

    console.log('8 บันทึกติดตาม Recall');
    const rd = (await get('recall/data', 'SALE')).body;
    const rid = (rd.rows || []).map(x => x[0])[0];
    if (rid) {
      r = await post('recall/logs', { ids: [rid], date: rd.asof, ch: 'PHONE', res: 'INTERESTED', note: TAG + ' log' }, 'SALE');
      ok(r.status === 200, 'บันทึกการติดตาม', r);
      const lg = await one('SELECT LogID FROM dbo.Rc_ContactLog WHERE Note = @N', { N: TAG + ' log' });
      const L = ((await get('recall/data', 'SALE')).body.logs || []).find(x => x.id === lg.LogID);
      ok(L && L.canEdit === true, 'บันทึกของตัวเองแก้ได้ (canEdit)', L);
      r = await post('recall/logs-edit', { id: lg.LogID, ch: 'EMAIL', note: TAG + ' log' }, 'STAFF', 'ทดสอบแก้ ฝ่ายอื่น');
      ok(r.status >= 400, 'ผู้อื่นแก้ไม่ได้', r);
      r = await post('recall/logs-edit', { id: lg.LogID, person: 'คุณทดสอบ', ch: 'EMAIL', next: rd.asof, note: TAG + ' log edited', reason: 'ลงช่องทางผิด' }, 'SALE');
      ok(r.status === 200 && r.body.n === 1, 'แก้ช่องทาง / ผู้ติดต่อ / บันทึก', r);
      const l2 = await one('SELECT Channel, ContactPerson, Note FROM dbo.Rc_ContactLog WHERE LogID = @I', { I: lg.LogID });
      ok(l2.Channel === 'EMAIL' && l2.ContactPerson === 'คุณทดสอบ' && l2.Note === TAG + ' log edited', 'ค่าในฐานเปลี่ยนตามที่แก้', l2);
      r = await post('recall/logs-void', { id: lg.LogID, reason: '' }, 'SALE');
      ok(r.status === 400, 'ลบต้องมีเหตุผล (400)', r);
      r = await post('recall/logs-void', { id: lg.LogID, reason: 'ลงผิดเครื่อง' }, 'SALE');
      ok(r.status === 200, 'ลบบันทึกที่ลงผิด', r);
      ok(!(await one('SELECT LogID FROM dbo.Rc_ContactLog WHERE LogID = @I', { I: lg.LogID })), 'บันทึกออกจากตาราง');
      ok((await one('SELECT n = COUNT(*) FROM dbo.Rc_ContactLogHist WHERE LogID = @I', { I: lg.LogID })).n === 2, 'แก้ + ลบ เก็บในประวัติ 2 แถว');
    } else console.log('  (Sale ทดสอบไม่มีงาน Recall ข้าม)');
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    try {
      if (agentOld) await p.request().input('I', agentOld.LinkID).input('V', agentOld.NotifyVia).input('R', agentOld.Remark)
        .query('UPDATE dbo.Cus_AgentLink SET NotifyVia = @V, Remark = @R WHERE LinkID = @I');
      await cleanup(p);
    } catch (e) { fail++; console.log('  FAIL ลบข้อมูลทดสอบ', e.message); }
    console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
