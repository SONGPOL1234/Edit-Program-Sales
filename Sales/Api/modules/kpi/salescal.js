/* KPI เซลล์สอบเทียบตามแบบประเมิน (sales-calibration-kpi.xlsx) : GET /api/kpi/salescal?year=  (ที่อยู่เดิม /api/ops/salescal ยังใช้ได้)
   แสดงในแท็บ KPI เซลล์สอบเทียบของ /ops/  ข้อมูลที่กรอกเองมาจาก salescalInput.js
   ข้อมูลรายเดือนจาก dbo.sp_Kpi_SalesCal (Database/Kpi_SalesCal.sql) แล้วคิดเกรด A-E ตามเกณฑ์ในแบบประเมิน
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
  { code: 'CERT', t: '2.1', label: 'ยอดเงิน Cert ที่ผิดจากฝ่ายขาย ก่อน VAT', unit: 'บาท' },
  { code: 'CMP', t: '2.2', label: 'ยอดเงินงานที่มี Complaint สาเหตุฝ่ายขาย', unit: 'บาท' },
  { code: 'OS_OK', t: '2.3', label: 'งาน On-site ที่เตรียมครบทุกข้อ', unit: 'งาน' },
  { code: 'OS_ALL', t: '2.3', label: 'งาน On-site ทั้งหมด', unit: 'งาน' },
  { code: 'RM_DONE', t: '3.1', label: 'หัวข้อ Road Map ที่อบรมครบ', unit: 'หัวข้อ' },
  { code: 'RM_DUE', t: '3.1', label: 'หัวข้อ Road Map ที่ถึงกำหนด', unit: 'หัวข้อ' },
  { code: 'RC_FOL', t: '4.1', label: 'รายการ Recall ถึงกำหนดที่ติดตามแล้ว', unit: 'รายการ' },
  { code: 'RC_DUE', t: '4.1', label: 'รายการ Recall ถึงกำหนด', unit: 'รายการ' },
];

/* เกณฑ์ระดับ 5..1 ตามแบบประเมิน : hi = ยิ่งมากยิ่งดี (ค่าต่ำสุดของระดับ 5,4,3,2)  lo = ยิ่งน้อยยิ่งดี (ค่าสูงสุดของระดับ 5,4,3,2) */
const hi = cut => v => (v >= cut[0] ? 5 : v >= cut[1] ? 4 : v >= cut[2] ? 3 : v >= cut[3] ? 2 : 1);
const lo = cut => v => (v <= cut[0] ? 5 : v <= cut[1] ? 4 : v <= cut[2] ? 3 : v <= cut[3] ? 2 : 1);
const TOPICS = [
  { t: '1.1', name: 'รายได้บริการสอบเทียบที่รับรู้', w: 6, kind: 'pct', target: '≥ 20%', tier: hi([0.2, 0.15, 0.1, 0.05]), bands: ['≥ 20%', '15-20%', '10-15%', '5-10%', '< 5%'] },
  { t: '1.2', name: 'จำนวนลูกค้าใหม่', w: 2, kind: 'pct', target: '≥ 20%', tier: hi([0.2, 0.15, 0.1, 0.05]), bands: ['≥ 20%', '15-20%', '10-15%', '5-10%', '< 5%'] },
  { t: '1.3', name: 'อัตราการสูญเสียลูกค้าเก่า', w: 2, kind: 'pct', target: '≤ 5%', tier: lo([0.05, 0.1, 0.15, 0.2]), bands: ['≤ 5%', '5-10%', '10-15%', '15-20%', '> 20%'] },
  { t: '2.1', name: 'ความผิดพลาดภายใน (% ยอด Cert Error)', w: 0.8, kind: 'pct', target: '≤ 0.25%', tier: lo([0.0025, 0.005, 0.01, 0.02]), bands: ['≤ 0.25%', '0.25-0.5%', '0.5-1%', '1-2%', '> 2%'] },
  { t: '2.2', name: 'Complaint ฝ่ายขาย (% ยอด)', w: 0.8, kind: 'pct', target: '≤ 0.10%', tier: lo([0.001, 0.002, 0.004, 0.008]), bands: ['≤ 0.10%', '0.10-0.20%', '0.20-0.40%', '0.40-0.80%', '> 0.80%'] },
  { t: '2.3', name: 'การยืนยันงาน On-site (งานที่เตรียมไม่ครบ)', w: 0.8, kind: 'count', target: '0 งาน', tier: v => (v <= 0 ? 5 : v === 1 ? 3 : v === 2 ? 2 : 1), bands: ['0', '—', '1', '2', '≥ 3'] },
  { t: '3.1', name: 'การอบรมขอบข่ายตาม Road Map QA', w: 0.8, kind: 'pct', target: '100%', tier: hi([1, 0.9, 0.8, 0.7]), bands: ['100%', '90-100%', '80-90%', '70-80%', '< 70%'] },
  { t: '4.1', name: 'การติดตาม recall', w: 0.8, kind: 'pct', target: '100%', tier: hi([1, 0.9, 0.8, 0.7]), bands: ['100%', '90-100%', '80-90%', '70-80%', '< 70%'] },
];
const GRADE = { 5: 'A', 4: 'B', 3: 'C', 2: 'D', 1: 'E' };

