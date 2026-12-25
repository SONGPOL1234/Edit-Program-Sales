/* สกอร์การ์ด : เดือนที่ปิดแล้วอ่านจาก Kpi_Snapshot เดือนที่เปิดคำนวณสด
   Sale เรียกได้เฉพาะของตัวเองผ่าน /api/kpi/mine */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, bad, wrap } = require('../../routes/util');
const { scopeOf, saleKey } = require('../../routes/scope');
const { TOPICS, levelOf, criteria } = require('./salescal');

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? null : Number(v);
/* ระบบคิด KPI เฉพาะ Sales กลุ่ม 1 (Calibration Fee)  กลุ่มอื่นยังมีในทะเบียนเซลล์แต่ไม่มีคะแนน */
const KPI_GROUP = 'G1';
const day = v => v == null ? null : String(v).slice(0, 10);

function monthOf(from, to) {
  const m = /^(\d{4})-(\d{2})-01$/.exec(from || '');
  if (!m || !String(to || '').startsWith(m[1] + '-' + m[2] + '-')) return null;
  return { y: +m[1], m: +m[2] };
}
function gradeOf(score, weight) {
  if (score == null || weight == null || weight < 50) return null;
  if (score >= 95) return 'A';
  if (score >= 85) return 'B';
  if (score >= 70) return 'C';
  return 'D';
}
function mapLine(x) {
  return {
    sale: t(x.SaleName), group: t(x.GroupCode), code: t(x.KpiCode), name: t(x.KpiName),
    cat: t(x.Category), unit: t(x.Unit), dir: t(x.Direction), sort: n(x.SortNo) || 0,
    target: n(x.TargetValue), weight: n(x.Weight), actual: n(x.ActualValue), score: n(x.Score),
    num: n(x.Numerator), den: n(x.Denominator),
  };
}
/* ชุดหัวข้อที่เริ่มใช้ตามปี (Kpi_GroupKpiYear) คิดตามระดับ A-E ของแบบประเมิน : คะแนน = ระดับ ÷ 5 × น้ำหนัก */
async function formGroups(db, to) {
  const q = await db.request().input('Y', sql.SmallInt, Number(String(to).slice(0, 4))).query(`
    IF OBJECT_ID('dbo.Kpi_GroupKpiYear') IS NOT NULL
      SELECT DISTINCT GroupCode = RTRIM(GroupCode) FROM dbo.Kpi_GroupKpiYear WHERE FromYear <= @Y`);
  return new Set((q.recordset || []).map(r => String(r.GroupCode)));
}
function markForm(lines, groups) {
  for (const x of lines) {
    if (!groups.has(x.group)) continue;
    x.form = true;
    x.level = x.score != null && x.weight > 0 ? Math.round(x.score / x.weight * 5) : null;
    addPoint(x);
  }
  return lines;
}
/* น้ำหนักบนแบบประเมิน (รวม 14) จากน้ำหนักในสกอร์การ์ด (รวม 100) : 37.16 -> 5.2 */
function addPoint(x) {
  const d = TOPICS.find(k => k.code === x.code);
  x.topic = d ? d.t : null;
  x.w14 = Math.round((x.weight || 0) * 14) / 100;
}
/* ปีก่อนที่จะเริ่มใช้ 9 หัวข้อ : ดูผลตามแบบประเมินได้ล่วงหน้า (ไม่เปลี่ยนคะแนนจริงและเดือนที่ปิดของปีนั้น) */
async function asForm(db, lines) {
  const q = await db.request().input('G', sql.Char(2), KPI_GROUP).query(`
    SELECT KpiCode, Weight, TargetValue FROM dbo.Kpi_GroupKpiYear y
    WHERE GroupCode = @G AND FromYear = (SELECT MIN(FromYear) FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = @G)`);
  const set = new Map(q.recordset.map(r => [t(r.KpiCode), r]));
  return lines.filter(x => set.has(x.code)).map(x => {
    const w = n(set.get(x.code).Weight), level = x.actual == null ? null : levelOf(x.code, x.num, x.den);
    const y = { ...x, form: true, weight: w, target: n(set.get(x.code).TargetValue), level, score: level == null ? null : level / 5 * w };
    addPoint(y);
    return y;
  });
}
/* ชุดตามแบบประเมิน : หัวข้อที่ยังไม่มีข้อมูลไม่นับเป็น 0 คะแนนจึงเทียบกับน้ำหนักที่มีผล  ชุดเดิม (ก่อนปี 2027) รวมคะแนนแบบเดิม */
function peopleOf(lines) {
  const map = new Map();
  for (const x of lines) {
    const k = x.sale + '\t' + x.group;
    const row = map.get(k) || { sale: x.sale, group: x.group, score: 0, weight: 0, any: false, form: !!x.form, have: 0, got: 0, full: 0 };
    if (x.score != null) { row.score += x.score; row.weight += x.weight || 0; row.any = true; }
    if (x.form && x.level != null) { row.have++; row.got += x.level * x.w14; row.full += 5 * x.w14; }
    map.set(k, row);
  }
  return [...map.values()].map(p => (p.form && p.weight > 0 ? { ...p, score: 100 * p.score / p.weight } : p)).map(p => ({
    sale: p.sale, group: p.group, form: p.form,
    score: p.any ? Math.round(p.score * 100) / 100 : null,
    weight: p.any ? Math.round(p.weight * 100) / 100 : null,
    grade: p.any ? gradeOf(p.score, p.weight) : null,
    /* แบบประเมิน : คะแนนบนฐาน 70 และจำนวนหัวข้อที่มีผล */
    ...(p.form ? { kpi70: p.full > 0 ? Math.round(p.got / p.full * 700) / 10 : null, have: p.have } : {}),
  }));
}
function gapsOf(lines) {
  const out = [];
  for (const l of lines) {
    if (l.target == null || l.actual == null || !(l.weight > 0)) continue;
    if (l.dir === 'L') {
      const over = l.actual - l.target;
      if (over > 0) out.push({ code: l.code, name: l.name, text: `${l.name} เกินเป้า ${+over.toFixed(2)}${l.unit === '%' ? '%' : ' ' + (l.unit || '')}`.trim() });
      continue;
    }
    if (l.actual >= l.target) continue;
    const left = l.target - l.actual;
    const text = l.unit === '%'
      ? `${l.name} ขาด ${left.toFixed(1)}%`
      : `${l.name} อีก ${Math.ceil(left)} ${l.unit || ''}`.trim();
    out.push({ code: l.code, name: l.name, text });
  }
  return out.slice(0, 3);
}

