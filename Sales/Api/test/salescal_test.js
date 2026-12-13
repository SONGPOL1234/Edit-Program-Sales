require('./_auth');
/* KPI เซลล์สอบเทียบตามแบบประเมิน (Database/Kpi_SalesCal.sql, /api/ops/salescal, /api/crm/salescal ...)
   โค้ดอยู่ที่ modules/kpi/salescal.js (รายงาน) และ modules/kpi/salescalInput.js (กรอก ต่อไว้ใต้ /api/crm)
   ใช้ลูกค้า C00003 (ผู้ดูแล = เซลล์ของผู้ใช้ทดสอบ SALE) ลบข้อมูล ZZT ที่สร้างทุกครั้ง
   รัน : npm run test:salescal */
const { sql, pool } = require('../db');
const { evaluate, partDE } = require('../modules/kpi/salescal');
const HRY = 2023;   // ปีทดสอบ Part D/E (ไม่มีเดือนที่ปิดผล)
const ORIGIN = process.env.BASE_URL || 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const USERS = { SALE: 'ทดสอบ KPI สอบเทียบ เซลล์', MGR: 'ทดสอบ KPI สอบเทียบ ผู้จัดการ', ADMIN: 'ทดสอบ KPI สอบเทียบ ผู้ดูแล' };
const ROLES = { SALE: 'SALE', MGR: 'SALES_MGR', ADMIN: 'ADMIN' };
const call = (path, who, post) => fetch(ORIGIN + '/api' + path, {
  method: post ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent(USERS[who]), 'X-Roles': ROLES[who] },
  body: post ? JSON.stringify(post) : undefined,
}).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const CID = 'C00003', OTHER = 'C00011';
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const Y = +today.slice(0, 4), M = +today.slice(5, 7);

async function cleanup(p) {
  await p.request().query(`
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_OnSiteJob j ON h.Tbl = 'ONSITE' AND h.RowId = j.JobId WHERE j.Note LIKE N'ZZT%';
    DELETE dbo.Kpi_OnSiteJob WHERE Note LIKE N'ZZT%';
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_RoadMap r ON h.Tbl = 'ROADMAP' AND h.RowId = r.TopicId WHERE r.Topic LIKE N'ZZT%';
    DELETE dbo.Kpi_RoadMap WHERE Topic LIKE N'ZZT%';
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.St_CertDelivery c ON h.Tbl = 'CERT' AND h.RowId = c.DeliveryID WHERE c.CertNo LIKE N'ZZT%';
    DELETE dbo.St_CertDelivery WHERE CertNo LIKE N'ZZT%';
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_Complaint k ON h.Tbl = 'COMPLAINT' AND h.RowId = k.ComplaintID WHERE k.Description LIKE N'ZZT%';
    DELETE dbo.Kpi_Complaint WHERE Description LIKE N'ZZT%';
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_HrMonth m ON h.Tbl = 'HR' AND h.RowId = m.HrId WHERE m.KpiYear = ${HRY};
    DELETE dbo.Kpi_SalesCalHist WHERE Tbl = 'HR' AND Reason LIKE N'ZZT%';
    DELETE dbo.Kpi_SalesCalHist WHERE Tbl = 'HRRULE' AND Reason LIKE N'ZZT%';
    DELETE dbo.Kpi_HrMonth WHERE KpiYear = ${HRY};
    DELETE dbo.Kpi_HrYear WHERE KpiYear = ${HRY};`);
}