/* คิดหัวข้อของคนหนึ่ง  m[code] = ค่า 12 เดือน (null = ไม่มีข้อมูล)  y = ค่า ณ สิ้นช่วง  done = เดือนที่จบแล้ว */
function evaluate(m, y, done) {
  const sum = (c, upto = 12) => m[c].slice(0, upto).reduce((a, v) => a + n(v), 0);
  const rev = sum('REV'), bcust = n(y.BCUST);
  /* 1.1 เทียบเฉพาะเดือนที่จบแล้ว (เดือนที่ยังไม่จบเทียบกับฐานทั้งเดือนจะต่ำเกินจริง) */
  const revD = sum('REV', done), baseD = sum('BASE', done);
  const res = {
    '1.1': { base: baseD, result: revD, rate: baseD > 0 && done > 0 ? (revD - baseD) / baseD : null },
    '1.2': { base: bcust, result: sum('NEW'), rate: bcust > 0 ? sum('NEW') / bcust : null },
    '1.3': { base: bcust, result: n(y.LOST), rate: bcust > 0 ? n(y.LOST) / bcust : null },
    '2.1': { base: rev, result: sum('CERT'), rate: rev > 0 ? sum('CERT') / rev : null },
    '2.2': { base: rev, result: sum('CMP'), rate: rev > 0 ? sum('CMP') / rev : null },
    /* 2.3 ตามแบบประเมิน : งานทั้งหมด − งานครบ  ไม่มีงาน On-site = ไม่ครบ 0 งาน (ระดับ A) */
    '2.3': { base: sum('OS_ALL'), result: sum('OS_ALL') - sum('OS_OK'), rate: null },
    '3.1': { base: sum('RM_DUE'), result: sum('RM_DONE'), rate: sum('RM_DUE') > 0 ? sum('RM_DONE') / sum('RM_DUE') : null },
    '4.1': { base: sum('RC_DUE'), result: sum('RC_FOL'), rate: sum('RC_DUE') > 0 ? sum('RC_FOL') / sum('RC_DUE') : null },
  };
  let got = 0, full = 0, have = 0;
  const topics = TOPICS.map(d => {
    const r = res[d.t];
    const v = d.kind === 'count' ? r.result : r.rate;
    const level = v == null ? null : d.tier(v);
    if (level != null) { got += level * d.w; full += 5 * d.w; have++; }
    return { t: d.t, name: d.name, weight: d.w, target: d.target, bands: d.bands, kind: d.kind,
      base: r.base, result: r.result, rate: r.rate, level, grade: level ? GRADE[level] : null,
      score: level == null ? null : Math.round(level * d.w * 100) / 100 };
  });
  return { topics, kpi70: full > 0 ? Math.round(got / full * 70 * 10) / 10 : null, kpi70Raw: full > 0 ? got / full * 70 : null, have, of: TOPICS.length };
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
  return { year, asOf, doneMonths: done, rows: ROWS, topics: TOPICS.map(({ tier: _tier, ...d }) => d), factors, hrCodes: HR, sales };
}

router.get('/salescal', wrap(async (req, res) => {
  const now = new Date().getFullYear();
  const year = req.query.year ? num(req.query.year, 'ปี', 2000, now) : now;
  if (year == null) bad('ปีไม่ถูกต้อง');
  res.json(await report(year));
}));

module.exports = router;
module.exports.evaluate = evaluate;
module.exports.partDE = partDE;