async function closedMonths(db, from, to) {
  const q = await db.request().input('From', sql.Date, from).input('To', sql.Date, to).query(`
    SELECT KpiYear, KpiMonth, ClosedBy, ClosedAt = CONVERT(CHAR(19), ClosedAt, 120)
    FROM dbo.Kpi_MonthGate
    WHERE Status = 'C' AND DATEFROMPARTS(KpiYear, KpiMonth, 1) <= @To
      AND EOMONTH(DATEFROMPARTS(KpiYear, KpiMonth, 1)) >= @From
    ORDER BY KpiYear, KpiMonth`);
  return q.recordset.map(r => ({ year: r.KpiYear, month: r.KpiMonth, by: t(r.ClosedBy), at: t(r.ClosedAt) }));
}

async function snapshotLines(db, y, m, sale) {
  const q = await db.request()
    .input('Y', sql.SmallInt, y).input('M', sql.TinyInt, m).input('Sale', sql.NVarChar(100), sale).input('G', sql.Char(2), KPI_GROUP).query(`
    SELECT s.SaleName, s.GroupCode, s.KpiCode, d.Category, d.KpiName, d.Unit, d.Direction, d.SortNo,
           s.TargetValue, s.Weight, s.ActualValue, s.Numerator, s.Denominator, s.Score
    FROM dbo.Kpi_Snapshot s
    JOIN dbo.Kpi_Definition d ON d.KpiCode = s.KpiCode
    WHERE s.KpiYear = @Y AND s.KpiMonth = @M AND s.GroupCode = @G AND (@Sale IS NULL OR s.SaleName = @Sale)`);
  return q.recordset.map(mapLine);
}

async function liveLines(db, from, to, sale) {
  const r = await db.request()
    .input('From', sql.Date, from).input('To', sql.Date, to).input('SaleName', sql.NVarChar(100), sale)
    .input('GroupCode', sql.Char(2), KPI_GROUP)
    .execute('dbo.sp_Kpi_Scorecard');
  return (r.recordsets[0] || []).map(mapLine).filter(x => x.group === KPI_GROUP);
}

async function pipelineOf(db, sale) {
  if (!sale) return [];
  try {
    const r = await db.request().input('SaleName', sql.NVarChar(100), sale).execute('dbo.sp_Kpi_Pipeline');
    return (r.recordsets[0] || []).map(x => ({
      month: t(x.Mon), target: n(x.Target) || 0, won: n(x.Won) || 0, forecast: n(x.Forecast) || 0, gap: n(x.Gap) || 0,
    }));
  } catch (_) {
    return [];
  }
}