(async () => {
  const p = await pool();
  await cleanup(p);
  const sale = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
  try {
    console.log('เกณฑ์ระดับตามแบบประเมิน');
    {
      /* 1.1 เทียบเฉพาะเดือนที่จบแล้ว : เดือน 2 (ยังไม่จบ) ไม่นับ */
      const z = () => Array(12).fill(null);
      const m = { REV: z(), BASE: z(), NEW: z(), CERT: z(), CMP: z(), OS_OK: z(), OS_ALL: z(), RM_DONE: z(), RM_DUE: z(), RC_FOL: z(), RC_DUE: z() };
      m.REV[0] = 120; m.BASE[0] = 100; m.REV[1] = 1000; m.BASE[1] = 1;
      const e = evaluate(m, { BCUST: 20, LOST: 1 }, 1);
      ok(e.topics[0].rate === 0.2 && e.topics[0].grade === 'A' && e.topics[2].grade === 'A', '1.1 โต 20% (เฉพาะเดือนที่จบ) = A · เสีย 5% = A', e.topics[0]);
    }
    {
      /* ครบ 8 หัวข้อ : 3/20 = 15% ได้ระดับ 4 (B) ตามเกณฑ์ <20-15% */
      const z = () => Array(12).fill(null);
      const m = { REV: z(), BASE: z(), NEW: z(), CERT: z(), CMP: z(), OS_OK: z(), OS_ALL: z(), RM_DONE: z(), RM_DUE: z(), RC_FOL: z(), RC_DUE: z() };
      m.REV[0] = 1000; m.BASE[0] = 1000; m.NEW[0] = 3; m.CERT[0] = 2.5; m.CMP[0] = 1.1; m.OS_ALL[0] = 2; m.OS_OK[0] = 1;
      m.RM_DUE[0] = 10; m.RM_DONE[0] = 9; m.RC_DUE[0] = 10; m.RC_FOL[0] = 6;
      const e = evaluate(m, { BCUST: 20, LOST: 3 }, 1);
      const g = Object.fromEntries(e.topics.map(x => [x.t, x.grade]));
      ok(g['1.1'] === 'E' && g['1.2'] === 'B' && g['1.3'] === 'C', '1.1 โต 0% = E · ใหม่ 15% = B · เสีย 15% = C', g);
      ok(g['2.1'] === 'A' && g['2.2'] === 'B', 'Cert ผิด 0.25% = A · Complaint 0.11% = B (0.10-0.20%)', g);
      ok(g['2.3'] === 'C' && g['3.1'] === 'B' && g['4.1'] === 'E', 'On-site ไม่ครบ 1 งาน = C · Road Map 90% = B · Recall 60% = E', g);
      ok(e.have === 8 && e.kpi70 === Math.round((1 * 6 + 4 * 2 + 3 * 2 + 5 * 0.8 + 4 * 0.8 + 3 * 0.8 + 4 * 0.8 + 1 * 0.8) / 70 * 70 * 10) / 10, 'คะแนนบนฐาน 70', e.kpi70);
      const e2 = evaluate({ ...m, RM_DUE: z(), RM_DONE: z(), RC_DUE: z(), RC_FOL: z() }, { BCUST: 0 }, 1);
      ok(e2.have === 4 && e2.topics[6].grade === null, 'หัวข้อที่ไม่มีข้อมูลไม่นับ (ไม่ใช่ศูนย์)', e2.have);
      const e3 = evaluate({ ...m, OS_ALL: z(), OS_OK: z() }, { BCUST: 20, LOST: 3 }, 1);
      ok(e3.topics[5].grade === 'A' && e3.topics[5].result === 0 && e3.have === 8, 'ไม่มีงาน On-site = ไม่ครบ 0 งาน ได้ A ตามแบบประเมิน', e3.topics[5]);

      /* Part D/E : ระดับ = 10 − จำนวนขั้น (2.5, 5, … 25) ที่น้อยกว่าคะแนนที่ถูกตัด  เกิน 25 = 0 */
      const F = [['Late', 'D', 1], ['SickNoCert', 'D', 2], ['UnpaidNoAdv', 'D', 4], ['WarnVerbal', 'E', 5], ['WarnWritten', 'E', 10]].map(([code, part, factor]) => ({ code, part, factor, label: code, unit: '' }));
      const hz = () => { const h = {}; for (const c of ['Late', 'SickCert', 'SickNoCert', 'BizAdv', 'BizNoAdv', 'UnpaidAdv', 'UnpaidNoAdv', 'OtherLeave', 'Vacation', 'Ordain', 'WarnVerbal', 'WarnWritten', 'Suspend']) h[c] = z(); return h; };
      const lv = set => { const h = hz(); for (const [c, v] of Object.entries(set)) h[c][0] = v; return partDE(h, F, 12); };
      ok(lv({}).level === 10 && lv({}).score30 === 30, 'ไม่ถูกตัด = ระดับ 10 = 30 คะแนน', lv({}));
      ok(lv({ Late: 2.5 }).level === 10 && lv({ Late: 3 }).level === 9, 'ถูกตัด 2.5 ยังระดับ 10 · 3 = ระดับ 9', [lv({ Late: 2.5 }).level, lv({ Late: 3 }).level]);
      ok(lv({ SickNoCert: 2, WarnVerbal: 1 }).cut === 9 && lv({ SickNoCert: 2, WarnVerbal: 1 }).level === 7, 'ไม่มีใบแพทย์ 2 วัน (×2) + ตักเตือน 1 ครั้ง (×5) = ตัด 9 ระดับ 7', lv({ SickNoCert: 2, WarnVerbal: 1 }));
      ok(lv({ WarnWritten: 2.5 }).level === 1 && lv({ WarnWritten: 3 }).level === 0, 'ตัด 25 = ระดับ 1 · เกิน 25 = 0', [lv({ WarnWritten: 2.5 }).level, lv({ WarnWritten: 3 }).level]);
      ok(lv({ Vacation: 4 }).cut === 0 && lv({ Vacation: 4 }).vacLeft === 8, 'ลาพักร้อนไม่ตัด และคิดวันคงเหลือ', lv({ Vacation: 4 }));
      ok(partDE(null, F, null) === null, 'ยังไม่กรอก = ยังไม่มีผล', null);
    }

    console.log('สิทธิ์');
    let r = await call('/ops/salescal', 'SALE');
    ok(r.status === 403, 'Sale เปิดรายงาน KPI ใน /ops/ ไม่ได้', r.status);
    r = await call('/ops/salescal?year=1990', 'MGR');
    ok(r.status === 400, 'ปีผิด = 400', r.body);
    r = await call('/ops/salescal?year=' + Y, 'MGR');
    ok(r.status === 200 && r.body.topics.length === 8 && r.body.rows.length === 11 && r.body.sales.length > 0, 'ผู้จัดการเห็นรายงานทั้งปี', { status: r.status, n: r.body.sales && r.body.sales.length });
    const base = (r.body.sales || []).find(x => x.name === sale);
    ok(base && base.topics.length === 8 && base.m.REV.length === 12, 'มีเซลล์ของผู้ใช้ทดสอบ', sale);
    const at = (b, c) => +(b.m[c][M - 1] || 0);

    console.log('งาน On-site');
    r = await call('/crm/onsite', 'SALE', { date: today, cid: OTHER, chk: {}, note: 'ZZT x' });
    ok(r.status === 403, 'Sale บันทึกงานของลูกค้าที่ไม่ได้ดูแลไม่ได้', r.status);
    r = await call('/crm/onsite', 'SALE', { date: today, cid: CID, sale: 'ใครก็ได้', chk: { date: true, pin: true, train: true, list: true, other: true }, note: 'ZZT ครบ' });
    ok(r.status === 200 && r.body.id, 'Sale บันทึกงานครบ 5 ข้อ', r.body);
    const fullId = r.body.id;
    const row = (await p.request().input('Id', sql.Int, fullId).query('SELECT SaleName FROM dbo.Kpi_OnSiteJob WHERE JobId = @Id')).recordset[0];
    ok(row && row.SaleName === sale, 'ชื่อเซลล์เป็นของผู้บันทึกเสมอ', row);
    r = await call('/crm/onsite', 'SALE', { date: today, cid: CID, chk: { date: true, pin: true }, note: 'ZZT ไม่ครบ' });
    const halfId = r.body.id;
    ok(r.status === 200, 'งานที่เตรียมไม่ครบ', r.body);
    const past = `${Y}-${String(M).padStart(2, '0')}-01`;
    if (past < today) {
      r = await call('/crm/onsite', 'SALE', { date: past, cid: CID, chk: {}, note: 'ZZT ย้อน' });
      const pastId = r.body.id;
      r = await call('/crm/onsite', 'SALE', { id: pastId, date: past, cid: CID, chk: { date: true }, note: 'ZZT ย้อน' });
      ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'แก้งานที่ผ่านวันออกงานแล้วต้องมีเหตุผล', r.body);
      r = await call('/crm/onsite', 'SALE', { id: pastId, date: past, cid: CID, chk: { date: true }, note: 'ZZT ย้อน', reason: 'ลืมติ๊ก' });
      ok(r.status === 200, 'ใส่เหตุผลแล้วแก้ได้', r.body);
      const h = (await p.request().input('Id', sql.Int, pastId).query("SELECT n = COUNT(*) FROM dbo.Kpi_SalesCalHist WHERE Tbl = 'ONSITE' AND RowId = @Id AND Action = 'EDIT' AND OldJson LIKE N'%ChkDate%'")).recordset[0].n;
      ok(h === 1, 'เก็บค่าเดิมใน Kpi_SalesCalHist', h);
      r = await call('/crm/onsite-void', 'SALE', { id: pastId, reason: '' });
      ok(r.status === 400, 'ยกเลิกต้องมีเหตุผล', r.body);
      r = await call('/crm/onsite-void', 'SALE', { id: pastId, reason: 'บันทึกซ้ำ' });
      ok(r.status === 200, 'ยกเลิกงานได้', r.body);
    }
    const closed = (await p.request().query("SELECT TOP 1 D = CONVERT(CHAR(10), DATEFROMPARTS(KpiYear, KpiMonth, 1), 23) FROM dbo.Kpi_MonthGate WHERE Status = 'C'")).recordset[0];
    if (closed) {
      r = await call('/crm/onsite', 'MGR', { date: closed.D, cid: CID, chk: {}, note: 'ZZT ปิด' });
      ok(r.status === 400 && /ปิดผล KPI/.test(r.body.error), 'เดือนที่ปิดผล KPI บันทึกไม่ได้', r.body);
    }
    r = await call('/crm/onsite', 'MGR', { id: fullId, date: today, cid: CID, sale, chk: { date: true, pin: true, train: true, list: true, other: true }, note: 'ZZT ครบ', reason: 'x' });
    ok(r.status === 200, 'ผู้จัดการแก้งานของเซลล์ได้', r.body);
    r = await call('/crm/salescal?year=' + Y, 'SALE');
    ok(r.status === 200 && r.body.onsite.some(x => x.id === fullId && x.ok && x.canEdit) && r.body.onsite.every(x => x.sale === sale), 'Sale เห็นเฉพาะงานของตัวเอง', r.body.onsite && r.body.onsite.length);

    console.log('Road Map QA');
    r = await call('/crm/roadmap', 'SALE', { year: Y, sale, topic: 'ZZT หัวข้อ', month: M });
    ok(r.status === 403, 'Sale ตั้งหัวข้อเองไม่ได้', r.status);
    r = await call('/crm/roadmap', 'MGR', { year: Y, sale, topic: 'ZZT หัวข้อ 1', month: M, done: today });
    const t1 = r.body.id;
    ok(r.status === 200 && t1, 'ผู้จัดการตั้งหัวข้อที่อบรมแล้ว', r.body);
    r = await call('/crm/roadmap', 'ADMIN', { year: Y, sale, topic: 'ZZT หัวข้อ 2', month: M });
    ok(r.status === 200, 'ผู้ดูแลระบบตั้งหัวข้อที่ยังไม่อบรม', r.body);
    r = await call('/crm/roadmap', 'MGR', { year: Y, sale, topic: 'ZZT หัวข้อ 1', month: M });
    ok(r.status === 400 && /มีอยู่แล้ว/.test(r.body.error), 'หัวข้อซ้ำไม่ได้', r.body);
    r = await call('/crm/roadmap', 'MGR', { year: Y, sale, topic: 'ZZT หัวข้อ 3', month: M, done: `${Y + 1}-01-01` });
    ok(r.status === 400, 'วันที่อบรมในอนาคตไม่ได้', r.body);
    r = await call('/crm/roadmap', 'MGR', { id: t1, year: Y, sale, topic: 'ZZT หัวข้อ 1', month: M, done: today, note: 'แก้' });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'แก้หัวข้อเดิมต้องมีเหตุผล', r.body);
    r = await call('/crm/roadmap', 'MGR', { year: Y, sale: 'ไม่มีคนนี้', topic: 'ZZT หัวข้อ 4', month: M });
    ok(r.status === 400, 'ชื่อเซลล์ต้องอยู่ในทะเบียน', r.body);

    console.log('Cert ผิดจากฝ่ายขาย');
    const ids = (await p.request().input('D', sql.Date, today).input('C', sql.NVarChar(20), CID).query(`
      INSERT dbo.St_CertDelivery (CalID, ReceiveNo, CertNo, CustomerID, SentDate, Channel, IsVoid, VoidReason, CreatedBy)
      OUTPUT inserted.DeliveryID
      VALUES ('PCAL70012', 'RN06561/26', 'ZZT-CERT-1', @C, @D, 'EMAIL', 1, N'ZZT ชื่อบนใบผิด', N'ZZT'),
             ('PCAL70013', 'RN06561/26', 'ZZT-CERT-2', @C, @D, 'EMAIL', 0, NULL, N'ZZT')`)).recordset.map(x => x.DeliveryID);
    r = await call('/crm/cert-cause', 'SALE', { id: ids[0], sales: true });
    ok(r.status === 403, 'Sale ระบุสาเหตุไม่ได้', r.status);
    r = await call('/crm/cert-cause', 'MGR', { id: ids[1], sales: true });
    ok(r.status === 400 && /ยกเลิกแล้ว/.test(r.body.error), 'รายการที่ไม่ได้ยกเลิกระบุไม่ได้', r.body);
    r = await call('/crm/cert-cause', 'MGR', { id: ids[0], sales: true });
    ok(r.status === 200, 'ผู้จัดการระบุว่าผิดจากฝ่ายขาย (ยอด = ราคาเครื่อง)', r.body);
    r = await call('/crm/cert-cause', 'MGR', { id: ids[0], sales: true, value: 1000 });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'เปลี่ยนค่าที่ระบุแล้วต้องมีเหตุผล', r.body);
    r = await call('/crm/salescal?year=' + Y, 'MGR');
    const c0 = (r.body.certs || []).find(x => x.id === ids[0]);
    ok(c0 && c0.sales === true && c0.item === 4362 && !(r.body.certs || []).some(x => x.id === ids[1]), 'หน้ากรอกแสดงเฉพาะที่ยกเลิก พร้อมราคาเครื่อง', c0);

    console.log('Complaint มูลค่างาน');
    r = await call('/crm/complaint', 'MGR', { date: today, cid: CID, category: 'WRONG_PRICE', text: 'ZZT เสนอราคาผิด', status: 'OPEN' });
    ok(r.status === 200, 'รับเรื่องร้องเรียน', r.body);
    const cp = (await p.request().query("SELECT ComplaintID FROM dbo.Kpi_Complaint WHERE Description = N'ZZT เสนอราคาผิด'")).recordset[0].ComplaintID;
    r = await call('/crm/complaint', 'MGR', { id: cp, status: 'CLOSED', cause: 'ใส่ราคาผิด', sales: true, value: -5 });
    ok(r.status === 400, 'มูลค่าติดลบไม่ได้ (ยังไม่บันทึก)', r.body);
    const st = (await p.request().input('Id', sql.Int, cp).query('SELECT Status FROM dbo.Kpi_Complaint WHERE ComplaintID = @Id')).recordset[0].Status;
    ok(st === 'OPEN', 'ค่าผิดไม่ทำให้ปิดเรื่องไปก่อน', st);
    r = await call('/crm/complaint', 'MGR', { id: cp, status: 'CLOSED', cause: 'ใส่ราคาผิด', sales: true, value: 2500, rn: 'RN06561/26' });
    ok(r.status === 200, 'ปิดเรื่องพร้อมมูลค่างาน', r.body);
    r = await call('/crm/quality', 'MGR');
    const cq = (r.body.complaints || []).find(x => x.id === cp);
    ok(cq && cq.value === 2500 && cq.rn === 'RN06561/26' && cq.sales === true, 'ข้อร้องเรียนแสดงมูลค่างานและเลขรับงาน', cq);

    console.log('รายงานรวมใน /ops/ และสกอร์การ์ด');
    r = await call('/ops/salescal?year=' + Y, 'MGR');
    const now = (r.body.sales || []).find(x => x.name === sale);
    ok(now && at(now, 'OS_ALL') - at(base, 'OS_ALL') === 2 && at(now, 'OS_OK') - at(base, 'OS_OK') === 1, 'On-site : 2 งาน ครบ 1', now && [at(now, 'OS_ALL'), at(now, 'OS_OK')]);
    ok(now && at(now, 'RM_DUE') - at(base, 'RM_DUE') === 2 && at(now, 'RM_DONE') - at(base, 'RM_DONE') === 1, 'Road Map : ถึงกำหนด 2 อบรม 1', now && [at(now, 'RM_DUE'), at(now, 'RM_DONE')]);
    ok(now && at(now, 'CERT') - at(base, 'CERT') === 4362, 'Cert ผิด = ราคาเครื่อง 4,362', now && at(now, 'CERT'));
    ok(now && at(now, 'CMP') - at(base, 'CMP') === 2500, 'Complaint = มูลค่าที่ระบุ 2,500', now && at(now, 'CMP'));
    ok(now && now.topics[5].result >= 1 && now.topics[5].grade, 'ข้อ 2.3 มีงานที่เตรียมไม่ครบ', now && now.topics[5]);
    r = await call('/crm/cert-cause', 'MGR', { id: ids[0], sales: false, reason: 'ตรวจแล้วเป็นของแล็บ' });
    ok(r.status === 200, 'เปลี่ยนเป็นไม่ใช่ฝ่ายขาย', r.body);
    r = await call('/ops/salescal?year=' + Y, 'MGR');
    const now2 = (r.body.sales || []).find(x => x.name === sale);
    ok(now2 && at(now2, 'CERT') === at(base, 'CERT'), 'ไม่ใช่ฝ่ายขาย = ไม่นับ', now2 && at(now2, 'CERT'));
    const sc = (await p.request().input('From', sql.Date, `${Y}-${String(M).padStart(2, '0')}-01`).input('To', sql.Date, today).input('SaleName', sql.NVarChar(100), sale)
      .execute('dbo.sp_Kpi_Actual')).recordset.filter(x => x.SaleName === sale && /^SC_/.test(x.KpiCode));
    const os = sc.find(x => x.KpiCode === 'SC_ONSITE'), rm = sc.find(x => x.KpiCode === 'SC_ROAD');
    ok(os && +os.Denominator >= 2 && rm && +rm.Denominator >= 2, 'สกอร์การ์ด (sp_Kpi_Actual) มีรหัส SC_*', sc.map(x => x.KpiCode));
    const def = (await p.request().query("SELECT n = COUNT(*) FROM dbo.Kpi_GroupKpi WHERE GroupCode = 'G1' AND KpiCode LIKE 'SC[_]%' AND Weight = 0")).recordset[0].n;
    ok(def === 8, 'นิยาม 8 หัวข้อในกลุ่ม 1 น้ำหนัก 0 (ไม่เปลี่ยนเกรดเดิม)', def);
    r = await call('/ops/modules?from=' + today + '&to=' + today, 'MGR');
    ok(r.status === 200 && (r.body.edits || []).some(x => x.mod === 'crm' && x.tbl === 'CERT' && x.action === 'MARK'), 'การแก้ขึ้นในรายงานแต่ละโมดูล', (r.body.edits || []).filter(x => x.mod === 'crm').slice(0, 3));
    ok(halfId > 0, 'id งานที่ไม่ครบ', halfId);

    console.log('Part D/E หยุดงานและวินัย');
    r = await call('/crm/hr', 'SALE', { year: HRY, sale, months: [{ m: 1, Late: 1 }] });
    ok(r.status === 403, 'Sale กรอกเองไม่ได้', r.status);
    r = await call('/crm/hr', 'MGR', { year: HRY, sale, months: [{ m: 1, Late: -1 }] });
    ok(r.status === 400, 'จำนวนติดลบไม่ได้', r.body);
    r = await call('/crm/hr', 'MGR', { year: HRY, sale, months: [{ m: 2, SickCert: 20, Vacation: 12 }] });
    ok(r.status === 400 && /31/.test(r.body.error), 'หยุดงานรวมเกิน 31 วันในเดือนไม่ได้', r.body);
    r = await call('/crm/hr', 'MGR', { year: HRY, sale, vacRight: 12, months: [{ m: 1, Late: 2, SickNoCert: 1 }, { m: 3, WarnVerbal: 1, Vacation: 3 }, { m: 4 }] });
    ok(r.status === 200 && r.body.changed === 2, 'ผู้จัดการบันทึก 2 เดือน (เดือนที่ว่างไม่สร้างแถว)', r.body);
    r = await call('/crm/hr', 'MGR', { year: HRY, sale, months: [{ m: 1, Late: 3, SickNoCert: 1 }] });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'แก้เดือนที่บันทึกแล้วต้องมีเหตุผล', r.body);
    r = await call('/crm/hr', 'ADMIN', { year: HRY, sale, months: [{ m: 1, Late: 3, SickNoCert: 1 }], reason: 'ZZT แก้ตามใบลา' });
    ok(r.status === 200 && r.body.changed === 1, 'ใส่เหตุผลแล้วแก้ได้', r.body);
    const hh = (await p.request().query("SELECT n = COUNT(*) FROM dbo.Kpi_SalesCalHist WHERE Tbl = 'HR' AND Reason = N'ZZT แก้ตามใบลา' AND OldJson LIKE '%\"Late\":2%'")).recordset[0].n;
    ok(hh === 1, 'ค่าเดิมเก็บในประวัติ', hh);
    if (closed) {
      const [cy, cm] = closed.D.split('-').map(Number);
      r = await call('/crm/hr', 'MGR', { year: cy, sale, months: [{ m: cm, Late: 1 }] });
      ok(r.status === 400 && /ปิดผล KPI/.test(r.body.error), 'เดือนที่ปิดผล KPI แก้ไม่ได้', r.body);
    }
    r = await call('/crm/hr?year=' + HRY + '&sale=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(r.status === 200 && r.body.sale === sale && r.body.months[0].Late === 3 && !r.body.canEdit, 'Sale ดูได้เฉพาะของตัวเอง แก้ไม่ได้', r.body.sale);
    r = await call('/ops/salescal?year=' + HRY, 'MGR');
    const hp = (r.body.sales || []).find(x => x.name === sale);
    /* ตัด : สาย 3 × 1 + ไม่มีใบแพทย์ 1 × 2 + ตักเตือน 1 × 5 = 10 → ระดับ 7 → 21 คะแนน */
    ok(hp && hp.de && hp.de.dCut === 5 && hp.de.eCut === 5 && hp.de.cut === 10 && hp.de.level === 7 && hp.de.score30 === 21, 'รายงาน : ตัด 10 ระดับ 7 ได้ 21 / 30', hp && hp.de);
    ok(hp && hp.de.vacRight === 12 && hp.de.vacLeft === 9, 'สิทธิ์ลาพักร้อน 12 ใช้ 3 เหลือ 9', hp && hp.de);
    ok(hp && (hp.kpi70 == null ? hp.total === null : Math.abs(hp.total - (hp.kpi70 + 21)) <= 0.1), 'รวม 100 = KPI 70 + Part D/E', hp && [hp.kpi70, hp.total]);
    const f0 = (await p.request().query("SELECT Factor FROM dbo.Kpi_HrFactor WHERE Code = 'Late'")).recordset[0].Factor;
    r = await call('/crm/hr-factor', 'MGR', { factors: [{ code: 'Late', factor: 2 }] });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'เปลี่ยนตัวคูณต้องมีเหตุผล', r.body);
    r = await call('/crm/hr-factor', 'ADMIN', { factors: [{ code: 'Late', factor: 2 }], reason: 'ZZT' });
    ok(r.status === 403, 'ผู้ดูแลระบบเปลี่ยนตัวคูณไม่ได้ (ผู้จัดการเท่านั้น)', r.status);
    r = await call('/crm/hr-factor', 'MGR', { factors: [{ code: 'Late', factor: 2 }], reason: 'ZZT ทดสอบ' });
    const r2 = await call('/ops/salescal?year=' + HRY, 'MGR');
    const hp2 = (r2.body.sales || []).find(x => x.name === sale);
    ok(r.status === 200 && hp2 && hp2.de.cut === 13 && hp2.de.level === 5, 'ตัวคูณสายเป็น 2 : ตัด 13 ระดับ 5', hp2 && hp2.de);
    await call('/crm/hr-factor', 'MGR', { factors: [{ code: 'Late', factor: Number(f0) }], reason: 'ZZT คืนค่า' });
    r = await call('/crm/hr', 'MGR', { year: HRY, sale, months: [{ m: 1 }, { m: 3 }], reason: 'ZZT ล้าง' });
    ok(r.status === 200 && r.body.changed === 2, 'ใส่ 0 ทั้งเดือน = ลบเดือนนั้น', r.body);
  } catch (e) {
    ok(false, 'ไม่คาดคิด', e.stack);
  } finally {
    await cleanup(p);
    const left = (await p.request().query(`SELECT n = (SELECT COUNT(*) FROM dbo.Kpi_OnSiteJob WHERE Note LIKE N'ZZT%') + (SELECT COUNT(*) FROM dbo.Kpi_RoadMap WHERE Topic LIKE N'ZZT%')
      + (SELECT COUNT(*) FROM dbo.St_CertDelivery WHERE CertNo LIKE N'ZZT%') + (SELECT COUNT(*) FROM dbo.Kpi_Complaint WHERE Description LIKE N'ZZT%')`)).recordset[0].n;
    ok(left === 0, 'ลบข้อมูลทดสอบหมด', left);
  }
  console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  process.exit(fail ? 1 : 0);
})();
