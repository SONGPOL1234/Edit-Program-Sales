/* KPI เซลล์สอบเทียบ(Sales กลุ่ม 1) ตามแบบประเมิน KPI SALES 2027.xlsx : GET /api/kpi/salescal?year=  (ที่อยู่เดิม /api/ops/salescal ยังใช้ได้)
   แสดงในแท็บ KPI เซลล์สอบเทียบของ /ops/  ข้อมูลที่กรอกเองมาจาก salescalInput.js
   ข้อมูลรายเดือนจาก dbo.sp_Kpi_SalesCal (Database/Kpi_SalesCal.sql) แล้วคิดเกรด A-E ตามเกณฑ์ในแบบประเมิน
   ข้อ 2.1 2.2 2.4 ใช้ตัวเลขรายเดือนจากรายงาน QA (Kpi_QaMonth) : ช่องว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0
   คะแนน KPI = ผลรวม (ระดับ × น้ำหนัก) ÷ ผลรวม (5 × น้ำหนัก) ของหัวข้อที่มีผล × 70  (เต็ม 70 ถ้าได้ A ครบ)
   Part D/E (หยุดงาน วินัย เต็ม 30) จาก Kpi_HrMonth ที่ผู้จัดการกรอก  รวม = KPI 70 + Part D/E 30 (มีผลเมื่อมีทั้งสองส่วน) */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap, num, bad } = require('../../routes/util');

const router = express.Router();
const n = v => (v == null ? 0 : Number(v));

/* แถวรายเดือนของแบบประเมิน (รหัสข้อมูลจาก sp_Kpi_SalesCalData) */
const ROWS = [
  { code: 'REV', t: '1.1', label: 'รายได้ที่รับรู้ ก่อน VAT', unit: 'บาท' },
  { code: 'BASE', t: '1.1', label: 'ฐานรายได้ปีก่อน เดือนเดียวกัน ของพอร์ตที่ดูแล', unit: 'บาท' },
  { code: 'NEW', t: '1.2', label: 'ลูกค้าใหม่ที่ปิดการขายได้ในเดือน', unit: 'ราย' },
  { code: 'QA_ERR', t: '2.1', label: 'Cert ที่ผิดจากฝ่ายขาย ตามรายงาน QA', unit: 'ฉบับ', manual: true },
  { code: 'QA_CERT', t: '2.1', label: 'Cert ทั้งหมดของคนนี้ ตามรายงาน QA', unit: 'ฉบับ', manual: true },
  { code: 'QA_CMP', t: '2.2', label: 'Complaint สาเหตุฝ่ายขาย ตามรายงาน QA', unit: 'ฉบับ', manual: true },
  { code: 'OS_OK', t: '2.3', label: 'งาน On-site ที่เตรียมครบทุกข้อ', unit: 'งาน' },
  { code: 'OS_ALL', t: '2.3', label: 'งาน On-site ทั้งหมด', unit: 'งาน' },
  { code: 'SV_N', t: '2.4', label: 'ลูกค้าที่ตอบแบบสอบถาม', unit: 'ราย', manual: true },
  { code: 'SV_SUM', t: '2.4', label: 'ผลรวมคะแนน 4 หัวข้อของฝ่ายขาย', unit: 'คะแนน', manual: true },
  { code: 'SV_ANS', t: '2.4', label: 'จำนวนคำตอบ (ไม่นับช่องว่าง)', unit: 'คำตอบ', manual: true },
  { code: 'RM_DONE', t: '3.1', label: 'หัวข้อ Road Map ที่อบรมครบ', unit: 'หัวข้อ' },
  { code: 'RM_DUE', t: '3.1', label: 'หัวข้อ Road Map ที่ถึงกำหนด', unit: 'หัวข้อ' },
  { code: 'RC_FOL', t: '4.1', label: 'รายการ Recall ถึงกำหนดที่ติดตามแล้ว', unit: 'รายการ' },
  { code: 'RC_DUE', t: '4.1', label: 'รายการ Recall ถึงกำหนด', unit: 'รายการ' },
];