/* ผลของช่วงที่เลือก เดือนเดียวที่ปิดแล้วมาจาก snapshot */
async function loadScore(db, { from, to, sale, form }) {
  const one = monthOf(from, to);
  const locked = await closedMonths(db, from, to);
  const closed = !!(one && locked.some(x => x.year === one.y && x.month === one.m));
  let lines = closed ? await snapshotLines(db, one.y, one.m, sale) : await liveLines(db, from, to, sale);
  lines = lines.filter(x => x.group === KPI_GROUP);
  if (sale) lines = lines.filter(x => x.sale === sale);
  const official = (await formGroups(db, to)).has(KPI_GROUP);
  if (official) markForm(lines, new Set([KPI_GROUP]));
  else if (form) lines = await asForm(db, lines);
  let prior = [];
  if (one) {
    const prev = await snapshotLines(db, one.y - 1, one.m, sale);
    prior = prev.map(x => ({ sale: x.sale, code: x.code, actual: x.actual, score: x.score }));
  }
  const pipe = await pipelineOf(db, sale);
  return {
    from, to, closed,
    closedBy: closed ? (locked[0] && locked[0].by) : null,
    closedAt: closed ? (locked[0] && locked[0].at) : null,
    closedMonths: locked,
    lines, people: peopleOf(lines), prior, pipeline: pipe,
    /* official = ปีนี้คิดคะแนนจริงด้วย 9 หัวข้อแล้ว  preview = ดูตามแบบประเมินล่วงหน้า */
    official, preview: !!form && !official, criteria: official || form ? criteria() : null,
  };
}

function ownSale(req) {
  return (req.user && req.user.saleName) || '';
}

async function mine(req, res) {
  const sale = ownSale(req);
  if (!sale) return res.json({ ok: true, lines: [], people: [], gaps: [], pipeline: [], closed: false });
  const now = new Date();
  const p = n => String(n).padStart(2, '0');
  const from = `${now.getFullYear()}-${p(now.getMonth() + 1)}-01`;
  const to = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  const db = await pool();
  const data = await loadScore(db, { from, to, sale });
  const mineLines = data.lines.filter(x => saleKey(x.sale) === saleKey(sale));
  res.json({
    ok: true, from, to, sale, closed: data.closed, closedBy: data.closedBy, closedAt: data.closedAt,
    lines: mineLines, people: data.people.filter(x => saleKey(x.sale) === saleKey(sale)),
    gaps: gapsOf(mineLines), pipeline: data.pipeline, prior: data.prior,
  });
}

router.get('/scorecard', wrap(async (req, res) => {
  const year = new Date().getFullYear();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${year}-01-01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : new Date().toISOString().slice(0, 10);
  const sale = str(req.query.sale, 100);
  const sc = scopeOf(req);
  if (!sc.seeAll && sale && saleKey(sale) !== sc.me) bad('ดูได้เฉพาะผลของตัวเอง');
  const db = await pool();
  const data = await loadScore(db, { from, to, sale: sc.seeAll ? sale : (req.user.saleName || sale) });
  const own = x => sc.seeAll || saleKey(x.sale) === sc.me;
  res.json({ ok: true, ...data, lines: data.lines.filter(own), people: data.people.filter(own) });
}));

router.post('/month-close', wrap(async (req, res) => {
  const year = Number(req.body && req.body.year), month = Number(req.body && req.body.month);
  if (!Number.isInteger(year) || !Number.isInteger(month)) bad('ระบุปีและเดือน');
  await (await pool()).request()
    .input('Year', sql.SmallInt, year).input('Month', sql.TinyInt, month)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_CloseMonth');
  res.json({ ok: true, year, month });
}));

router.post('/month-reopen', wrap(async (req, res) => {
  const roles = (req.user && req.user.roles) || [];
  if (!roles.includes('GM') && !roles.includes('MD') && !roles.includes('ADMIN')) bad('เปิดเดือนได้เฉพาะ GM หรือ MD');
  const year = Number(req.body && req.body.year), month = Number(req.body && req.body.month);
  const reason = str(req.body && req.body.reason, 300);
  if (!Number.isInteger(year) || !Number.isInteger(month)) bad('ระบุปีและเดือน');
  if (!reason) bad('เปิดเดือนต้องใส่เหตุผล');
  await (await pool()).request()
    .input('Year', sql.SmallInt, year).input('Month', sql.TinyInt, month)
    .input('Reason', sql.NVarChar(300), reason).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_ReopenMonth');
  res.json({ ok: true, year, month });
}));

