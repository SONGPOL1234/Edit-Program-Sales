require('./_auth');
/* KPI เซลล์สอบเทียบตามแบบประเมิน (Database/Kpi_SalesCal.sql, /api/ops/salescal, /api/crm/salescal ...)
   โค้ดอยู่ที่ modules/kpi/salescal.js (รายงาน) และ modules/kpi/salescalInput.js (กรอก ต่อไว้ใต้ /api/crm)
   ใช้ลูกค้า C00003 (ผู้ดูแล = เซลล์ของผู้ใช้ทดสอบ SALE) ลบข้อมูล ZZT ที่สร้างทุกครั้ง
   รัน : npm run test:salescal */
const { sql, pool } = require('../db');
const { evaluate, partDE, minSurvey, TOPICS, JD } = require('../modules/kpi/salescal');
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

/* หน้า KPI sales กลุ่ม 1 ใช้ 9 หัวข้อตั้งแต่ปี 2027 (Database/Kpi_SalesCal_2027.sql) */
async function formCard(p) {
  console.log('สกอร์การ์ดกลุ่ม 1 ใช้ 9 หัวข้อตั้งแต่ปี 2027');
  const CODE = { '1.1': 'SC_REV', '1.2': 'SC_NEW', '1.3': 'SC_LOST', '2.1': 'SC_CERT', '2.2': 'SC_CMP', '2.3': 'SC_ONSITE', '2.4': 'SC_CSAT', '3.1': 'SC_ROAD', '4.1': 'SC_RCFOL' };
  /* เกณฑ์ใน SQL ต้องตรงกับหน้าแบบประเมินทุกจุดตัด รวมค่าที่เกินจุดตัดนิดเดียว */
  const cases = [];
  for (const d of TOPICS) {
    const cuts = d.kind === 'count' ? [0, 1, 2, 3, 4, 5] : [0, 0.001, 0.0025, 0.002, 0.004, 0.005, 0.008, 0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.7, 0.8, 0.85, 0.9, 1, 1.3]
      .flatMap(v => [v - 0.0001, v, v + 0.00004]).filter(v => v >= 0);
    for (const v of cuts) cases.push({ c: CODE[d.t], num: d.kind === 'count' ? v : Math.round((d.t === '1.1' ? 1 + v : v) * 1e6), den: d.kind === 'count' ? 9 : 1e6, want: d.tier(v) });
  }
  const lv = (await p.request().input('J', sql.NVarChar(sql.MAX), JSON.stringify(cases)).query(`
    SELECT c, num, want, got = dbo.fn_Kpi_FormLevel(c, num, den) FROM OPENJSON(@J) WITH (c VARCHAR(20), num DECIMAL(18,2), den DECIMAL(18,2), want INT)`)).recordset;
  const off = lv.filter(x => x.want !== x.got);
  ok(lv.length > 300 && !off.length, 'เกณฑ์ A-E ใน SQL ตรงกับแบบประเมินทุกจุดตัด', off.slice(0, 5));

  const get = (path, who) => fetch(ORIGIN + path, { headers: { 'X-User': encodeURIComponent(USERS[who]), 'X-Roles': ROLES[who] } }).then(r => r.json());
  const g1 = b => b.lines.filter(x => x.group === 'G1');
  const next = await get('/api/crm/scorecard?from=2027-01-01&to=2027-01-31', 'MGR');
  const one = g1(next).filter(x => x.sale === g1(next)[0].sale);
  ok(one.length === 9 && one.every(x => x.form && /^SC_/.test(x.code)), 'ม.ค. 2027 กลุ่ม 1 มี 9 หัวข้อเท่านั้น', one.map(x => x.code));
  ok(Math.abs(one.reduce((s, x) => s + x.weight, 0) - 100) < 0.011, 'น้ำหนัก 9 หัวข้อรวม 100', one.map(x => x.weight));
  ok(next.lines.every(x => x.group === 'G1') && next.people.every(x => x.group === 'G1'), 'สกอร์การ์ดมีเฉพาะกลุ่ม 1');
  const old = await get('/api/crm/scorecard?from=2026-10-01&to=2026-10-31', 'MGR');
  ok(g1(old).some(x => x.code === 'RV_ACH' && x.weight > 0) && !old.lines.some(x => x.form), 'ปี 2026 ยังใช้ชุดเดิม');

  /* ให้ชุดใหม่มีผลปีนี้เฉพาะใน transaction ที่ย้อนกลับ แล้วเทียบคะแนนกับแบบประเมินของทุกคน */
  const rs = (await p.request().input('Y', sql.SmallInt, Y).input('To', sql.Date, today).query(`
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @From DATE = DATEFROMPARTS(@Y, 1, 1);
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = 'G1' AND FromYear <= @Y)
      INSERT dbo.Kpi_GroupKpiYear (FromYear, GroupCode, KpiCode, Weight, TargetValue)
      SELECT @Y, GroupCode, KpiCode, Weight, TargetValue FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = 'G1' AND FromYear = 2027;
    EXEC dbo.sp_Kpi_Scorecard @From = @From, @To = @To, @GroupCode = 'G1';
    ROLLBACK;`)).recordsets[0];
  const form = (await call('/ops/salescal?year=' + Y, 'MGR')).body.sales;
  let checked = 0; const diff = [];
  for (const s of form) {
    const mine = rs.filter(x => x.SaleName === s.name);
    if (!mine.length) continue;
    for (const k of s.topics) {
      const x = mine.find(r => r.KpiCode === CODE[k.t]);
      const level = x && x.Score != null ? Math.round(x.Score / x.Weight * 5) : null;
      if (level !== k.level) diff.push([s.name, k.t, k.level, level]);
      if (k.level != null) checked++;
    }
    const used = mine.filter(x => x.Score != null), w = used.reduce((a, x) => a + x.Weight, 0);
    const pct = w ? used.reduce((a, x) => a + x.Score, 0) / w * 100 : null;
    if ((pct == null) !== (s.kpi70 == null) || (pct != null && Math.abs(pct * 0.7 - s.kpi70) > 0.15)) diff.push([s.name, 'รวม', s.kpi70, pct && pct * 0.7]);
  }
  ok(checked > 5 && !diff.length, `ระดับและคะแนนตรงกับแบบประเมินทุกคน (${checked} หัวข้อ)`, diff.slice(0, 6));

  /* หน้า KPI sales ดูแบบประเมินล่วงหน้า : คะแนนบนฐาน 70 ตรงกับ /ops/ และไม่เปลี่ยนผลจริงของปีนั้น */
  const pv = await get(`/api/crm/scorecard?from=${Y}-01-01&to=${today}&form=1`, 'MGR');
  const bad = pv.people.map(x => [x, form.find(s => s.name === x.sale)]).filter(([x, s]) => s && (x.kpi70 !== s.kpi70 || x.have !== s.have));
  ok(pv.people.length > 5 && !bad.length && pv.criteria.topics.length === 9 && pv.criteria.jd.length === 20, 'หน้า KPI sales ได้คะแนนและจำนวนหัวข้อตรงกับ /ops/', bad.slice(0, 3).map(([x, s]) => [x.sale, x.kpi70, s.kpi70, x.have, s.have]));

  const setup = await get('/api/kpi/setup?year=2027', 'MGR');
  const set = setup.weights.filter(x => x.group === 'G1');
  ok(set.length === 9 && set.every(x => x.fromYear === 2027 && x.form), 'หน้าตั้งค่าปี 2027 แสดงชุดใหม่', set.length);
  const cur = await get('/api/kpi/setup?year=2026', 'MGR');
  ok(cur.weights.some(x => x.group === 'G1' && x.code === 'RV_ACH' && x.weight > 0), 'หน้าตั้งค่าปี 2026 แสดงชุดเดิม');
  const save = lines => call('/kpi/setup/weights', 'ADMIN', { year: 2027, group: 'G1', lines });
  let r = await save(set.map(x => ({ code: x.code, weight: x.code === 'SC_REV' ? x.weight + 1 : x.weight })));
  ok(r.status === 400 && /100/.test(r.body.error), 'น้ำหนักไม่ครบ 100 บันทึกไม่ได้', r.body);
  r = await save(cur.weights.filter(x => x.group === 'G1').map(x => ({ code: x.code, weight: x.weight })));
  ok(r.status === 400, 'ส่งหัวข้อชุดเดิมมาทับชุด 2027 ไม่ได้', r.body);
  r = await save(set.map(x => ({ code: x.code, weight: x.weight })));
  const after = await get('/api/kpi/setup?year=2026', 'MGR');
  ok(r.status === 200 && JSON.stringify(after.weights) === JSON.stringify(cur.weights), 'บันทึกชุด 2027 ไม่กระทบน้ำหนักปี 2026', r.body);
}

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
    DELETE dbo.Kpi_HrYear WHERE KpiYear = ${HRY};
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_QaMonth q ON h.Tbl = 'QA' AND h.RowId = q.QaId WHERE q.KpiYear = ${HRY};
    DELETE dbo.Kpi_SalesCalHist WHERE Tbl = 'QA' AND (Reason LIKE N'ZZT%' OR OldJson LIKE N'%"KpiYear":${HRY}%');
    DELETE dbo.Kpi_QaMonth WHERE KpiYear = ${HRY};
    DELETE h FROM dbo.Kpi_SalesCalHist h JOIN dbo.Kpi_QaYear q ON h.Tbl = 'QAYEAR' AND h.RowId = q.QaYearId WHERE q.KpiYear = ${HRY};
    DELETE dbo.Kpi_SalesCalHist WHERE Tbl = 'QAYEAR' AND OldJson LIKE N'%"KpiYear":${HRY}%';
    DELETE dbo.Kpi_QaYear WHERE KpiYear = ${HRY};`);
}

(async () => {
  const p = await pool();
  await cleanup(p);
  const sale = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
  try {
    console.log('เกณฑ์ระดับตามแบบประเมิน');
    const z = () => Array(12).fill(null);
    const CODES = ['REV', 'BASE', 'NEW', 'QA_ERR', 'QA_CMP', 'OS_OK', 'OS_ALL', 'SV_N', 'SV_SUM', 'SV_ANS', 'RM_DONE', 'RM_DUE', 'RC_FOL', 'RC_DUE'];
    const mk = set => { const m = Object.fromEntries(CODES.map(c => [c, z()])); for (const [c, v] of Object.entries(set)) (Array.isArray(v) ? v : [v]).forEach((x, i) => { m[c][i] = x; }); return m; };
    const T = e => Object.fromEntries(e.topics.map(x => [x.t, x]));
    {
      /* 1.1 เทียบเฉพาะเดือนที่จบแล้ว : เดือน 2 (ยังไม่จบ) ไม่นับ */
      const e = T(evaluate(mk({ REV: [120, 1000], BASE: [100, 1] }), { BCUST: 20, LOST: 1 }, 1));
      ok(e['1.1'].rate === 0.2 && e['1.1'].grade === 'A' && e['1.3'].grade === 'A', '1.1 โต 20% (เฉพาะเดือนที่จบ) = A · เสีย 5% = A', e['1.1']);
    }
    {
      const full = { REV: 1000, BASE: 1000, NEW: 3, QA_ERR: 0.25, QA_CMP: 0.25, OS_ALL: 5, OS_OK: 3, SV_N: 10, SV_SUM: 172, SV_ANS: 40, RM_DUE: 10, RM_DONE: 9, RC_DUE: 10, RC_FOL: 6 };
      const QY = { QA_ERR_Y: 0.25, QA_CMP_Y: 0.25 };
      const e = evaluate(mk(full), { BCUST: 20, LOST: 3, ...QY }, 1), t = T(e);
      ok(e.topics.length === 9 && Math.abs(e.topics.reduce((a, x) => a + x.weight, 0) - 14) < 1e-9 && t['1.1'].weight === 5.2, '9 หัวข้อ น้ำหนักรวม 14 (1.1 = 5.2)', e.topics.map(x => x.weight));
      ok(t['1.1'].grade === 'E' && t['1.2'].grade === 'B' && t['1.3'].grade === 'C', '1.1 โต 0% = E · ใหม่ 15% = B · เสีย 15% = C');
      ok(t['2.1'].grade === 'A' && t['2.2'].grade === 'C', '% ทั้งปีของ QA : Cert. Error 0.25% = A · Complaint 0.25% = C', [t['2.1'], t['2.2']]);
      ok(t['2.3'].result === 2 && t['2.3'].grade === 'B' && t['2.4'].rate === 0.86 && t['2.4'].grade === 'B', 'On-site ไม่ครบ 2 งาน = B · พึงพอใจ 86% = B', [t['2.3'], t['2.4']]);
      ok(t['3.1'].grade === 'B' && t['4.1'].grade === 'E', 'Road Map 90% = B · Recall 60% = E');
      const want = (1 * 5.2 + 4 * 2 + 3 * 2 + (5 + 3 + 4 + 4 + 4 + 1) * 0.8) / 70 * 70;
      ok(e.have === 9 && e.of === 9 && e.kpi70 === Math.round(want * 10) / 10, 'คะแนนบนฐาน 70', [e.kpi70, want]);

      const g23 = n => T(evaluate(mk({ OS_ALL: 10, OS_OK: 10 - n }), {}, 1))['2.3'].grade;
      ok([0, 1, 2, 3, 4, 5].map(g23).join('') === 'AABCDE', '2.3 ไม่ครบ 0 1 2 3 4 5 งาน = A A B C D E', [0, 1, 2, 3, 4, 5].map(g23));
      const g24 = s => T(evaluate(mk({ SV_N: 25, SV_SUM: s, SV_ANS: 100 }), { BCUST: 50 }, 1))['2.4'].grade;
      ok([450, 449, 425, 424, 400, 399, 350, 349].map(g24).join('') === 'ABBCCDDE', '2.4 เกณฑ์ 90 85 80 70%', [450, 449, 425, 424, 400, 399, 350, 349].map(g24));

      const blank = T(evaluate(mk({ REV: 1000, BASE: 1000 }), { BCUST: 20 }, 1));
      ok(['2.1', '2.2', '2.3', '2.4'].every(k => blank[k].grade === null && blank[k].note), 'ยังไม่กรอก = ยังไม่มีผล ไม่ใช่ A', blank['2.1']);
      const qa = (ms, yr) => T(evaluate(mk({ QA_ERR: ms }), yr == null ? {} : { QA_ERR_Y: yr }, 2))['2.1'];
      ok(qa([0, 0], 0).grade === 'A' && qa([0, 0], 0).rate === 0, 'QA รายงาน 0 = A');
      ok([0.25, 0.26, 0.5, 0.51, 1, 1.01, 2, 2.01].map(v => qa([v], v).grade).join('') === 'ABBCCDDE', '2.1 เกณฑ์ 0.25 0.50 1 2%');
      ok(qa([0.1, 0.2], null).grade === null && /ทั้งปี/.test(qa([0.1, 0.2], null).note), 'มีแต่รายเดือน ไม่มี % ทั้งปี = ยังไม่มีผล', qa([0.1, 0.2], null));
      ok(qa([0.1, 0.2], 0.5).grade === null && /ไม่สอดคล้อง/.test(qa([0.1, 0.2], 0.5).note) && qa([0.1, 0.2], 0.205).grade === 'A', '% ทั้งปีนอกช่วงรายเดือน = ยังไม่มีผล (ผ่อนการปัด 0.0051)');
      ok(qa([], 0.3).grade === 'B' && /รายเดือน/.test(qa([], 0.3).note), 'มีแต่ % ทั้งปี = ตัดเกรดได้ แต่เตือนให้กรอกรายเดือน', qa([], 0.3));
      ok(JD.length === 20 && JD.find(j => j.no === 11).kpi.join() === '2.1,2.2' && [16, 17, 18, 20].every(n => !JD.find(j => j.no === n).kpi.length), 'JD ครบ 20 ข้อ ผูก KPI ตามไฟล์');
      const shown = require('../modules/kpi/salescal').criteria();
      ok(shown.topics.find(x => x.t === '2.1').name === 'ความผิดพลาดภายใน' && shown.topics.find(x => x.t === '2.3').name === 'การยืนยันงาน On-site' && shown.topics.find(x => x.t === '1.1').bands[0] === '>= 20%', 'ชื่อหัวข้อและเกณฑ์บนหน้าจอตรงแบบประเมิน');
      ok(shown.jdInfo && /Calibration Fee/.test(shown.jdInfo.overview) && shown.jdInfo.authority.some(x => x[0] === 'งานของ Sales กลุ่ม 2' && /ไม่นับใน KPI 1.1/.test(x[1])), 'หน้าจอมีภาพรวมงานและข้อยกเว้นงานกลุ่ม 2 ตาม JD');
      ok(shown.form.form === 'FORM 491' && shown.form.authority === 'Laboratory Manager' && shown.form.effective === 'February 01, 2024' && shown.form.jobTitle === 'Sales Executive (External Sales)' && /KPI SALES 2027/.test(shown.jdInfo.scoreNote), 'หัวแบบประเมินและหมายเหตุคะแนนตรงไฟล์ 2027');
      const rowOf = c => require('../modules/kpi/salescal').ROWS.find(x => x.code === c);
      ok(rowOf('BASE').how === 'รวมเดือน' && !/พิมพ์/.test(rowOf('QA_ERR').label), 'แถวฐานรายได้เป็นยอดรวมเดือน และรายงานไม่มีคำสั่งให้พิมพ์', [rowOf('BASE'), rowOf('QA_ERR')]);

      const few = evaluate(mk({ ...full, SV_N: 9, SV_SUM: 36, SV_ANS: 36 }), { BCUST: 20, LOST: 3, ...QY }, 1);
      const w8 = (1 * 5.2 + 4 * 2 + 3 * 2 + (5 + 3 + 4 + 4 + 1) * 0.8) / 66 * 70;
      ok(T(few)['2.4'].ungraded && T(few)['2.4'].grade === null && few.have === 8 && few.of === 8 && few.kpi70 === Math.round(w8 * 10) / 10, 'ผู้ตอบไม่ถึง 10 ราย = ไม่ตัดเกรด ครบที่ 8 หัวข้อ', [few.have, few.of, few.kpi70]);
      ok(minSurvey(0) === null && minSurvey(20) === 10 && minSurvey(50) === 10 && minSurvey(51) === 11, 'ขั้นต่ำ = 20% ปัดขึ้น ไม่น้อยกว่า 10', minSurvey(51));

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
    ok(r.status === 200 && r.body.topics.length === 9 && r.body.rows.length === 14 && r.body.jd.length === 20 && r.body.sales.length > 0, 'ผู้จัดการเห็นรายงานทั้งปี', { status: r.status, n: r.body.sales && r.body.sales.length });
    const kp = (await call('/crm/scorecard?from=' + Y + '-01-01&to=' + r.body.asOf + '&form=1', 'MGR')).body.people.filter(x => x.group === 'G1');
    const g1 = kp.map(x => x.sale), diff = kp.filter(x => x.have > 0 && !r.body.sales.some(s => s.name === x.sale)).map(x => x.sale)
      .concat(r.body.sales.filter(x => x.have > 0 && !g1.includes(x.name)).map(x => x.name));
    ok(g1.length > 0 && !diff.length, 'คนที่มีผลในหน้าสรุปผู้บริหารตรงกับหน้า KPI sales (เฉพาะกลุ่ม 1)', diff);
    ok(Array.isArray(r.body.outside) && !r.body.outside.some(x => g1.includes(x.name)), 'ยอดของคนนอกกลุ่ม 1 แจ้งแยกไว้ ไม่ให้เกรด', r.body.outside);
    const base = (r.body.sales || []).find(x => x.name === sale);
    { const d = r.body.doneMonths, bl = base.topics.find(x => x.t === '1.1').base || 0, s = base.m.BASE.slice(0, d).reduce((q, v) => q + (v || 0), 0); ok(Math.abs(bl - s) < 0.01, 'Base Line ข้อ 1.1 = ฐานเฉพาะเดือนที่จบแล้ว', [bl, s, d]); }
    ok(base && base.topics.length === 9 && base.m.REV.length === 12, 'มีเซลล์ของผู้ใช้ทดสอบ', sale);
    r = await call('/crm/qa?year=' + Y + '&sale=' + encodeURIComponent(sale), 'MGR');
    const sys0 = { err: r.body.months[M - 1].sys.CertErr || 0, cmp: r.body.months[M - 1].sys.Complaint || 0 };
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
    const sys = async c => { const x = await call('/crm/qa?year=' + Y + '&sale=' + encodeURIComponent(sale), 'MGR'); return x.body.months[M - 1].sys[c] || 0; };
    ok(await sys('CertErr') - sys0.err === 1, 'ระบบนับ Cert ผิดเป็นฉบับ (ไว้เทียบ)', sys0);
    ok(await sys('Complaint') - sys0.cmp === 1, 'ระบบนับ Complaint เป็นเรื่อง (ไว้เทียบ)', sys0);
    ok(now && now.topics[3].rate === base.topics[3].rate, 'ตัวเลขที่ระบบนับไม่เปลี่ยนเกรดข้อ 2.1', now && now.topics[3]);
    ok(now && now.topics[5].t === '2.3' && now.topics[5].result >= 1 && now.topics[5].grade, 'ข้อ 2.3 มีงานที่เตรียมไม่ครบ', now && now.topics[5]);
    r = await call('/crm/cert-cause', 'MGR', { id: ids[0], sales: false, reason: 'ตรวจแล้วเป็นของแล็บ' });
    ok(r.status === 200, 'เปลี่ยนเป็นไม่ใช่ฝ่ายขาย', r.body);
    ok(await sys('CertErr') === sys0.err, 'ไม่ใช่ฝ่ายขาย = ไม่นับ', sys0);
    const sc = (await p.request().input('From', sql.Date, `${Y}-${String(M).padStart(2, '0')}-01`).input('To', sql.Date, today).input('SaleName', sql.NVarChar(100), sale)
      .execute('dbo.sp_Kpi_Actual')).recordset.filter(x => x.SaleName === sale && /^SC_/.test(x.KpiCode));
    const os = sc.find(x => x.KpiCode === 'SC_ONSITE'), rm = sc.find(x => x.KpiCode === 'SC_ROAD');
    ok(os && +os.Denominator >= 2 && +os.ActualValue === +os.Numerator && rm && +rm.Denominator >= 2, 'สกอร์การ์ด (sp_Kpi_Actual) มีรหัส SC_*', sc.map(x => x.KpiCode));
    const def = (await p.request().query("SELECT n = COUNT(*) FROM dbo.Kpi_GroupKpi WHERE GroupCode = 'G1' AND KpiCode LIKE 'SC[_]%' AND Weight = 0")).recordset[0].n;
    ok(def === 9, 'ชุดเดิมของกลุ่ม 1 ยังมี 9 หัวข้อที่น้ำหนัก 0 (ปี 2026 ไม่เปลี่ยนเกรด)', def);
    await formCard(p);
    r = await call('/ops/modules?from=' + today + '&to=' + today, 'MGR');
    ok(r.status === 200 && (r.body.edits || []).some(x => x.mod === 'crm' && x.tbl === 'CERT' && x.action === 'MARK'), 'การแก้ขึ้นในรายงานแต่ละโมดูล', (r.body.edits || []).filter(x => x.mod === 'crm').slice(0, 3));
    ok(halfId > 0, 'id งานที่ไม่ครบ', halfId);

    console.log('ตัวเลขรายเดือนจากรายงาน QA');
    const qa = (who, months, reason, year = HRY, whole) => call('/crm/qa', who, { year, sale, months, reason, whole });
    r = await qa('SALE', [{ m: 1, CertErrPct: 0.1 }]);
    ok(r.status === 403, 'Sale กรอกเองไม่ได้', r.status);
    r = await qa('MGR', [{ m: 1, CertErrPct: -1 }]);
    ok(r.status === 400, 'ติดลบไม่ได้', r.body);
    r = await qa('MGR', [{ m: 1, CertErrPct: 101 }]);
    ok(r.status === 400, 'เกิน 100% ไม่ได้', r.body);
    r = await qa('MGR', [{ m: 1, CertErrPct: 0.0012 }]);
    ok(r.status === 400 && /0\.12/.test(r.body.error), 'พิมพ์สัดส่วนแทน % ไม่ได้', r.body);
    r = await qa('MGR', [], '', HRY, { CertErrPct: 0.001 });
    ok(r.status === 400, '% ทั้งปีตรวจแบบเดียวกัน', r.body);
    r = await qa('MGR', [{ m: 1, SvPeople: 3, SvSum: 10 }]);
    ok(r.status === 400 && /ครบ 3 ช่อง/.test(r.body.error), 'Questionnaire ต้องครบ 3 ช่อง', r.body);
    r = await qa('MGR', [{ m: 1, SvPeople: 1, SvSum: 21, SvAnswers: 4 }]);
    ok(r.status === 400, 'คะแนนเกิน 5 ต่อคำตอบไม่ได้', r.body);
    r = await qa('MGR', [{ m: 1, SvPeople: 1, SvSum: 20, SvAnswers: 5 }]);
    ok(r.status === 400, 'คำตอบเกิน 4 หัวข้อต่อรายไม่ได้', r.body);
    r = await qa('MGR', [{ m: 1, CertErrPct: 1 }], '', Y + 1);
    ok(r.status === 400 && /ยังไม่ถึง/.test(r.body.error), 'เดือนในอนาคตกรอกไม่ได้', r.body);
    r = await qa('MGR', [{ m: 1, CertErrPct: 0 }, { m: 2, CertErrPct: 0.6, ComplaintPct: 0 }, { m: 3 }]);
    ok(r.status === 200 && r.body.changed === 2, 'บันทึก 2 เดือน (เดือนว่างไม่สร้างแถว)', r.body);
    r = await call('/crm/qa?year=' + HRY + '&sale=' + encodeURIComponent('คนอื่น'), 'SALE');
    ok(r.status === 200 && r.body.sale === sale && !r.body.canEdit && r.body.months[0].CertErrPct === 0 && r.body.months[0].ComplaintPct === null && r.body.whole.CertErrPct === null, 'Sale ดูได้เฉพาะของตัวเอง และ 0 ไม่ปนกับช่องว่าง', r.body.months && r.body.months[0]);
    const topic = async t => { const x = await call('/ops/salescal?year=' + HRY, 'MGR'); return x.body.sales.find(s => s.name === sale).topics.find(k => k.t === t); };
    let q1 = await topic('2.1'), q2 = await topic('2.2');
    ok(q1.grade === null && /ทั้งปี/.test(q1.note) && q2.grade === null, 'ยังไม่มี % ทั้งปี = ยังไม่มีผล', [q1, q2]);
    r = await qa('MGR', [], '', HRY, { CertErrPct: 0.254, ComplaintPct: null });
    q1 = await topic('2.1');
    ok(r.status === 200 && r.body.wholeChanged && r.body.changed === 0 && q1.rate === 0.00254 && q1.grade === 'B', '% ทั้งปี 0.254% = B ไม่ถูกปัดเป็น A', [r.body, q1]);
    r = await qa('MGR', [{ m: 1, CertErrPct: 0, ComplaintPct: 0.3 }], '', HRY, { CertErrPct: 0.254, ComplaintPct: 0.25 });
    q2 = await topic('2.2');
    ok(r.status === 200 && r.body.changed === 1 && q2.grade === 'C', 'เติมช่องที่ยังว่างไม่ต้องมีเหตุผล · Complaint 0.25% = C', [r.body, q2]);
    r = await qa('MGR', [{ m: 1, CertErrPct: 0.2, ComplaintPct: 0.3 }]);
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'แก้ตัวเลขเดิมต้องมีเหตุผล', r.body);
    r = await qa('ADMIN', [{ m: 1, CertErrPct: 0.2, ComplaintPct: 0.3 }], 'ZZT QA แก้รายงาน');
    const qh = (await p.request().query("SELECT n = COUNT(*) FROM dbo.Kpi_SalesCalHist WHERE Tbl = 'QA' AND Reason = N'ZZT QA แก้รายงาน' AND OldJson LIKE '%\"CertErrPct\":0.0%'")).recordset[0].n;
    ok(r.status === 200 && qh === 1, 'ใส่เหตุผลแล้วแก้ได้ ค่าเดิมอยู่ในประวัติ', [r.body, qh]);
    const actual = async () => (await p.request().input('From', sql.Date, HRY + '-01-01').input('To', sql.Date, HRY + '-01-31').input('SaleName', sql.NVarChar(100), sale).execute('dbo.sp_Kpi_Actual')).recordset.find(x => x.SaleName === sale && x.KpiCode === 'SC_CERT');
    let sce = await actual();
    const slv = async () => (await p.request().query(`SELECT v = dbo.fn_Kpi_FormLevel('SC_CERT', ${+sce.Numerator}, ${+sce.Denominator})`)).recordset[0].v;
    ok(sce && +sce.Numerator === 2540 && +sce.Denominator === 1000000 && await slv() === 4, 'สกอร์การ์ด SC_CERT ใช้ % ทั้งปี 0.254% = B', sce);
    r = await qa('MGR', [], '', HRY, { CertErrPct: 0.9, ComplaintPct: 0.25 });
    const yh = (await p.request().query(`SELECT n = COUNT(*) FROM dbo.Kpi_SalesCalHist WHERE Tbl = 'QAYEAR' AND OldJson LIKE '%0.254%'`)).recordset[0].n;
    ok(r.status === 200 && yh === 2, '% ทั้งปีเปลี่ยนตามฉบับล่าสุดได้ ค่าเดิมอยู่ในประวัติ', [r.body, yh]);
    q1 = await topic('2.1'); sce = await actual();
    ok(q1.grade === null && /ไม่สอดคล้อง/.test(q1.note) && !sce, '% ทั้งปีนอกช่วงรายเดือน = ไม่มีผลทั้งแบบประเมินและสกอร์การ์ด', [q1, sce]);
    if (closed) {
      const [cy, cm] = closed.D.split('-').map(Number);
      r = await qa('MGR', [{ m: cm, CertErrPct: 98.76 }], 'ZZT', cy);
      ok(r.status === 400 && /ปิดผล KPI/.test(r.body.error), 'เดือนที่ปิดผล KPI แก้ไม่ได้', r.body);
    }
    r = await qa('MGR', [{ m: 1 }, { m: 2 }], 'ZZT ล้าง', HRY, {});
    const ql = (await p.request().query(`SELECT n = (SELECT COUNT(*) FROM dbo.Kpi_QaMonth WHERE KpiYear = ${HRY}) + (SELECT COUNT(*) FROM dbo.Kpi_QaYear WHERE KpiYear = ${HRY})`)).recordset[0].n;
    ok(r.status === 200 && ql === 0, 'ล้างทั้งแถว = ลบเดือนนั้น', ql);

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