/* หน้าที่ตาม Job Description (Jobs Description SA.xlsx, Sales กลุ่ม 1) และข้อ KPI ที่เกี่ยวข้อง */
const JD = [
  [1, 'ทำรายได้ค่าบริการสอบเทียบของพอร์ตที่ดูแลให้ได้ตามเป้าหมายประจำปี', ['1.1']],
  [2, 'กำหนดขอบเขตงานและราคาในใบเสนอราคา ส่งให้ลูกค้า และติดตามผลจนได้รับ PO หรือทราบเหตุผลที่ไม่ได้งาน', ['1.1', '2.4']],
  [3, 'เจรจาต่อรองภายในอำนาจอนุมัติ ปิดการขาย และส่งเอกสารการขายให้ Sales Admin ครบถ้วน', ['1.1']],
  [4, 'วางแผนการขายและคาดการณ์ยอดขายของตนเองเป็นรายเดือน', ['1.1']],
  [5, 'ค้นหาและติดต่อลูกค้าเป้าหมายในอุตสาหกรรมที่ใช้งานสอบเทียบ', ['1.2']],
  [6, 'เข้าพบลูกค้าใหม่เพื่อทำความเข้าใจความต้องการและนำเสนอบริการ', ['1.2']],
  [7, 'ติดตามลูกค้าที่มีเครื่องมือถึงกำหนดสอบเทียบให้ครบทุกรายการในแต่ละเดือน และบันทึกผล', ['4.1', '1.3', '2.4']],
  [8, 'เข้าพบหรือติดต่อลูกค้าปัจจุบันตามแผนรายเดือน', ['1.3']],
  [9, 'เป็นผู้ติดต่อหลักของลูกค้า ตอบคำถามและคำขอทุกช่องทางด้วยข้อมูลที่ถูกต้อง', ['1.3', '2.4']],
  [10, 'ตรวจและยืนยันข้อมูลบนใบ Cert กับลูกค้าก่อนส่งใบรับงาน', ['2.1']],
  [11, 'ตกลงเงื่อนไขทางเทคนิคกับลูกค้าก่อนรับงาน และยืนยันขอบข่ายกับห้องปฏิบัติการ', ['2.1']],
  [12, 'เตรียมงาน On-site ให้ครบทุกข้อ', ['2.3']],
  [13, 'ติดตามสถานะงาน แจ้งลูกค้าเมื่อกำหนดส่งมอบเปลี่ยน และขออนุมัติลูกค้าก่อนทำงานที่ต่างจากที่ตกลง', ['2.2', '2.4']],
  [14, 'รับเรื่องร้องเรียน แก้ไขปัญหาเฉพาะหน้า และแจ้งผลให้ลูกค้าทราบ', ['2.2']],
  [15, 'ร่วมกับฝ่ายเทคนิคหาสาเหตุ แก้ไข และป้องกันไม่ให้เกิดซ้ำในส่วนของฝ่ายขาย', ['2.2']],
  [19, 'อบรมขอบข่ายงานสอบเทียบให้ครบตาม Road Map ของ QA', ['3.1']],
].map(([no, text, kpi]) => ({ no, text, kpi }));

