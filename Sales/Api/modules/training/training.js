/* อบรมกลุ่ม 2 : หลักสูตร วิทยากร รุ่น ลงทะเบียน ผู้เรียน ใบประกาศ ลูกค้าเป้าหมาย เป้าทีม
   อ่านวิว Tr_ เขียนผ่าน sp_Tr_*
   สิทธิ์ (ADMIN ผ่านทุกข้อ)
   - หลักสูตร วิทยากร เปิดรุ่น ผลอบรม ใบประกาศ แบบประเมิน ต้นทุนรุ่น : เจ้าหน้าที่ และผู้จัดการ
   - ลงทะเบียน ติดตามลูกค้าเป้าหมาย : Sale (เฉพาะลูกค้าตัวเอง) เจ้าหน้าที่ และผู้จัดการ
   - วางบิล / รับเงิน : บัญชี และผู้จัดการ · เป้าทีม : ผู้จัดการ
   - Sale เห็นตารางรุ่นทั้งหมด แต่ไม่เห็นต้นทุน กำไร และค่าวิทยากร  การลงทะเบียน ผู้เรียน ค้างชำระ และลูกค้าเป้าหมาย เห็นเฉพาะลูกค้าตัวเอง */
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, date, num, wrap } = require('../../routes/util');
const { need, MANAGERS } = require('../../routes/auth');
const { scopeOf, MY_CUST, assertMine, onlyAll } = require('../crm/scope');

const EDIT = need('STAFF', ...MANAGERS);
const REG = need('SALE', 'STAFF', ...MANAGERS);
const PAY = need('ACCOUNT', ...MANAGERS);
const TARGET = need(...MANAGERS);

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);
const CAT = ['มิติ', 'ความดัน', 'อุณหภูมิ', 'มวล', 'ไฟฟ้า', 'ทั่วไป'];

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