router.get('/scorecard/source', wrap(async (req, res) => {
  const code = str(req.query.code, 20) || bad('ระบุหัวข้อ');
  const sale = str(req.query.sale, 100) || bad('ระบุชื่อ');
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : bad('ระบุวันเริ่ม');
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : bad('ระบุวันสิ้นสุด');
  const sc = scopeOf(req);
  if (!sc.seeAll && saleKey(sale) !== sc.me) bad('ดูได้เฉพาะผลของตัวเอง');
  const db = await pool();
  const rq = () => db.request().input('Sale', sql.NVarChar(100), sale).input('From', sql.Date, from).input('To', sql.Date, to);
  let rows = [];
  if (code === 'ACTIVITY') {
    const q = await rq().query(`
      SELECT TOP 80 Kind = N'ติดตามใบ', Ref = f.QNNo, Who = f.ContactName, At = CONVERT(CHAR(10), f.ContactDate, 23), Note = f.Note
      FROM dbo.Qt_FollowUpLog f
      JOIN dbo.Qt_Quotation q ON q.QNNo = f.QNNo
      WHERE REPLACE(REPLACE(LOWER(q.ControlBy), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@Sale), N' ', N''), N'.', N'')
        AND f.ContactDate BETWEEN @From AND @To
      UNION ALL
      SELECT N'Recall', CONVERT(NVARCHAR(30), cl.RecallID), cl.ContactPerson, CONVERT(CHAR(10), cl.ContactDate, 23), cl.Note
      FROM dbo.Rc_ContactLog cl
      JOIN dbo.Rc_RecallTask t ON t.RecallID = cl.RecallID
      JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
      WHERE REPLACE(REPLACE(LOWER(e.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@Sale), N' ', N''), N'.', N'')
        AND cl.ContactDate BETWEEN @From AND @To
      UNION ALL
      SELECT a.Kind, a.QNNo, a.ContactName, CONVERT(CHAR(10), a.ActDate, 23), a.Subject
      FROM dbo.Crm_Activity a
      WHERE a.VoidAt IS NULL
        AND REPLACE(REPLACE(LOWER(a.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@Sale), N' ', N''), N'.', N'')
        AND a.ActDate BETWEEN @From AND @To
        AND (a.ContactID IS NOT NULL OR a.QNNo IS NOT NULL OR DATALENGTH(a.ContactName) > 0)`);
    rows = q.recordset.map(r => ({ kind: t(r.Kind), ref: t(r.Ref), who: t(r.Who), at: day(r.At), note: t(r.Note) }));
  } else if (code === 'XREFER') {
    const q = await rq().query(`
      SELECT TOP 80 Kind = N'ใบเสนอราคา', Ref = w.QNNo, Who = w.CustomerID, At = CONVERT(CHAR(10), w.WonDate, 23), Note = w.SaleName
      FROM dbo.v_Kpi_Won w
      WHERE w.BizGroup = 'G2' AND w.ReferSale = @Sale AND w.WonDate BETWEEN @From AND @To
        AND EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.IsActive = 1 AND p.SaleName = w.ReferSale)
      UNION ALL
      SELECT N'อบรม', c.ClassNo, CONVERT(NVARCHAR(30), g.CustomerId), CONVERT(CHAR(10), g.RegDate, 23), g.ReferSaleName
      FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      WHERE g.ReferSaleName = @Sale AND g.RegDate BETWEEN @From AND @To`);
    rows = q.recordset.map(r => ({ kind: t(r.Kind), ref: t(r.Ref), who: t(r.Who), at: day(r.At), note: t(r.Note) }));
  } else if (code === 'NEW_CUST') {
    const q = await rq().query(`
      ;WITH f AS (
        SELECT CustomerID, SaleName, WonDate, QNNo, rn = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY WonDate, QNNo)
        FROM dbo.v_Kpi_Won WHERE CustomerID IS NOT NULL)
      SELECT TOP 80 Ref = f.QNNo, Who = f.CustomerID, At = CONVERT(CHAR(10), f.WonDate, 23)
      FROM f WHERE f.rn = 1 AND f.SaleName = @Sale AND f.WonDate BETWEEN @From AND @To`);
    rows = q.recordset.map(r => ({ kind: 'ลูกค้าใหม่', ref: t(r.Ref), who: t(r.Who), at: day(r.At), note: '' }));
  } else if (code === 'WIN_RATE') {
    const q = await db.request()
      .input('Sale', sql.NVarChar(100), sale).input('From', sql.Date, from).input('To', sql.Date, to).query(`
      SELECT TOP 80 Ref = QNNo, Who = CustomerID, At = CONVERT(CHAR(10), SubmitDate, 23), Note = QStatus
      FROM dbo.v_Kpi_Quotation
      WHERE QNSale = @Sale AND SubmitDate BETWEEN @From AND @To
        AND QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED','LOST')`);
    rows = q.recordset.map(r => ({ kind: 'ใบเสนอราคา', ref: t(r.Ref), who: t(r.Who), at: day(r.At), note: t(r.Note) }));
  }
  const known = ['ACTIVITY', 'XREFER', 'NEW_CUST', 'WIN_RATE'].includes(code);
  res.json({ ok: true, code, sale, rows, note: known ? '' : 'หัวข้อนี้ดูจากตัวตั้งและตัวหารบนการ์ด' });
}));