/* เกณฑ์ระดับ 5..1 ตามแบบประเมิน : hi = ยิ่งมากยิ่งดี (ค่าต่ำสุดของระดับ 5,4,3,2)  lo = ยิ่งน้อยยิ่งดี (ค่าสูงสุดของระดับ 5,4,3,2) */
const hi = cut => v => (v >= cut[0] ? 5 : v >= cut[1] ? 4 : v >= cut[2] ? 3 : v >= cut[3] ? 2 : 1);
const lo = cut => v => (v <= cut[0] ? 5 : v <= cut[1] ? 4 : v <= cut[2] ? 3 : v <= cut[3] ? 2 : 1);
const TOPICS = [
  { t: '1.1', name: 'รายได้บริการสอบเทียบที่รับรู้', w: 5.2, kind: 'pct', target: '≥ 20%', tier: hi([0.2, 0.15, 0.1, 0.05]), bands: ['≥ 20%', '15-20%', '10-15%', '5-10%', '< 5%'] },
  { t: '1.2', name: 'จำนวนลูกค้าใหม่', w: 2, kind: 'pct', target: '≥ 20%', tier: hi([0.2, 0.15, 0.1, 0.05]), bands: ['≥ 20%', '15-20%', '10-15%', '5-10%', '< 5%'] },
  { t: '1.3', name: 'อัตราการสูญเสียลูกค้าเก่า', w: 2, kind: 'pct', target: '≤ 5%', tier: lo([0.05, 0.1, 0.15, 0.2]), bands: ['≤ 5%', '5-10%', '10-15%', '15-20%', '> 20%'] },
  { t: '2.1', name: 'ความผิดพลาดภายใน (% Cert Error ของ QA)', w: 0.8, kind: 'pct', target: '≤ 0.25%', tier: lo([0.0025, 0.005, 0.01, 0.02]), bands: ['≤ 0.25%', '0.25-0.5%', '0.5-1%', '1-2%', '> 2%'] },
  { t: '2.2', name: 'Complaint ฝ่ายขาย (% ต่อ Cert ของ QA)', w: 0.8, kind: 'pct', target: '≤ 0.10%', tier: lo([0.001, 0.002, 0.004, 0.008]), bands: ['≤ 0.10%', '0.10-0.20%', '0.20-0.40%', '0.40-0.80%', '> 0.80%'] },
  { t: '2.3', name: 'การยืนยันงาน On-site (งานที่เตรียมไม่ครบ)', w: 0.8, kind: 'count', target: '≤ 1 งาน', tier: lo([1, 2, 3, 4]), bands: ['≤ 1', '2', '3', '4', '> 4'] },
  { t: '2.4', name: 'ความพึงพอใจของลูกค้า (Questionnaire)', w: 0.8, kind: 'pct', target: '≥ 90%', tier: hi([0.9, 0.85, 0.8, 0.7]), bands: ['≥ 90%', '85-90%', '80-85%', '70-80%', '< 70%'] },
  { t: '3.1', name: 'การอบรมขอบข่ายตาม Road Map QA', w: 0.8, kind: 'pct', target: '100%', tier: hi([1, 0.9, 0.8, 0.7]), bands: ['100%', '90-100%', '80-90%', '70-80%', '< 70%'] },
  { t: '4.1', name: 'การติดตาม recall', w: 0.8, kind: 'pct', target: '100%', tier: hi([1, 0.9, 0.8, 0.7]), bands: ['100%', '90-100%', '80-90%', '70-80%', '< 70%'] },
];
const GRADE = { 5: 'A', 4: 'B', 3: 'C', 2: 'D', 1: 'E' };

/* จำนวนผู้ตอบแบบสอบถามขั้นต่ำ : 20% ของฐานลูกค้าปีก่อน และไม่น้อยกว่า 10 ราย (ยังไม่มีฐาน = null) */
const minSurvey = bcust => (bcust > 0 ? Math.max(10, Math.ceil(bcust / 5)) : null);