async function snapshot() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT co.CourseId, co.CourseCode, co.CourseName, co.Hours, co.PublicPrice, co.InhousePrice,
           co.DefaultSeats, co.InstCategory, co.Active, co.CertValidYears, co.NextCourseId, nx.CourseCode AS NextCode,
           Runs12 = (SELECT COUNT(*) FROM dbo.Tr_Class c WHERE c.CourseId = co.CourseId AND c.Status = 'DONE'
                     AND c.StartDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE))),
           Pax12 = (SELECT COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
                    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
                    WHERE c.CourseId = co.CourseId AND c.Status = 'DONE' AND c.StartDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE))),
           Rev12 = (SELECT ISNULL(SUM(g.Amount), 0) FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
                    WHERE c.CourseId = co.CourseId AND c.Status = 'DONE' AND c.StartDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE)))
    FROM dbo.Tr_Course co LEFT JOIN dbo.Tr_Course nx ON nx.CourseId = co.NextCourseId
    ORDER BY co.CourseCode;
    SELECT t.TrainerId, t.TrainerName, t.Expertise, t.Active, t.TrainerType, t.Phone, t.Email, t.FeePerDay,
           p.Classes12m, p.Hours12m, p.Revenue12m, p.AvgTrainerScore, p.Evaluations,
           Upcoming = (SELECT COUNT(*) FROM dbo.Tr_Class c
                       WHERE c.TrainerId = t.TrainerId AND c.Status <> 'CANCEL' AND c.EndDate >= CAST(GETDATE() AS DATE))
    FROM dbo.Tr_Trainer t
    LEFT JOIN dbo.v_Tr_TrainerPerformance p ON p.TrainerId = t.TrainerId
    ORDER BY t.TrainerName;
    SELECT s.ClassNo, StartDate = CONVERT(CHAR(10), s.StartDate, 23), EndDate = CONVERT(CHAR(10), s.EndDate, 23),
           s.ClassType, s.Status, s.CourseCode, s.CourseName, s.Venue, s.TrainerName, s.Seats, s.Pax, s.FillPct, s.Revenue,
           s.CustomerId, s.LowFillWarning, s.Attended, s.Passed, s.AvgScore,
           c.TrainerId, c.CourseId, c.Days, c.Price, f.TotalCost, f.Profit, f.BreakEvenPax,
           c.CostTrainer, c.CostVenue, c.CostFoodPPD, c.CostDocPP, c.CostOther
    FROM dbo.v_Tr_ClassSummary s
    JOIN dbo.Tr_Class c ON c.ClassNo = s.ClassNo
    JOIN dbo.v_Tr_ClassFinance f ON f.ClassNo = s.ClassNo
    ORDER BY s.StartDate;
    SELECT g.RegId, g.ClassNo, g.CustomerId, p.AccountName, g.Amount, g.Source, g.ReferSaleName, g.PayStatus,
           D = CONVERT(CHAR(10), g.RegDate, 23), g.InvoiceNo, InvDate = CONVERT(CHAR(10), g.InvoiceDate, 23),
           PaidDate = CONVERT(CHAR(10), g.PaidDate, 23), g.ReceiptNo,
           Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee x WHERE x.RegId = g.RegId)
    FROM dbo.Tr_Registration g
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
    ORDER BY g.RegId DESC;
    SELECT s.AttendeeId, s.FullName, s.Position, s.CustomerId, p.AccountName, s.ClassNo, s.CourseCode, s.CourseName,
           StartDate = CONVERT(CHAR(10), s.StartDate, 23), s.Attended, s.Score, s.CertNo,
           Expire = CONVERT(CHAR(10), s.CertExpireDate, 23), s.CertStatus, x.RegId, co.Hours
    FROM dbo.v_Tr_CertStatus s
    JOIN dbo.Tr_Attendee x ON x.AttendeeId = s.AttendeeId
    JOIN dbo.Tr_Course co ON co.CourseId = s.CourseId
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    ORDER BY s.StartDate DESC, s.AttendeeId DESC;
    SELECT tc.TrainerId, tc.CourseId, co.CourseCode, co.CourseName
    FROM dbo.Tr_TrainerCourse tc JOIN dbo.Tr_Course co ON co.CourseId = tc.CourseId;
    SELECT TrainerId, QualId, QualName, EvidenceNo, ExpireDate = CONVERT(CHAR(10), ExpireDate, 23)
    FROM dbo.Tr_TrainerQualification;
    SELECT ClassNo, WarnType, OtherClassNo FROM dbo.v_Tr_TrainerWarning;
    SELECT l.LeadType, CustomerId = CONVERT(NVARCHAR(20), l.CustomerId), p.AccountName, l.CourseId, co.CourseCode, co.CourseName,
           l.Reason, Score = CONVERT(INT, l.Score), l.FollowStatus, l.Note
    FROM dbo.v_Tr_Leads l
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = CONVERT(NVARCHAR(20), l.CustomerId)
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = l.CourseId
    UNION ALL
    SELECT d.LeadType, CONVERT(NVARCHAR(20), d.CustomerId), p.AccountName, d.CourseId,
           CASE WHEN d.Interest = 'CAL' THEN NULL ELSE co.CourseCode END,
           CASE WHEN d.Interest = 'CAL' THEN N'บริการสอบเทียบ' ELSE co.CourseName END,
           CONCAT(CASE WHEN d.Interest = 'IH' THEN N'สนใจจัด In-house ' ELSE N'สนใจบริการสอบเทียบ ' END, d.People, N' คน'),
           d.People, f.FollowStatus, f.Note
    FROM dbo.v_Tr_LeadsFromEvaluation d
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = CONVERT(NVARCHAR(20), d.CustomerId)
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = d.CourseId AND d.CourseId > 0
    LEFT JOIN dbo.Tr_LeadFollow f ON f.LeadType = 'D' AND f.CustomerId = d.CustomerId AND f.CourseId = d.CourseId;
    SELECT AttendeeId, ScoreContent, ScoreTrainer, ScoreVenue, Interest, Comment FROM dbo.Tr_Evaluation;
    SELECT SettingKey, SettingValue FROM dbo.Tr_Setting
    WHERE SettingKey IN ('TargetGrowthPct', 'PassScore', 'CertExpireWarnDays');
    /* ค้างชำระ : รุ่นจบแล้วยังไม่รับเงิน หรือวางบิลแล้ว (รวมรุ่นที่ยังไม่จบ) พร้อมวันครบกำหนดและการทวงจาก v_Ac_OpenInvoice */
    SELECT g.RegId, g.ClassNo, g.CustomerId, p.AccountName, g.Amount, g.PayStatus, co.CourseName,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23), g.InvoiceNo, InvDate = CONVERT(CHAR(10), g.InvoiceDate, 23),
           OpenNo = o.InvoiceNo, Due = CONVERT(CHAR(10), o.Due, 23), o.DaysOver, o.IsOver,
           LastContact = CONVERT(CHAR(10), o.LastContact, 23), o.LastResult, PromiseDate = CONVERT(CHAR(10), o.PromiseDate, 23)
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
    LEFT JOIN dbo.v_Ac_OpenInvoice o ON o.Biz = 'TRN'
         AND o.InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))
    WHERE c.Status <> 'CANCEL' AND ISNULL(g.PayStatus, '') <> 'PAID' AND (c.Status = 'DONE' OR g.PayStatus = 'INV')
    ORDER BY c.StartDate;
  `);
  const byTrainer = (rows, pick) => {
    const m = new Map();
    rows.forEach(r => {
      const id = r.TrainerId;
      if (!m.has(id)) m.set(id, []);
      m.get(id).push(pick(r));
    });
    return m;
  };
  const courseOf = byTrainer(q.recordsets[5], r => ({ id: r.CourseId, code: t(r.CourseCode), name: t(r.CourseName) }));
  const qualOf = byTrainer(q.recordsets[6], r => ({
    id: r.QualId, name: t(r.QualName), evidence: t(r.EvidenceNo), expire: d(r.ExpireDate),
  }));
  const warnOf = new Map();
  q.recordsets[7].forEach(r => {
    const no = t(r.ClassNo);
    if (!warnOf.has(no)) warnOf.set(no, []);
    warnOf.get(no).push({ type: t(r.WarnType), other: t(r.OtherClassNo) });
  });
  const set = {};
  q.recordsets[10].forEach(r => { set[t(r.SettingKey)] = t(r.SettingValue); });
  return {
    courses: q.recordsets[0].map(r => ({
      id: r.CourseId, code: t(r.CourseCode), name: t(r.CourseName), hours: n(r.Hours),
      publicPrice: n(r.PublicPrice), inhousePrice: n(r.InhousePrice), seats: n(r.DefaultSeats),
      category: r.InstCategory == null ? 5 : n(r.InstCategory),
      categoryName: CAT[r.InstCategory == null ? 5 : n(r.InstCategory)] || CAT[5],
      active: !!r.Active, validYears: n(r.CertValidYears) || 3,
      nextId: r.NextCourseId == null ? null : n(r.NextCourseId), nextCode: t(r.NextCode),
      runs12: n(r.Runs12), pax12: n(r.Pax12), revenue12: n(r.Rev12),
    })),
    trainers: q.recordsets[1].map(r => ({
      id: r.TrainerId, name: t(r.TrainerName), expertise: t(r.Expertise), type: t(r.TrainerType) || 'I',
      phone: t(r.Phone), email: t(r.Email), fee: r.FeePerDay == null ? null : n(r.FeePerDay), active: !!r.Active,
      classes12: n(r.Classes12m), hours12: n(r.Hours12m), revenue12: n(r.Revenue12m),
      score: r.AvgTrainerScore == null ? null : n(r.AvgTrainerScore), evals: n(r.Evaluations), upcoming: n(r.Upcoming),
      courses: courseOf.get(r.TrainerId) || [], quals: qualOf.get(r.TrainerId) || [],
    })),
    classes: q.recordsets[2].map(r => ({
      no: t(r.ClassNo), start: d(r.StartDate), end: d(r.EndDate), type: t(r.ClassType), st: t(r.Status),
      code: t(r.CourseCode), name: t(r.CourseName), venue: t(r.Venue), trainer: t(r.TrainerName),
      seats: n(r.Seats), pax: n(r.Pax), fill: r.FillPct == null ? null : n(r.FillPct), revenue: n(r.Revenue),
      cid: t(r.CustomerId), lowFill: !!r.LowFillWarning, attended: n(r.Attended), passed: n(r.Passed),
      avgScore: r.AvgScore == null ? null : n(r.AvgScore),
      trainerId: r.TrainerId == null ? null : n(r.TrainerId), courseId: n(r.CourseId), days: n(r.Days) || 1,
      price: n(r.Price), cost: n(r.TotalCost), profit: n(r.Profit),
      breakEven: r.BreakEvenPax == null ? null : n(r.BreakEvenPax),
      costTrainer: n(r.CostTrainer), costVenue: n(r.CostVenue), costFood: n(r.CostFoodPPD),
      costDoc: n(r.CostDocPP), costOther: n(r.CostOther),
      warns: warnOf.get(t(r.ClassNo)) || [],
    })),
    regs: q.recordsets[3].map(r => ({
      id: r.RegId, classNo: t(r.ClassNo), cid: t(r.CustomerId), cust: t(r.AccountName), amount: n(r.Amount),
      source: t(r.Source), refer: t(r.ReferSaleName), pay: t(r.PayStatus) || '', date: d(r.D), pax: n(r.Pax),
      invoice: t(r.InvoiceNo), invDate: d(r.InvDate), paidDate: d(r.PaidDate), receipt: t(r.ReceiptNo),
    })),
    attendees: q.recordsets[4].map(r => ({
      id: r.AttendeeId, name: t(r.FullName), position: t(r.Position), cid: t(r.CustomerId), cust: t(r.AccountName),
      classNo: t(r.ClassNo), code: t(r.CourseCode), course: t(r.CourseName), start: d(r.StartDate),
      attended: r.Attended == null ? null : !!r.Attended, score: r.Score == null ? null : n(r.Score),
      cert: t(r.CertNo), expire: d(r.Expire), certSt: t(r.CertStatus), regId: n(r.RegId), hours: n(r.Hours),
    })),
    leads: q.recordsets[8].map(r => ({
      type: t(r.LeadType), cid: t(r.CustomerId), cust: t(r.AccountName), courseId: r.CourseId == null ? null : n(r.CourseId),
      code: t(r.CourseCode), course: t(r.CourseName), reason: t(r.Reason), score: n(r.Score),
      follow: t(r.FollowStatus) || '', note: t(r.Note),
    })),
    evals: q.recordsets[9].map(r => ({
      id: r.AttendeeId, content: n(r.ScoreContent), trainer: n(r.ScoreTrainer), venue: n(r.ScoreVenue),
      interest: t(r.Interest) || '', comment: t(r.Comment),
    })),
    settings: {
      pass: Number(set.PassScore) || 60,
      growth: set.TargetGrowthPct == null ? 10 : Number(set.TargetGrowthPct),
      warnDays: Number(set.CertExpireWarnDays) || 90,
    },
    unpaid: q.recordsets[11].map(r => ({
      id: r.RegId, classNo: t(r.ClassNo), cid: t(r.CustomerId), cust: t(r.AccountName),
      amount: n(r.Amount), pay: t(r.PayStatus) || '', course: t(r.CourseName), start: d(r.StartDate),
      invoice: t(r.InvoiceNo), invDate: d(r.InvDate), openNo: t(r.OpenNo), due: d(r.Due),
      daysOver: r.DaysOver == null ? null : n(r.DaysOver), over: !!r.IsOver,
      last: d(r.LastContact), lastResult: t(r.LastResult), promise: d(r.PromiseDate),
    })),
  };
}
/* ข้อมูลของหน้า training ตามสิทธิ์ผู้ใช้ */
async function forUser(req) {
  const D = await snapshot();
  const sc = scopeOf(req);
  if (sc.seeAll) return D;
  const mine = new Set((await (await pool()).request().input('Me', sql.NVarChar(100), sc.me)
    .query(`SELECT CustomerNo FROM ${MY_CUST} x`)).recordset.map(r => String(r.CustomerNo || '').trim()));
  const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
  const own = x => mine.has(String(x.cid || '').trim());
  D.regs = D.regs.filter(g => own(g) || key(g.refer) === sc.me);
  const regIds = new Set(D.regs.map(g => g.id));
  D.attendees = D.attendees.filter(a => own(a) || regIds.has(a.regId));
  const attIds = new Set(D.attendees.map(a => a.id));
  D.evals = D.evals.filter(e => attIds.has(e.id));
  D.unpaid = D.unpaid.filter(g => regIds.has(g.id));
  D.leads = D.leads.filter(own);
  /* ไม่ส่งต้นทุน กำไร ค่าวิทยากร */
  D.classes.forEach(c => { ['cost', 'profit', 'breakEven', 'costTrainer', 'costVenue', 'costFood', 'costDoc', 'costOther'].forEach(k => { c[k] = null; }); });
  D.trainers.forEach(x => { x.fee = null; });
  return D;
}
router.get('/data', wrap(async (req, res) => {
  const sc = scopeOf(req);
  res.json({ ...(await forUser(req)), seeAll: sc.seeAll });
}));

router.get('/targets', onlyAll, wrap(async (req, res) => {
  const year = num(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const db = await pool();
  const prog = await db.request().input('Year', sql.Int, year).execute('dbo.sp_Tr_TargetProgress');
  const src = await db.request().input('Year', sql.Int, year).query(`
    SELECT Source, Revenue = SUM(Revenue) FROM dbo.v_Tr_RevenueMonthly WHERE Yr = @Year GROUP BY Source`);
  const courses = await db.request().input('Year', sql.Int, year).query(`
    SELECT co.CourseCode, co.CourseName, Classes = COUNT(*), Seats = SUM(c.Seats), Pax = SUM(s.Pax),
           Attended = SUM(s.Attended), Passed = SUM(s.Passed), AvgScore = AVG(s.AvgScore),
           Revenue = SUM(s.Revenue), Cost = SUM(f.TotalCost), Profit = SUM(f.Profit)
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.v_Tr_ClassSummary s ON s.ClassNo = c.ClassNo
    JOIN dbo.v_Tr_ClassFinance f ON f.ClassNo = c.ClassNo
    WHERE c.Status <> 'CANCEL' AND YEAR(c.StartDate) = @Year
    GROUP BY co.CourseCode, co.CourseName
    ORDER BY SUM(s.Revenue) DESC`);
  const set = await db.request().query(`SELECT SettingValue FROM dbo.Tr_Setting WHERE SettingKey = 'TargetGrowthPct'`);
  res.json({
    year,
    pct: set.recordset[0] ? Number(set.recordset[0].SettingValue) : 10,
    months: (prog.recordset || []).map(r => ({
      mo: n(r.Mo), target: n(r.Target), delivered: n(r.Delivered), booked: n(r.Booked), fromSale: n(r.FromCalSale),
    })),
    sources: (src.recordset || []).map(r => ({ source: t(r.Source), revenue: n(r.Revenue) })),
    courses: (courses.recordset || []).map(r => ({
      code: t(r.CourseCode), name: t(r.CourseName), classes: n(r.Classes), seats: n(r.Seats), pax: n(r.Pax),
      attended: n(r.Attended), passed: n(r.Passed), avg: r.AvgScore == null ? null : n(r.AvgScore),
      revenue: n(r.Revenue), cost: n(r.Cost), profit: n(r.Profit),
    })),
  });
}));

router.post('/course', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const code = str(b.code, 20);
  const name = str(b.name, 250);
  const hours = num(b.hours, 'ชั่วโมง', 0.5, 999);
  const pub = num(b.publicPrice, 'ราคา public', 0);
  const inn = num(b.inhousePrice, 'ราคา in-house', 0);
  if (!code || !name || hours == null || pub == null || inn == null) bad('ต้องมีรหัส ชื่อ ชั่วโมง และราคา');
  const setNext = Object.prototype.hasOwnProperty.call(b, 'nextId');
  const r = await (await pool()).request()
    .input('CourseCode', sql.VarChar(20), code)
    .input('CourseName', sql.NVarChar(250), name)
    .input('Hours', sql.Decimal(5, 1), hours)
    .input('PublicPrice', sql.Decimal(12, 2), pub)
    .input('InhousePrice', sql.Decimal(12, 2), inn)
    .input('Seats', sql.SmallInt, num(b.seats, 'ที่นั่ง', 1, 500) || 25)
    .input('Category', sql.TinyInt, Object.prototype.hasOwnProperty.call(b, 'category') ? num(b.category, 'หมวด', 0, 5) : null)
    .input('ValidYears', sql.TinyInt, num(b.validYears, 'อายุใบประกาศ', 1, 20))
    .input('NextCourseId', sql.Int, setNext ? num(b.nextId, 'หลักสูตรต่อยอด', 1) : null)
    .input('SetNext', sql.Bit, setNext ? 1 : 0)
    .execute('dbo.sp_Tr_SaveCourse');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, id: row && row.CourseId, code: row && row.CourseCode });
}));

router.post('/trainer', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 150);
  const type = str(b.type, 1) || 'I';
  const email = str(b.email, 150);
  if (!name) bad('ต้องมีชื่อวิทยากร');
  if (type !== 'I' && type !== 'E') bad('ประเภทวิทยากรต้องเป็นภายในหรือภายนอก');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('อีเมลไม่ถูกต้อง');
  const courses = Array.isArray(b.courses) ? b.courses.map(id => num(id, 'หลักสูตร', 1)).filter(Boolean) : null;
  const quals = Array.isArray(b.quals) ? b.quals.map(q => ({
    name: str(q.name, 250),
    evidence: str(q.evidence, 50),
    expire: q.expire ? date(q.expire, 'วันหมดอายุ') : null,
  })).filter(q => q.name) : null;
  const r = await (await pool()).request()
    .input('TrainerName', sql.NVarChar(150), name)
    .input('Expertise', sql.NVarChar(200), str(b.expertise, 200))
    .input('TrainerId', sql.Int, num(b.id, 'วิทยากร', 1))
    .input('TrainerType', sql.Char(1), type)
    .input('Phone', sql.VarChar(30), str(b.phone, 30))
    .input('Email', sql.VarChar(150), email)
    .input('FeePerDay', sql.Decimal(12, 2), num(b.fee, 'ค่าตอบแทน', 0))
    .input('Active', sql.Bit, b.active === false ? 0 : 1)
    .input('Courses', sql.NVarChar(sql.MAX), courses ? JSON.stringify(courses) : null)
    .input('Quals', sql.NVarChar(sql.MAX), quals ? JSON.stringify(quals) : null)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Tr_SaveTrainer');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, id: row && Number(row.TrainerId), name: row && row.TrainerName });
}));

router.post('/class', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const courseId = num(b.courseId, 'หลักสูตร', 1);
  const type = str(b.type, 1);
  const start = date(b.start, 'วันเริ่ม');
  if (!courseId || (type !== 'P' && type !== 'I') || !start) bad('ต้องมีหลักสูตร ชนิดรุ่น และวันเริ่ม');
  if (type === 'I' && !str(b.customer, 20)) bad('รุ่น in-house ต้องมีรหัสลูกค้า');
  const r = await (await pool()).request()
    .input('CourseId', sql.Int, courseId)
    .input('ClassType', sql.Char(1), type)
    .input('StartDate', sql.Date, start)
    .input('Days', sql.TinyInt, num(b.days, 'จำนวนวัน', 1, 30) || 1)
    .input('Venue', sql.NVarChar(200), str(b.venue, 200))
    .input('TrainerId', sql.Int, num(b.trainerId, 'วิทยากร', 1))
    .input('Seats', sql.SmallInt, num(b.seats, 'ที่นั่ง', 1, 500))
    .input('Price', sql.Decimal(12, 2), num(b.price, 'ราคา', 0))
    .input('CustomerId', sql.VarChar(20), str(b.customer, 20))
    .input('User', sql.NVarChar(50), user50(req))
    .output('ClassNo', sql.VarChar(20))
    .execute('dbo.sp_Tr_OpenClass');
  res.json({ ok: true, no: r.output.ClassNo });
}));

router.post('/register', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const customer = str(b.customer, 20);
  const names = Array.isArray(b.names) ? b.names.map(x => ({
    name: str(x.name, 150), position: str(x.position, 100), email: str(x.email, 150),
  })).filter(x => x.name) : [];
  if (!classNo || !customer || !names.length) bad('ต้องมีรุ่น ลูกค้า และชื่อผู้เข้าอบรม');
  await assertMine(req, customer);
  const source = str(b.source, 5) || 'TEAM';
  if (!['SALE', 'TEAM', 'WEB'].includes(source)) bad('ที่มาของผู้สมัครไม่ถูกต้อง');
  const r = await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('Names', sql.NVarChar(sql.MAX), JSON.stringify(names))
    .input('Source', sql.VarChar(5), source)
    .input('ReferSaleName', sql.NVarChar(100), str(b.refer, 100))
    .input('Amount', sql.Decimal(12, 2), num(b.amount, 'ยอด', 0))
    .output('RegId', sql.Int)
    .execute('dbo.sp_Tr_Register');
  res.json({ ok: true, id: r.output.RegId });
}));

router.post('/result', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  if (!id || typeof b.attended !== 'boolean') bad('ต้องระบุผู้เข้าอบรมและว่าเข้าอบรมหรือไม่');
  await (await pool()).request()
    .input('AttendeeId', sql.Int, id)
    .input('Attended', sql.Bit, b.attended ? 1 : 0)
    .input('Score', sql.Decimal(5, 1), num(b.score, 'คะแนน', 0, 100))
    .execute('dbo.sp_Tr_SetResult');
  res.json({ ok: true });
}));

router.post('/results', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const rows = Array.isArray(b.rows) ? b.rows.map(x => ({
    id: num(x.id, 'ผู้เข้าอบรม', 1),
    attended: x.attended === '1' || x.attended === '0' ? x.attended : '',
    score: x.score == null || x.score === '' ? '' : String(num(x.score, 'คะแนน', 0, 100)),
    position: str(x.position, 100) || '',
  })).filter(x => x.id) : [];
  if (!classNo || !rows.length) bad('ต้องมีรุ่นและผลของผู้เข้าอบรม');
  await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('Rows', sql.NVarChar(sql.MAX), JSON.stringify(rows))
    .execute('dbo.sp_Tr_SaveResults');
  res.json({ ok: true });
}));

router.post('/class-cost', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  const cost = k => num(b[k], 'ต้นทุน', 0) || 0;
  await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('Trainer', sql.Decimal(12, 2), cost('trainer'))
    .input('Venue', sql.Decimal(12, 2), cost('venue'))
    .input('Food', sql.Decimal(12, 2), cost('food'))
    .input('Doc', sql.Decimal(12, 2), cost('doc'))
    .input('Other', sql.Decimal(12, 2), cost('other'))
    .execute('dbo.sp_Tr_SetClassCost');
  res.json({ ok: true });
}));

router.post('/certificates', EDIT, wrap(async (req, res) => {
  const classNo = str((req.body || {}).classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  const r = await (await pool()).request().input('ClassNo', sql.VarChar(20), classNo).execute('dbo.sp_Tr_IssueCertificates');
  res.json({ ok: true, certs: (r.recordset || []).map(x => ({ name: t(x.FullName), no: t(x.CertNo), expire: d(x.CertExpireDate) })) });
}));

router.post('/evaluation', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  const content = num(b.content, 'คะแนนเนื้อหา', 1, 5);
  const trainer = num(b.trainer, 'คะแนนวิทยากร', 1, 5);
  const venue = num(b.venue, 'คะแนนสถานที่', 1, 5);
  const interest = str(b.interest, 3) || '';
  if (!id || content == null || trainer == null || venue == null) bad('ต้องมีผู้เข้าอบรมและคะแนน 1 ถึง 5');
  await (await pool()).request()
    .input('AttendeeId', sql.Int, id)
    .input('Content', sql.TinyInt, content)
    .input('Trainer', sql.TinyInt, trainer)
    .input('Venue', sql.TinyInt, venue)
    .input('Interest', sql.VarChar(3), interest)
    .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
    .execute('dbo.sp_Tr_SaveEvaluation');
  res.json({ ok: true });
}));

router.post('/lead', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const type = str(b.type, 1);
  const customer = str(b.customer, 20);
  const courseId = num(b.courseId, 'หลักสูตร', -1);
  const status = str(b.status, 1);
  if (!type || !customer || courseId == null || !status) bad('ต้องมีประเภทโอกาส ลูกค้า หลักสูตร และสถานะ');
  await assertMine(req, customer);
  await (await pool()).request()
    .input('LeadType', sql.Char(1), type)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('CourseId', sql.Int, courseId)
    .input('Status', sql.Char(1), status)
    .input('Note', sql.NVarChar(300), str(b.note, 300))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Tr_SetLeadFollow');
  res.json({ ok: true });
}));

router.post('/pay', PAY, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  const status = str(b.status, 5) || '';
  if (!id) bad('ต้องระบุการลงทะเบียน');
  /* วางบิล : เลขและวันที่ใบแจ้งหนี้  รับเงิน : วันรับเงินและเลขใบเสร็จ (sp_Tr_SetBilling ใน Database/Finance_Collect.sql) */
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('PayStatus', sql.VarChar(5), status)
    .input('InvoiceNo', sql.VarChar(30), str(b.invoice, 30))
    .input('InvoiceDate', sql.Date, date(b.invoiceDate, 'วันที่ใบแจ้งหนี้'))
    .input('PaidDate', sql.Date, date(b.paidDate, 'วันรับเงิน'))
    .input('ReceiptNo', sql.NVarChar(30), str(b.receipt, 30))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_SetBilling');
  res.json({ ok: true });
}));

router.post('/target', TARGET, wrap(async (req, res) => {
  const pct = num((req.body || {}).pct, 'เป้าเติบโต', -50, 200);
  if (pct == null) bad('ต้องระบุเปอร์เซ็นต์เป้าเติบโต');
  await (await pool()).request().input('Pct', sql.Decimal(6, 2), pct).execute('dbo.sp_Tr_SetTargetGrowth');
  res.json({ ok: true, pct });
}));

module.exports = router;
module.exports.snapshot = snapshot;