router.get('/pipeline', wrap(async (req, res) => {
  const sale = str(req.query.sale, 100) || bad('ระบุชื่อ');
  const sc = scopeOf(req);
  if (!sc.seeAll && saleKey(sale) !== sc.me) bad('ดูได้เฉพาะผลของตัวเอง');
  res.json({ ok: true, rows: await pipelineOf(await pool(), sale) });
}));

router.get('/health', wrap(async (req, res) => {
  const db = await pool();
  const jobs = await db.request().query(`
    SELECT JobName, Result, Message, EndedAt = CONVERT(CHAR(19), EndedAt, 120)
    FROM (
      SELECT JobName, Result, Message, EndedAt, n = ROW_NUMBER() OVER (PARTITION BY JobName ORDER BY LogID DESC)
      FROM dbo.Kpi_JobLog WHERE JobName IN ('NIGHTLY', 'CLOSE_MONTH')
    ) x WHERE n = 1`);
  const year = Number(req.query.year) || new Date().getFullYear();
  const month = Number(req.query.month) || (new Date().getMonth() + 1);
  const odd = await db.request().input('Y', sql.SmallInt, year).input('M', sql.TinyInt, month).query(`
    DECLARE @Start DATE = DATEFROMPARTS(@Y, @M, 1);
    DECLARE @End DATE = EOMONTH(@Start);
    DECLARE @Cut DATE = DATEADD(DAY, -4, @End);
    ;WITH a AS (
      SELECT SaleName = q.ControlBy, Late = CASE WHEN f.ContactDate >= @Cut THEN 1 ELSE 0 END
      FROM dbo.Qt_FollowUpLog f JOIN dbo.Qt_Quotation q ON q.QNNo = f.QNNo
      WHERE f.ContactDate BETWEEN @Start AND @End AND NULLIF(q.ControlBy, N'') IS NOT NULL
      UNION ALL
      SELECT a.SaleName, CASE WHEN a.ActDate >= @Cut THEN 1 ELSE 0 END
      FROM dbo.Crm_Activity a
      WHERE a.VoidAt IS NULL AND a.SaleName IS NOT NULL AND a.ActDate BETWEEN @Start AND @End
        AND (a.ContactID IS NOT NULL OR a.QNNo IS NOT NULL OR DATALENGTH(a.ContactName) > 0)
    )
    SELECT SaleName, Early = SUM(CASE WHEN Late = 0 THEN 1 ELSE 0 END), Late = SUM(Late)
    FROM a GROUP BY SaleName
    HAVING SUM(Late) >= 5 AND SUM(Late) > SUM(CASE WHEN Late = 0 THEN 1 ELSE 0 END)`);
  let checks;
  try {
    const c = await db.request().input('Months', sql.Int, 3).execute('dbo.sp_Kpi_DataCheck');
    checks = (c.recordset || []).slice(0, 30).map(r => ({
      level: t(r.Severity), code: t(r.CheckCode), item: t(r.Item), n: n(r.N) || 0, fix: t(r.HowToFix),
    }));
  } catch (e) {
    checks = [{ level: 'HIGH', code: 'CHECK', item: e.message, n: 1, fix: '' }];
  }
  res.json({
    ok: true,
    jobs: jobs.recordset.map(r => ({ job: t(r.JobName), result: t(r.Result), message: t(r.Message), at: t(r.EndedAt) })),
    anomalies: odd.recordset.map(r => ({ sale: t(r.SaleName), early: Number(r.Early) || 0, late: Number(r.Late) || 0 })),
    checks,
  });
}));

module.exports = { router, mine, loadScore, gapsOf, peopleOf, markForm };