/* คิดหัวข้อของคนหนึ่ง  m[code] = ค่า 12 เดือน (null = ไม่มีข้อมูล)  y = ค่า ณ สิ้นช่วง  done = เดือนที่จบแล้ว */
function evaluate(m, y, done) {
  const sum = (c, upto = 12) => m[c].slice(0, upto).reduce((a, v) => a + n(v), 0);
  const any = c => m[c].some(v => v != null);
  const div = (a, b) => (b > 0 ? a / b : null);
  const bcust = n(y.BCUST);
  /* 1.1 เทียบเฉพาะเดือนที่จบแล้ว (เดือนที่ยังไม่จบเทียบกับฐานทั้งเดือนจะต่ำเกินจริง) */
  const revD = sum('REV', done), baseD = sum('BASE', done);
  /* 2.1 2.2 : ทุกเดือนที่เริ่มกรอกต้องมีทั้งจำนวน Cert และจำนวนที่ผิด ไม่อย่างนั้นยังไม่มีผล */
  const perCert = (c, name) => {
    const has = any(c) || any('QA_CERT');
    const gap = m[c].some((v, i) => (v == null) !== (m.QA_CERT[i] == null));
    return { base: any('QA_CERT') ? sum('QA_CERT') : null, result: any(c) ? sum(c) : null, rate: gap ? null : div(sum(c), sum('QA_CERT')),
      note: !has ? 'ยังไม่ได้กรอกตัวเลขจากรายงาน QA' : gap ? `ข้อมูลไม่ครบ : บางเดือนกรอกแค่จำนวน Cert หรือจำนวน ${name} อย่างเดียว` : '' };
  };
  /* 2.4 : ผู้ตอบไม่ถึงขั้นต่ำ = ไม่ตัดเกรด ไม่นับในคะแนนเต็ม และไม่นับเป็นหัวข้อที่ยังขาด */
  const people = sum('SV_N'), min = minSurvey(bcust), svRate = div(sum('SV_SUM'), sum('SV_ANS') * 5);
  const few = svRate != null && min != null && people < min;
  const res = {
    '1.1': { base: baseD, result: revD, rate: done > 0 ? div(revD - baseD, baseD) : null },
    '1.2': { base: bcust, result: sum('NEW'), rate: div(sum('NEW'), bcust) },
    '1.3': { base: bcust, result: n(y.LOST), rate: div(n(y.LOST), bcust) },
    '2.1': perCert('QA_ERR', 'Cert ผิด'),
    '2.2': perCert('QA_CMP', 'Complaint'),
    /* 2.3 งานทั้งหมด − งานครบ  ยังไม่มีการบันทึกงาน On-site = ยังไม่มีผล */
    '2.3': any('OS_ALL') ? { base: sum('OS_ALL'), result: sum('OS_ALL') - sum('OS_OK'), rate: null }
      : { base: null, result: null, rate: null, note: 'ยังไม่มีการบันทึกงาน On-site ปีนี้' },
    '2.4': { base: min, result: any('SV_N') ? people : null, rate: svRate, ungraded: few,
      note: !any('SV_N') ? 'ยังไม่ได้กรอกผล Questionnaire' : min == null ? 'ยังไม่มีฐานลูกค้าปีก่อน' : few ? `ไม่ตัดเกรด : ผู้ตอบ ${people} จากขั้นต่ำ ${min} ราย` : '' },
    '3.1': { base: sum('RM_DUE'), result: sum('RM_DONE'), rate: div(sum('RM_DONE'), sum('RM_DUE')) },
    '4.1': { base: sum('RC_DUE'), result: sum('RC_FOL'), rate: div(sum('RC_FOL'), sum('RC_DUE')) },
  };
  let got = 0, full = 0, have = 0;
  const topics = TOPICS.map(d => {
    const r = res[d.t];
    const v = d.kind === 'count' ? r.result : r.rate;
    const noGrade = v == null || r.ungraded || (d.t === '2.4' && min == null);
    const level = noGrade ? null : d.tier(Math.round(v * 1e10) / 1e10);
    if (level != null) { got += level * d.w; full += 5 * d.w; have++; }
    return { t: d.t, name: d.name, weight: d.w, target: d.target, bands: d.bands, kind: d.kind,
      base: r.base, result: r.result, rate: r.rate, level, grade: level ? GRADE[level] : null,
      ungraded: !!r.ungraded, note: r.note || '', score: level == null ? null : Math.round(level * d.w * 100) / 100 };
  });
  return { topics, kpi70: full > 0 ? Math.round(got / full * 70 * 10) / 10 : null, kpi70Raw: full > 0 ? got / full * 70 : null,
    have, of: TOPICS.length - (few ? 1 : 0) };
}

/* Part D/E (หยุดงาน วินัย เต็ม 30) ตามแบบประเมิน
   ตัดคะแนน = จำนวนทั้งปี × ตัวคูณ  รวม D + E แล้วเทียบขั้นละ 2.5 : ไม่เกิน 2.5 = ระดับ 10 ... ไม่เกิน 25 = ระดับ 1 เกิน 25 = 0
   คะแนน = ระดับ × 3  ยังไม่มีการบันทึกของปีนี้ = ยังไม่มีผล */
const HR = ['Late', 'SickCert', 'SickNoCert', 'BizAdv', 'BizNoAdv', 'UnpaidAdv', 'UnpaidNoAdv', 'OtherLeave', 'Vacation', 'Ordain', 'WarnVerbal', 'WarnWritten', 'Suspend'];
const STEPS = [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25];
function partDE(hr, factors, vacRight) {
  if (!hr) return null;
  const tot = c => Math.round(hr[c].reduce((a, v) => a + n(v), 0) * 100) / 100;
  const lines = factors.map(f => ({ code: f.code, part: f.part, label: f.label, unit: f.unit, factor: f.factor, qty: tot(f.code), cut: Math.round(tot(f.code) * f.factor * 100) / 100 }));
  const sumCut = p => Math.round(lines.filter(x => x.part === p).reduce((a, x) => a + x.cut, 0) * 100) / 100;
  const dCut = sumCut('D'), eCut = sumCut('E'), cut = Math.round((dCut + eCut) * 100) / 100;
  const level = cut > 25 ? 0 : 10 - STEPS.filter(x => x < cut).length;
  const right = vacRight == null ? 10 : vacRight, vac = tot('Vacation');
  return { lines, vacation: vac, vacRight: right, vacLeft: right - vac, ordain: tot('Ordain'), dCut, eCut, cut, level, score30: level * 3 };
}

async function report(year) {
  const r = await (await pool()).request().input('Year', sql.SmallInt, year).execute('dbo.sp_Kpi_SalesCal');
  const asOf = r.recordsets[2][0].AsOf;
  const [ay, am, ad] = asOf.split('-').map(Number);
  const lastDay = new Date(Date.UTC(ay, am, 0)).getUTCDate();
  const done = ay > year ? 12 : (ad === lastDay ? am : am - 1);
  const people = new Map();
  const get = name => {
    if (!people.has(name)) {
      const m = {}; for (const x of ROWS) m[x.code] = Array(12).fill(null);
      people.set(name, { name, position: '', m, y: {} });
    }
    return people.get(name);
  };
  for (const x of r.recordsets[1]) get(x.SaleName).position = x.Position || '';
  for (const x of r.recordsets[0]) {
    const p = get(x.SaleName);
    if (x.M === 0) p.y[x.Code] = n(x.Val);
    else if (p.m[x.Code]) p.m[x.Code][x.M - 1] = n(x.Val);
  }
  /* Part D/E */
  const factors = r.recordsets[5].map(x => ({ code: x.Code, part: x.Part, label: x.Label, unit: x.Unit, factor: n(x.Factor) }));
  const vac = new Map(r.recordsets[4].map(x => [x.SaleName, n(x.VacationRight)]));
  for (const x of r.recordsets[3]) {
    const p = get(x.SaleName);
    if (!p.hr) { p.hr = {}; for (const c of HR) p.hr[c] = Array(12).fill(null); }
    for (const c of HR) p.hr[c][x.KpiMonth - 1] = n(x[c]);
  }
  const sales = [...people.values()].map(p => {
    const e = evaluate(p.m, p.y, done), de = partDE(p.hr, factors, vac.get(p.name));
    const total = e.kpi70Raw != null && de ? Math.round((e.kpi70Raw + de.score30) * 10) / 10 : null;
    return { ...p, hr: p.hr || null, ...e, de, total };
  }).sort((a, b) => (a.name === '(ไม่ระบุ)') - (b.name === '(ไม่ระบุ)') || (n(b.total) - n(a.total)) || (n(b.kpi70) - n(a.kpi70)) || a.name.localeCompare(b.name));
  return { year, asOf, doneMonths: done, rows: ROWS, jd: JD, topics: TOPICS.map(({ tier: _tier, ...d }) => d), factors, hrCodes: HR, sales };
}

router.get('/salescal', wrap(async (req, res) => {
  const now = new Date().getFullYear();
  const year = req.query.year ? num(req.query.year, 'ปี', 2000, now) : now;
  if (year == null) bad('ปีไม่ถูกต้อง');
  res.json(await report(year));
}));

module.exports = router;
module.exports.evaluate = evaluate;
module.exports.TOPICS = TOPICS;
module.exports.partDE = partDE;
module.exports.minSurvey = minSurvey;
