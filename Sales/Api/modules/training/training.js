/* อบรมกลุ่ม 2 : หลักสูตร วิทยากร รุ่น ลงทะเบียน ผู้เรียน ใบประกาศ ลูกค้าเป้าหมาย เป้าทีม
   อ่านวิว Tr_ เขียนผ่าน sp_Tr_*
   สิทธิ์ (ADMIN ผ่านทุกข้อ)
   - หลักสูตร วิทยากร เปิดรุ่น ผลอบรม ใบประกาศ แบบประเมิน ต้นทุนรุ่น : เจ้าหน้าที่ และผู้จัดการ
   - ลงทะเบียน ติดตามลูกค้าเป้าหมาย : Sale (เฉพาะลูกค้าตัวเอง) เจ้าหน้าที่ และผู้จัดการ
   - วางบิล / รับเงิน : บัญชี และผู้จัดการ · เป้าทีม : ผู้จัดการ
   - Sale เห็นตารางรุ่นทั้งหมด แต่ไม่เห็นต้นทุน กำไร และค่าวิทยากร  การลงทะเบียน ผู้เรียน ค้างชำระ และลูกค้าเป้าหมาย เห็นเฉพาะลูกค้าตัวเอง */
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, date, num, wrap, inTran } = require('../../routes/util');
const { need, has, MANAGERS } = require('../../routes/auth');
const { scopeOf, MY_CUST, assertMine, onlyAll, SK } = require('../../routes/scope');

const EDIT = need('STAFF', ...MANAGERS);
const REG = need('SALE', 'STAFF', ...MANAGERS);
const PAY = need('ACCOUNT', ...MANAGERS);
const TARGET = need(...MANAGERS);
const isMgr = req => has(req.user, 'ADMIN', ...MANAGERS) ? 1 : 0;
const why = b => str((b || {}).reason, 300);

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);
const CAT = ['มิติ', 'ความดัน', 'อุณหภูมิ', 'มวล', 'ไฟฟ้า', 'ทั่วไป'];

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

const mineReg = `(@Me IS NULL OR g.CustomerId IN ${MY_CUST} OR ${SK('g.ReferSaleName')} = @Me)`;
async function snapshot(me) {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), me || null).query(`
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
    SELECT t.TrainerId, t.TrainerName, t.Expertise, t.Active, t.TrainerType, t.Phone, t.Email, t.FeePerDay, t.TechId,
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
           g.DiscountStatus, g.AskAmount, g.VatAmt, g.WhtAmt, g.DiscountBy, ClassSt = c0.Status,
           D = CONVERT(CHAR(10), g.RegDate, 23), g.InvoiceNo, InvDate = CONVERT(CHAR(10), g.InvoiceDate, 23),
           PaidDate = CONVERT(CHAR(10), g.PaidDate, 23), g.ReceiptNo,
           Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee x WHERE x.RegId = g.RegId)
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c0 ON c0.ClassNo = g.ClassNo
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
    WHERE ${mineReg}
    ORDER BY g.RegId DESC;
    SELECT s.AttendeeId, s.FullName, s.Position, s.CustomerId, p.AccountName, s.ClassNo, s.CourseCode, s.CourseName,
           StartDate = CONVERT(CHAR(10), s.StartDate, 23), s.Attended, s.Score, s.CertNo,
           Expire = CONVERT(CHAR(10), s.CertExpireDate, 23), s.CertStatus, x.RegId, co.Hours
    FROM dbo.v_Tr_CertStatus s
    JOIN dbo.Tr_Attendee x ON x.AttendeeId = s.AttendeeId
    JOIN dbo.Tr_Course co ON co.CourseId = s.CourseId
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    WHERE (@Me IS NULL OR s.CustomerId IN ${MY_CUST} OR EXISTS (
          SELECT 1 FROM dbo.Tr_Registration rg WHERE rg.RegId = x.RegId AND ${SK('rg.ReferSaleName')} = @Me))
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
    WHERE @Me IS NULL OR CONVERT(NVARCHAR(20), l.CustomerId) IN ${MY_CUST}
    UNION ALL
    SELECT d.LeadType, CONVERT(NVARCHAR(20), d.CustomerId), p.AccountName, d.CourseId,
           CASE WHEN d.Interest = 'CAL' THEN NULL ELSE co.CourseCode END,
           CASE WHEN d.Interest = 'CAL' THEN N'บริการสอบเทียบ' ELSE co.CourseName END,
           CONCAT(CASE WHEN d.Interest = 'IH' THEN N'สนใจจัด In-house ' ELSE N'สนใจบริการสอบเทียบ ' END, d.People, N' คน'),
           d.People, f.FollowStatus, f.Note
    FROM dbo.v_Tr_LeadsFromEvaluation d
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = CONVERT(NVARCHAR(20), d.CustomerId)
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = d.CourseId AND d.CourseId > 0
    LEFT JOIN dbo.Tr_LeadFollow f ON f.LeadType = 'D' AND f.CustomerId = d.CustomerId AND f.CourseId = d.CourseId
    WHERE @Me IS NULL OR CONVERT(NVARCHAR(20), d.CustomerId) IN ${MY_CUST};
    SELECT e.AttendeeId, e.ScoreContent, e.ScoreTrainer, e.ScoreVenue, e.Interest, e.Comment
    FROM dbo.Tr_Evaluation e
    WHERE @Me IS NULL OR e.AttendeeId IN (
          SELECT ax.AttendeeId FROM dbo.Tr_Attendee ax
          JOIN dbo.Tr_Registration g ON g.RegId = ax.RegId
          WHERE ${mineReg});
    SELECT SettingKey, SettingValue FROM dbo.Tr_Setting
    WHERE SettingKey IN ('TargetGrowthPct', 'PassScore', 'CertExpireWarnDays', 'AttendPct', 'CancelFreeDays');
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
      AND ${mineReg}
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
      id: r.TrainerId, name: t(r.TrainerName), expertise: t(r.Expertise), type: t(r.TrainerType) || 'I', techId: t(r.TechId),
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
      discount: t(r.DiscountStatus), ask: r.AskAmount == null ? null : n(r.AskAmount), vat: n(r.VatAmt), wht: n(r.WhtAmt),
      invoice: t(r.InvoiceNo), invDate: d(r.InvDate), paidDate: d(r.PaidDate), receipt: t(r.ReceiptNo),
      discBy: t(r.DiscountBy), classSt: t(r.ClassSt),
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
      attend: Number(set.AttendPct) || 80,
      cancelDays: Number(set.CancelFreeDays) || 7,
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
  const sc = scopeOf(req);
  const D = await snapshot(sc.seeAll ? null : sc.me);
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
    .input('Active', sql.Bit, typeof b.active === 'boolean' ? (b.active ? 1 : 0) : null)   /* ไม่ส่ง = คงเดิม */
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
  /* วิทยากรภายในผูกกับพนักงานในโปรแกรมเดิม (Technical) เพื่อใช้ประวัติอบรม / การศึกษาเดิมเป็นหลักฐานคุณสมบัติ : ตรวจก่อนบันทึก */
  const link = Object.prototype.hasOwnProperty.call(b, 'techId');
  const techId = link && type === 'I' ? str(b.techId, 5) : null;
  if (techId) await checkStaff(num(b.id, 'วิทยากร', 1), techId);
  const row = await inTran(async tx => {
  const r = await new sql.Request(tx)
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
  const saved = r.recordset && r.recordset[0];
  if (saved && (link || type === 'E')) {
    await new sql.Request(tx).input('I', sql.Int, Number(saved.TrainerId)).input('T', sql.NVarChar(5), techId)
      .query('UPDATE dbo.Tr_Trainer SET TechId = @T WHERE TrainerId = @I');
  }
  return saved;
  });
  res.json({ ok: true, id: row && Number(row.TrainerId), name: row && row.TrainerName });
}));

async function checkStaff(id, techId) {
  const c = (await (await pool()).request().input('I', sql.Int, id || 0).input('T', sql.NVarChar(5), techId)
    .query(`SELECT Staff = (SELECT COUNT(*) FROM dbo.Technical WHERE LTRIM(RTRIM(TechId)) = @T),
      Other = (SELECT TOP (1) TrainerName FROM dbo.Tr_Trainer WHERE TechId = @T AND TrainerId <> @I)`)).recordset[0];
  if (!c.Staff) bad('ไม่พบพนักงานรหัสนี้ในโปรแกรมเดิม');
  if (c.Other) bad('พนักงานคนนี้ผูกกับวิทยากร ' + c.Other + ' อยู่แล้ว');
}

/* พนักงานจากโปรแกรมเดิม (Technical) สำหรับเลือกเป็นวิทยากรภายใน + จำนวนหลักสูตร / ชั่วโมงที่เคยอบรม (Traning) */
router.get('/staff', EDIT, wrap(async (req, res) => {
  const raw = str(req.query.q, 60);
  const q = raw ? '%' + raw.replace(/[[%_]/g, c => '[' + c + ']') + '%' : null;
  const r = await (await pool()).request().input('Q', sql.NVarChar(70), q).query(`
    SELECT TOP (50) TechId, TechName, NameThai, SurnameThai, Position, Department, TechStatus, TrainerId, CoursesTaken, TrainingHours,
           LastTraining = CONVERT(CHAR(10), LastTraining, 23)
    FROM dbo.v_CL_TrainerStaff
    WHERE @Q IS NULL OR TechId LIKE @Q OR TechName LIKE @Q OR NameThai LIKE @Q OR SurnameThai LIKE @Q OR Position LIKE @Q OR Department LIKE @Q
    ORDER BY TechName`);
  res.json({ ok: true, rows: r.recordset.map(x => ({
    techId: t(x.TechId), name: t(x.TechName), nameTh: [t(x.NameThai), t(x.SurnameThai)].filter(Boolean).join(' ') || null,
    position: t(x.Position), dept: t(x.Department), status: t(x.TechStatus), trainerId: x.TrainerId == null ? null : Number(x.TrainerId),
    courses: n(x.CoursesTaken), hours: n(x.TrainingHours), last: d(x.LastTraining),
  })) });
}));

/* ประวัติอบรม (Traning) และการศึกษา (tbEducation) ของพนักงานในโปรแกรมเดิม : อ่านอย่างเดียว */
router.get('/staff/:techId/history', EDIT, wrap(async (req, res) => {
  const id = str(req.params.techId, 5);
  if (!id) bad('ไม่มีรหัสพนักงาน');
  const r = await (await pool()).request().input('T', sql.NVarChar(5), id).query(`
    SET NOCOUNT ON;
    SELECT D = CONVERT(CHAR(10), dbo.fn_CL_Date(x.DateTran), 23), x.Course, x.Instructor, x.Institution, x.Description, x.TranHours, x.CreditHours
    FROM dbo.Traning x WHERE LTRIM(RTRIM(x.TechId)) = @T ORDER BY dbo.fn_CL_Date(x.DateTran) DESC;
    SELECT e.ItemEducation, e.Course, e.Department, e.Institution, e.Grade, e.YearEnd
    FROM dbo.tbEducation e WHERE LTRIM(RTRIM(e.TechId)) = @T ORDER BY e.ItemEducation;`);
  res.json({ ok: true,
    training: r.recordsets[0].map(x => ({ date: d(x.D), course: t(x.Course), instructor: t(x.Instructor), institution: t(x.Institution), desc: t(x.Description), hours: n(x.TranHours), credit: n(x.CreditHours) })),
    education: r.recordsets[1].map(x => ({ course: t(x.Course), dept: t(x.Department), institution: t(x.Institution), grade: t(x.Grade), year: t(x.YearEnd) })),
  });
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
  /* Sale ที่ไม่ใช่เจ้าหน้าที่หรือผู้จัดการ ได้เครดิตผู้แนะนำเป็นชื่อตัวเอง ยอดคิดจากราคาของรุ่นเสมอ */
  const office = has(req.user, 'STAFF', 'ADMIN', ...MANAGERS);
  const refer = office ? str(b.refer, 100) : (req.user.saleName || userOf(req));
  const r = await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('Names', sql.NVarChar(sql.MAX), JSON.stringify(names))
    .input('Source', sql.VarChar(5), source)
    .input('ReferSaleName', sql.NVarChar(100), refer)
    .input('Amount', sql.Decimal(12, 2), null)
    .input('AllowOverdue', sql.Bit, has(req.user, 'ADMIN', ...MANAGERS) && b.allowOverdue ? 1 : 0)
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
    .input('User', sql.NVarChar(100), userOf(req))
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
    .input('User', sql.NVarChar(100), userOf(req))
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
    .input('Reason', sql.NVarChar(300), why(b))
    .input('User', sql.NVarChar(100), userOf(req))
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
  /* วางบิล : เลขและวันที่ใบแจ้งหนี้  รับเงิน : วันรับเงินและเลขใบเสร็จ (sp_Tr_SetBilling ใน Database/Training_Edit.sql)
     ล้างการวางบิล / ถอยจากรับเงินต้องมีเหตุผล ถอยจากรับเงินต้องเป็นผู้จัดการ  รับบางส่วนบันทึกใน Ac_CashIn
     ทุกขั้นอยู่ในธุรกรรมเดียว ขั้นใดไม่ผ่านจะไม่มีอะไรเปลี่ยน */
  const received = num(b.received, 'ยอดที่รับ', 0) || 0;
  const paidDate = date(b.paidDate, 'วันรับเงิน');
  const cashDate = paidDate || new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const billing = (tx, st, extra, pd = paidDate) => new sql.Request(tx)
    .input('RegId', sql.Int, id)
    .input('PayStatus', sql.VarChar(5), st)
    .input('InvoiceNo', sql.VarChar(30), extra ? str(b.invoice, 30) : null)
    .input('InvoiceDate', sql.Date, extra ? date(b.invoiceDate, 'วันที่ใบแจ้งหนี้') : null)
    .input('PaidDate', sql.Date, pd)
    .input('ReceiptNo', sql.NVarChar(30), str(b.receipt, 30))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('VatAmt', sql.Decimal(12, 2), extra ? num(b.vat, 'ภาษีขาย', 0) : null)
    .input('WhtAmt', sql.Decimal(12, 2), extra ? num(b.wht, 'หัก ณ ที่จ่าย', 0) : null)
    .input('Reason', sql.NVarChar(300), why(b))
    .input('IsMgr', sql.Bit, isMgr(req))
    .execute('dbo.sp_Tr_SetBilling');
  await inTran(async tx => {
    await billing(tx, received > 0 && status === 'PAID' ? 'INV' : status, true);
    if (received <= 0) return;
    const row = (await new sql.Request(tx).input('Id', sql.Int, id).query(`
      SELECT InvoiceNo FROM dbo.Tr_Registration WHERE RegId = @Id`)).recordset[0];
    if (!row || !row.InvoiceNo) bad('รับบางส่วนต้องวางบิลและมีเลขใบแจ้งหนี้ก่อน');
    const inv = String(row.InvoiceNo).trim();
    await new sql.Request(tx)
      .input('Biz', sql.Char(3), 'TRN')
      .input('InvoiceNo', sql.NVarChar(30), inv)
      .input('PaidDate', sql.Date, cashDate)
      .input('Amount', sql.Decimal(18, 2), received)
      .input('Discount', sql.Decimal(18, 2), 0)
      .input('Fee', sql.Decimal(18, 2), 0)
      .input('Wht', sql.Decimal(18, 2), num(b.wht, 'หัก ณ ที่จ่าย', 0) || 0)
      .input('ReceiptNo', sql.NVarChar(30), str(b.receipt, 30))
      .input('WhtCertNo', sql.NVarChar(40), str(b.cert, 40))
      .input('WhtCertDate', sql.Date, date(b.certDate, 'วันที่หนังสือ'))
      .input('Note', sql.NVarChar(400), 'อบรม')
      .input('UserName', sql.NVarChar(100), userOf(req))
      .output('CashId', sql.Int)
      .execute('dbo.sp_Ac_SaveCashIn');
    /* รับครบเมื่อไม่เหลือยอดค้างในลูกหนี้ (รวมรับบางส่วนครั้งก่อน ๆ) */
    const left = (await new sql.Request(tx).input('No', sql.NVarChar(30), inv)
      .query(`SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE Biz = 'TRN' AND InvoiceNo = @No`)).recordset[0].n;
    if (status === 'PAID' || !left) await billing(tx, 'PAID', false, cashDate);
  });
  res.json({ ok: true });
}));

router.post('/class-save', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const start = date(b.start, 'วันเริ่ม');
  if (!classNo || !start) bad('ต้องมีรุ่นและวันเริ่ม');
  await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('StartDate', sql.Date, start)
    .input('Days', sql.TinyInt, num(b.days, 'จำนวนวัน', 1, 30) || 1)
    .input('Venue', sql.NVarChar(200), str(b.venue, 200))
    .input('TrainerId', sql.Int, num(b.trainerId, 'วิทยากร', 1))
    .input('Seats', sql.SmallInt, num(b.seats, 'ที่นั่ง', 1, 500))
    .input('Price', sql.Decimal(12, 2), num(b.price, 'ราคา', 0))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Tr_SaveClass');
  res.json({ ok: true });
}));

router.post('/class-cancel', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const reason = str(b.reason, 200);
  if (!classNo || !reason) bad('ต้องมีรุ่นและเหตุผล');
  const r = await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('Reason', sql.NVarChar(200), reason)
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_CancelClass');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, moved: row ? n(row.Moved) : 0, left: row ? n(row.LeftBehind) : 0, next: row ? t(row.NextClass) : null });
}));

router.post('/attendee', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  const action = str(b.action, 10);
  if (!id || !action) bad('ต้องระบุผู้เรียนและสิ่งที่แก้');
  const own = await (await pool()).request().input('Id', sql.Int, id).query(`
    SELECT g.CustomerId FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId WHERE x.AttendeeId = @Id`);
  if (!own.recordset.length) bad('ไม่พบผู้เข้าอบรม');
  await assertMine(req, t(own.recordset[0].CustomerId));
  if (action.toUpperCase() !== 'NAME' && !has(req.user, 'STAFF', 'ADMIN', ...MANAGERS)) bad('ย้ายรุ่นหรือถอนตัวทำได้โดยเจ้าหน้าที่');
  await (await pool()).request()
    .input('AttendeeId', sql.Int, id)
    .input('Action', sql.VarChar(10), action)
    .input('FullName', sql.NVarChar(150), str(b.name, 150))
    .input('Position', sql.NVarChar(100), str(b.position, 100))
    .input('Email', sql.VarChar(150), str(b.email, 150))
    .input('ToClass', sql.VarChar(20), str(b.toClass, 20))
    .input('Reason', sql.NVarChar(200), str(b.reason, 200))
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_ChangeAttendee');
  res.json({ ok: true });
}));

router.post('/attendance', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const day = num(b.day, 'วันที่', 1, 30);
  const rows = Array.isArray(b.rows) ? b.rows.map(x => ({ id: num(x.id, 'ผู้เข้าอบรม', 1), present: x.present ? '1' : '0' })).filter(x => x.id) : [];
  if (!classNo || !day || !rows.length) bad('ต้องมีรุ่น วันที่ และรายชื่อ');
  await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('DayNo', sql.TinyInt, day)
    .input('Rows', sql.NVarChar(sql.MAX), JSON.stringify(rows))
    .execute('dbo.sp_Tr_SaveAttendance');
  res.json({ ok: true });
}));

router.get('/attendance', wrap(async (req, res) => {
  const classNo = str(req.query.classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  const q = await (await pool()).request().input('C', sql.VarChar(20), classNo).query(`
    SELECT d.AttendeeId, d.DayNo, d.Present
    FROM dbo.Tr_AttendDay d
    JOIN dbo.Tr_Attendee x ON x.AttendeeId = d.AttendeeId
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = @C`);
  res.json({ rows: q.recordset.map(r => ({ id: r.AttendeeId, day: n(r.DayNo), present: !!r.Present })) });
}));

router.post('/void-cert', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  const reason = str(b.reason, 200);
  if (!id || !reason) bad('ต้องมีผู้เรียนและเหตุผล');
  await (await pool()).request()
    .input('AttendeeId', sql.Int, id)
    .input('Reason', sql.NVarChar(200), reason)
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_VoidCertificate');
  res.json({ ok: true });
}));

router.post('/discount', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  const amount = num(b.amount, 'ยอดหลังลด', 0);
  const reason = str(b.reason, 200);
  if (!id || amount == null || !reason) bad('ต้องมีการลงทะเบียน ยอด และเหตุผล');
  const own = await (await pool()).request().input('Id', sql.Int, id).query(`SELECT CustomerId FROM dbo.Tr_Registration WHERE RegId = @Id`);
  if (!own.recordset.length) bad('ไม่พบการลงทะเบียน');
  await assertMine(req, t(own.recordset[0].CustomerId));
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('Amount', sql.Decimal(12, 2), amount)
    .input('Reason', sql.NVarChar(200), reason)
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_AskDiscount');
  res.json({ ok: true });
}));

router.post('/discount-approve', need(...MANAGERS), wrap(async (req, res) => {
  const id = num((req.body || {}).id, 'การลงทะเบียน', 1);
  if (!id) bad('ต้องระบุการลงทะเบียน');
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_ApproveDiscount');
  res.json({ ok: true });
}));

router.post('/discount-reject', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  if (!id || !why(b)) bad('ต้องมีการลงทะเบียนและเหตุผล');
  await regOwn(req, id);
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('Reason', sql.NVarChar(300), why(b))
    .input('IsMgr', sql.Bit, isMgr(req))
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_RejectDiscount');
  res.json({ ok: true });
}));

async function regOwn(req, id) {
  const own = await (await pool()).request().input('Id', sql.Int, id).query(`SELECT CustomerId FROM dbo.Tr_Registration WHERE RegId = @Id`);
  if (!own.recordset.length) bad('ไม่พบการลงทะเบียน');
  await assertMine(req, t(own.recordset[0].CustomerId));
}

/* แก้การลงทะเบียน : ลูกค้า (ก่อนวางบิล) ผู้แนะนำ ที่มา  เจ้าหน้าที่ / ผู้จัดการ */
router.post('/reg-edit', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  if (!id || !why(b)) bad('ต้องมีการลงทะเบียนและเหตุผล');
  const customer = str(b.customer, 20);
  const source = str(b.source, 5);
  if (source && !['SALE', 'TEAM', 'WEB'].includes(source)) bad('ที่มาของผู้สมัครไม่ถูกต้อง');
  const setRefer = Object.prototype.hasOwnProperty.call(b, 'refer');
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('Source', sql.VarChar(5), source)
    .input('ReferSaleName', sql.NVarChar(100), setRefer ? str(b.refer, 100) : null)
    .input('SetRefer', sql.Bit, setRefer ? 1 : 0)
    .input('Reason', sql.NVarChar(300), why(b))
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_EditReg');
  res.json({ ok: true });
}));

/* เพิ่มคนในใบเดิม (ยังไม่วางบิล) : Sale ทำได้กับลูกค้าตัวเอง */
router.post('/reg-add', REG, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  const names = Array.isArray(b.names) ? b.names.map(x => ({
    name: str(x.name, 150), position: str(x.position, 100), email: str(x.email, 150),
  })).filter(x => x.name) : [];
  if (!id || !names.length) bad('ต้องมีการลงทะเบียนและชื่อผู้เข้าอบรม');
  await regOwn(req, id);
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('Names', sql.NVarChar(sql.MAX), JSON.stringify(names))
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_AddAttendees');
  res.json({ ok: true });
}));

/* ยกเลิกทั้งใบ (ยังไม่วางบิล) : เจ้าหน้าที่ / ผู้จัดการ */
router.post('/reg-cancel', EDIT, wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'การลงทะเบียน', 1);
  if (!id || !why(b)) bad('ต้องมีการลงทะเบียนและเหตุผล');
  await (await pool()).request()
    .input('RegId', sql.Int, id)
    .input('Reason', sql.NVarChar(300), why(b))
    .input('User', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Tr_CancelReg');
  res.json({ ok: true });
}));

router.post('/eval-link', EDIT, wrap(async (req, res) => {
  const classNo = str((req.body || {}).classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  const r = await (await pool()).request().input('ClassNo', sql.VarChar(20), classNo).output('Token', sql.Char(32)).execute('dbo.sp_Tr_EvalLink');
  res.json({ ok: true, token: t(r.output.Token), href: '/training/eval.html?token=' + encodeURIComponent(t(r.output.Token) || '') });
}));

router.get('/eval-public', wrap(async (req, res) => {
  const token = str(req.query.token, 32);
  if (!token) bad('ไม่พบลิงก์');
  const q = await (await pool()).request().input('T', sql.Char(32), token).query(`
    SELECT c.ClassNo, co.CourseName, StartDate = CONVERT(CHAR(10), c.StartDate, 23), l.Expires
    FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Class c ON c.ClassNo = l.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE);
    SELECT x.AttendeeId, x.FullName
    FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Registration g ON g.ClassNo = l.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE)
    ORDER BY x.FullName`);
  if (!q.recordsets[0].length) bad('ลิงก์หมดอายุหรือไม่ถูกต้อง');
  const c = q.recordsets[0][0];
  res.json({
    classNo: t(c.ClassNo), course: t(c.CourseName), start: d(c.StartDate),
    people: q.recordsets[1].map(r => ({ id: r.AttendeeId, name: t(r.FullName) })),
  });
}));

router.post('/eval-public', wrap(async (req, res) => {
  const b = req.body || {};
  const token = str(b.token, 32);
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  if (!token || !id) bad('ต้องมีลิงก์และชื่อ');
  const ok = await (await pool()).request().input('T', sql.Char(32), token).input('Id', sql.Int, id).query(`
    SELECT 1 AS ok FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Registration g ON g.ClassNo = l.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.AttendeeId = @Id AND x.Status = 'A'
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE)`);
  if (!ok.recordset.length) bad('ลิงก์หมดอายุหรือไม่ใช่ผู้เรียนของรุ่นนี้');
  await (await pool()).request()
    .input('AttendeeId', sql.Int, id)
    .input('Content', sql.TinyInt, num(b.content, 'คะแนนเนื้อหา', 1, 5))
    .input('Trainer', sql.TinyInt, num(b.trainer, 'คะแนนวิทยากร', 1, 5))
    .input('Venue', sql.TinyInt, num(b.venue, 'คะแนนสถานที่', 1, 5))
    .input('Interest', sql.VarChar(3), str(b.interest, 3) || '')
    .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
    .execute('dbo.sp_Tr_SaveEvaluation');
  res.json({ ok: true });
}));

router.get('/cert-public', wrap(async (req, res) => {
  const no = str(req.query.no, 20);
  if (!no) bad('ต้องมีเลขใบประกาศ');
  const q = await (await pool()).request().input('N', sql.VarChar(20), no).query(`
    SELECT x.FullName, co.CourseName, Issue = CONVERT(CHAR(10), x.CertIssueDate, 23),
           Expire = CONVERT(CHAR(10), x.CertExpireDate, 23), x.CertNo
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE x.CertNo = @N`);
  const row = q.recordset[0];
  if (!row) { res.json({ ok: true, found: false }); return; }
  const exp = d(row.Expire);
  const today = new Date().toISOString().slice(0, 10);
  res.json({
    ok: true, found: true, no: t(row.CertNo), name: t(row.FullName), course: t(row.CourseName),
    issue: d(row.Issue), expire: exp, valid: exp >= today,
  });
}));

/* ส่งใบประกาศทางอีเมลของผู้เรียนหนึ่งคน (ใช้ทั้งปุ่มรายคนและส่งหลายคน) */
async function certMail(id, origin) {
  const q = await (await pool()).request().input('Id', sql.Int, id).query(`
    SELECT x.FullName, x.Email, x.CertNo, co.CourseName, Expire = CONVERT(CHAR(10), x.CertExpireDate, 23)
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE x.AttendeeId = @Id AND x.CertNo IS NOT NULL`);
  const row = q.recordset[0];
  if (!row) bad('ยังไม่มีใบประกาศ');
  if (!row.Email || !String(row.Email).trim()) bad('ผู้เรียนคนนี้ไม่มีอีเมล');
  const { deliver } = require('../../tools/outbound');
  const link = (origin || '') + '/training/cert.html?no=' + encodeURIComponent(String(row.CertNo).trim());
  return deliver({
    to: String(row.Email).trim(),
    subject: 'ใบประกาศอบรม ' + String(row.CertNo).trim(),
    text: `${row.FullName}\nผ่านการอบรม ${row.CourseName}\nเลขที่ ${String(row.CertNo).trim()} หมดอายุ ${d(row.Expire)}\nตรวจสอบใบประกาศได้ที่ ${link}\n`,
  });
}

router.post('/cert-mail', EDIT, wrap(async (req, res) => {
  const id = num((req.body || {}).id, 'ผู้เข้าอบรม', 1);
  if (!id) bad('ต้องระบุผู้เรียน');
  const sent = await certMail(id, req.get('origin'));
  res.json({ ok: true, mailed: sent.length > 0, channels: sent });
}));

/* ส่งใบประกาศหลายคนในครั้งเดียว (เจ้าหน้าที่เลือกเองจากรายชื่อ) คนที่ส่งไม่ได้บอกเหตุผลแยกราย */
router.post('/cert-mail-bulk', EDIT, wrap(async (req, res) => {
  const ids = [...new Set((Array.isArray((req.body || {}).ids) ? req.body.ids : []).map(x => num(x, 'ผู้เข้าอบรม', 1)).filter(Boolean))];
  if (!ids.length) bad('ยังไม่ได้เลือกผู้เรียน');
  if (ids.length > 200) bad('ส่งได้ครั้งละไม่เกิน 200 คน');
  const out = [];
  for (const id of ids) {
    try {
      const sent = await certMail(id, req.get('origin'));
      out.push({ id, mailed: sent.length > 0, channels: sent, error: sent.length ? null : 'ยังไม่ได้ตั้งช่องทางส่ง' });
    } catch (e) { out.push({ id, mailed: false, error: e.message }); }
  }
  res.json({ ok: true, total: ids.length, mailed: out.filter(x => x.mailed).length, rows: out });
}));

/* ---------- ผู้เรียนเช็กชื่อเองด้วย QR (Usability_Common.sql ขั้น 68) ----------
   ใช้ลิงก์เดียวกับแบบประเมิน (Tr_EvalLink) เช็กได้เฉพาะวันที่อยู่ในช่วงอบรม วันที่ n = วันนี้ - วันเริ่ม + 1
   ผลลง Tr_AttendDay ผ่าน sp_Tr_SaveAttendance เหมือนเจ้าหน้าที่ติ๊ก และเก็บประวัติ (เวลา ที่อยู่เครื่อง) ไว้ใน Tr_SelfCheckIn */
const CHECKIN_SQL = `
    SELECT c.ClassNo, co.CourseName, StartDate = CONVERT(CHAR(10), c.StartDate, 23), EndDate = CONVERT(CHAR(10), c.EndDate, 23),
           DayNo = DATEDIFF(DAY, c.StartDate, CAST(GETDATE() AS DATE)) + 1,
           Open_ = CASE WHEN CAST(GETDATE() AS DATE) BETWEEN c.StartDate AND ISNULL(c.EndDate, c.StartDate) AND c.Status <> 'CANCEL' THEN 1 ELSE 0 END
    FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Class c ON c.ClassNo = l.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE)`;
const ready68 = async () => (await (await pool()).request().query(`SELECT n = CASE WHEN OBJECT_ID('dbo.Tr_SelfCheckIn') IS NULL THEN 0 ELSE 1 END`)).recordset[0].n === 1;

router.post('/checkin-qr', EDIT, wrap(async (req, res) => {
  const classNo = str((req.body || {}).classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  if (!(await ready68())) bad('ยังไม่ได้ติดตั้งฐานข้อมูลขั้น 68 (Usability_Common.sql)');
  /* ใช้ลิงก์เดิมที่ยังไม่หมดอายุ QR ที่พิมพ์แปะไว้จะได้ไม่เปลี่ยน */
  const cur = await (await pool()).request().input('C', sql.VarChar(20), classNo).query(`
    SELECT TOP (1) Token FROM dbo.Tr_EvalLink WHERE ClassNo = @C AND Expires >= CAST(GETDATE() AS DATE) ORDER BY Expires DESC, Token`);
  let token = cur.recordset.length ? t(cur.recordset[0].Token) : null;
  if (!token) {
    const r = await (await pool()).request().input('ClassNo', sql.VarChar(20), classNo).output('Token', sql.Char(32)).execute('dbo.sp_Tr_EvalLink');
    token = t(r.output.Token);
  }
  const href = '/training/checkin.html?token=' + encodeURIComponent(token);
  const QR = require('qrcode');
  const svg = await QR.toString((req.get('origin') || (req.protocol + '://' + req.get('host'))) + href, { type: 'svg', margin: 1, width: 260, errorCorrectionLevel: 'M' });
  res.json({ ok: true, token, href, svg });
}));

router.get('/checkin-public', wrap(async (req, res) => {
  const token = str(req.query.token, 32);
  if (!token) bad('ไม่พบลิงก์');
  if (!(await ready68())) bad('ระบบยังไม่เปิดให้เช็กชื่อเอง');
  const q = await (await pool()).request().input('T', sql.Char(32), token).query(CHECKIN_SQL + `;
    SELECT x.AttendeeId, x.FullName, Here = CASE WHEN a.Present = 1 THEN 1 ELSE 0 END
    FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Class c ON c.ClassNo = l.ClassNo
    JOIN dbo.Tr_Registration g ON g.ClassNo = l.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
    LEFT JOIN dbo.Tr_AttendDay a ON a.AttendeeId = x.AttendeeId AND a.DayNo = DATEDIFF(DAY, c.StartDate, CAST(GETDATE() AS DATE)) + 1
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE)
    ORDER BY x.FullName`);
  if (!q.recordsets[0].length) bad('ลิงก์หมดอายุหรือไม่ถูกต้อง');
  const c = q.recordsets[0][0];
  res.json({
    classNo: t(c.ClassNo), course: t(c.CourseName), start: d(c.StartDate), end: d(c.EndDate), day: n(c.DayNo), open: !!c.Open_,
    people: c.Open_ ? q.recordsets[1].map(r => ({ id: r.AttendeeId, name: t(r.FullName), here: !!r.Here })) : [],
  });
}));

router.post('/checkin-public', wrap(async (req, res) => {
  const b = req.body || {};
  const token = str(b.token, 32);
  const id = num(b.id, 'ผู้เข้าอบรม', 1);
  if (!token || !id) bad('ต้องมีลิงก์และชื่อ');
  if (!(await ready68())) bad('ระบบยังไม่เปิดให้เช็กชื่อเอง');
  const p = await pool();
  const q = await p.request().input('T', sql.Char(32), token).input('Id', sql.Int, id).query(CHECKIN_SQL + `;
    SELECT x.AttendeeId FROM dbo.Tr_EvalLink l
    JOIN dbo.Tr_Registration g ON g.ClassNo = l.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.AttendeeId = @Id AND x.Status = 'A'
    WHERE l.Token = @T AND l.Expires >= CAST(GETDATE() AS DATE)`);
  const c = q.recordsets[0][0];
  if (!c) bad('ลิงก์หมดอายุหรือไม่ถูกต้อง');
  if (!c.Open_) bad('เช็กชื่อได้เฉพาะวันที่มีอบรม');
  if (!q.recordsets[1].length) bad('ไม่ใช่ผู้เรียนของรุ่นนี้');
  const day = n(c.DayNo);
  if (day < 1 || day > 30) bad('เช็กชื่อได้เฉพาะวันที่มีอบรม');
  await p.request()
    .input('ClassNo', sql.VarChar(20), t(c.ClassNo))
    .input('DayNo', sql.TinyInt, day)
    .input('Rows', sql.NVarChar(sql.MAX), JSON.stringify([{ id, present: '1' }]))
    .execute('dbo.sp_Tr_SaveAttendance');
  await p.request().input('Id', sql.Int, id).input('D', sql.TinyInt, day).input('T', sql.Char(32), token)
    .input('Ip', sql.VarChar(45), String(req.ip || '').slice(0, 45))
    .query('INSERT dbo.Tr_SelfCheckIn (AttendeeId, DayNo, Token, Ip) VALUES (@Id, @D, @T, @Ip)');
  res.json({ ok: true, day, course: t(c.CourseName) });
}));

router.post('/remind', EDIT, wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SELECT x.Email, x.FullName, c.ClassNo, co.CourseName, c.Venue, StartDate = CONVERT(CHAR(10), c.StartDate, 23)
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.Tr_Registration g ON g.ClassNo = c.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
    WHERE c.Status = 'OPEN' AND c.StartDate = DATEADD(DAY, 3, CAST(GETDATE() AS DATE))
      AND NULLIF(LTRIM(x.Email), '') IS NOT NULL`);
  const { deliver } = require('../../tools/outbound');
  let nSent = 0;
  for (const r of q.recordset) {
    const sent = await deliver({
      to: String(r.Email).trim(),
      subject: 'ยืนยันการอบรม ' + t(r.ClassNo),
      text: `${t(r.FullName)}\nอบรม ${t(r.CourseName)} วันที่ ${d(r.StartDate)}\nสถานที่ ${t(r.Venue) || '-'}\nรุ่น ${t(r.ClassNo)}\n`,
    });
    if (sent.length) nSent += 1;
  }
  res.json({ ok: true, people: q.recordset.length, mailed: nSent });
}));

router.get('/today', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @pass DECIMAL(5,1) = ISNULL((SELECT TRY_CAST(SettingValue AS DECIMAL(5,1)) FROM dbo.Tr_Setting WHERE SettingKey = 'PassScore'), 60);
    SELECT c.ClassNo, co.CourseName, StartDate = CONVERT(CHAR(10), c.StartDate, 23), c.Venue, s.Pax, c.Seats
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.v_Tr_ClassSummary s ON s.ClassNo = c.ClassNo
    WHERE c.Status = 'OPEN' AND c.StartDate BETWEEN @today AND DATEADD(DAY, 7, @today)
    ORDER BY c.StartDate;
    SELECT c.ClassNo, co.CourseName, EndDate = CONVERT(CHAR(10), c.EndDate, 23),
           Pending = SUM(CASE WHEN x.Attended IS NULL THEN 1 ELSE 0 END)
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.Tr_Registration g ON g.ClassNo = c.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
    WHERE c.Status = 'OPEN' AND c.EndDate < @today
    GROUP BY c.ClassNo, co.CourseName, c.EndDate
    HAVING SUM(CASE WHEN x.Attended IS NULL THEN 1 ELSE 0 END) > 0;
    SELECT c.ClassNo, co.CourseName, Missing = SUM(CASE WHEN x.Attended = 1 AND x.Score >= @pass AND x.CertNo IS NULL THEN 1 ELSE 0 END)
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.Tr_Registration g ON g.ClassNo = c.ClassNo
    JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
    WHERE c.Status <> 'CANCEL' AND c.EndDate <= @today
    GROUP BY c.ClassNo, co.CourseName
    HAVING SUM(CASE WHEN x.Attended = 1 AND x.Score >= @pass AND x.CertNo IS NULL THEN 1 ELSE 0 END) > 0;
    SELECT f.ClassNo, co.CourseName, f.Pax, f.BreakEvenPax, StartDate = CONVERT(CHAR(10), f.StartDate, 23)
    FROM dbo.v_Tr_ClassFinance f
    JOIN dbo.Tr_Course co ON co.CourseId = (SELECT CourseId FROM dbo.Tr_Class WHERE ClassNo = f.ClassNo)
    WHERE f.Status = 'OPEN' AND f.BreakEvenPax IS NOT NULL AND f.Pax < f.BreakEvenPax
      AND f.StartDate BETWEEN @today AND DATEADD(DAY, 7, @today);
  `);
  const map = (rows, fn) => (rows || []).map(fn);
  res.json({
    asof: new Date().toISOString().slice(0, 10),
    starting: map(q.recordsets[0], r => ({ no: t(r.ClassNo), course: t(r.CourseName), start: d(r.StartDate), venue: t(r.Venue), pax: n(r.Pax), seats: n(r.Seats) })),
    unchecked: map(q.recordsets[1], r => ({ no: t(r.ClassNo), course: t(r.CourseName), end: d(r.EndDate), pending: n(r.Pending) })),
    certs: map(q.recordsets[2], r => ({ no: t(r.ClassNo), course: t(r.CourseName), missing: n(r.Missing) })),
    fill: map(q.recordsets[3], r => ({ no: t(r.ClassNo), course: t(r.CourseName), pax: n(r.Pax), need: n(r.BreakEvenPax), start: d(r.StartDate) })),
  });
}));

/* ใบเสนอราคาค่าอบรมของโปรแกรมเดิม (Subject = Training Fee, v_CL_TrainingQuotation) อ่านอย่างเดียว
   registered = มีการลงทะเบียนในระบบนี้อ้างใบนี้แล้ว · Sale เห็นเฉพาะลูกค้าตัวเองหรือใบที่ตัวเองดูแล */
router.get('/legacy-quotes', wrap(async (req, res) => {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, SubmitDate = CONVERT(CHAR(10), q.SubmitDate, 23), q.QuoPrice,
           q.PONo, PODate = CONVERT(CHAR(10), q.PODate, 23), q.Project, q.Registered
    FROM dbo.v_CL_TrainingQuotation q
    WHERE @Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me
    ORDER BY q.SubmitDate DESC, q.QNNo DESC;`);
  res.json({ ok: true, rows: q.recordset.map(r => ({
    qn: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy), date: d(r.SubmitDate), amount: Math.round(n(r.QuoPrice) * 100) / 100,
    po: t(r.PONo), poDate: d(r.PODate), project: t(r.Project), status: r.Registered ? 'REG' : r.PONo ? 'PO' : 'QUOTE' })) });
}));

router.get('/data', wrap(async (req, res) => {
  const sc = scopeOf(req);
  const part = str(req.query.part, 12);
  if (!part) {
    res.json({ ...(await forUser(req)), seeAll: sc.seeAll });
    return;
  }
  const me = sc.seeAll ? null : sc.me;
  const db = await pool();
  const reqs = db.request().input('Me', sql.NVarChar(100), me);
  if (part === 'boot') {
    const q = await reqs.query(`
      SELECT co.CourseId, co.CourseCode, co.CourseName, co.Hours, co.PublicPrice, co.InhousePrice, co.DefaultSeats, co.InstCategory, co.Active, co.CertValidYears, co.NextCourseId
      FROM dbo.Tr_Course co ORDER BY co.CourseCode;
      SELECT t.TrainerId, t.TrainerName, t.Active, t.TrainerType FROM dbo.Tr_Trainer t ORDER BY t.TrainerName;
      SELECT s.ClassNo, StartDate = CONVERT(CHAR(10), s.StartDate, 23), EndDate = CONVERT(CHAR(10), s.EndDate, 23),
             s.ClassType, s.Status, s.CourseCode, s.CourseName, s.Venue, s.TrainerName, s.Seats, s.Pax, s.Revenue, s.LowFillWarning,
             c.TrainerId, c.CourseId, c.Days, c.Price
      FROM dbo.v_Tr_ClassSummary s JOIN dbo.Tr_Class c ON c.ClassNo = s.ClassNo ORDER BY s.StartDate;
      SELECT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleName;
      SELECT SettingKey, SettingValue FROM dbo.Tr_Setting WHERE SettingKey IN ('PassScore', 'AttendPct', 'CancelFreeDays');`);
    const set = {};
    q.recordsets[4].forEach(r => { set[t(r.SettingKey)] = t(r.SettingValue); });
    res.json({
      seeAll: sc.seeAll,
      courses: q.recordsets[0].map(r => ({ id: r.CourseId, code: t(r.CourseCode), name: t(r.CourseName), hours: n(r.Hours), publicPrice: n(r.PublicPrice), inhousePrice: n(r.InhousePrice), seats: n(r.DefaultSeats), active: !!r.Active })),
      trainers: q.recordsets[1].map(r => ({ id: r.TrainerId, name: t(r.TrainerName), active: !!r.Active, type: t(r.TrainerType) || 'I', courses: [], quals: [], fee: null })),
      classes: q.recordsets[2].map(r => ({
        no: t(r.ClassNo), start: d(r.StartDate), end: d(r.EndDate), type: t(r.ClassType), st: t(r.Status),
        code: t(r.CourseCode), name: t(r.CourseName), venue: t(r.Venue), trainer: t(r.TrainerName),
        seats: n(r.Seats), pax: n(r.Pax), revenue: sc.seeAll ? n(r.Revenue) : null, lowFill: !!r.LowFillWarning,
        trainerId: r.TrainerId == null ? null : n(r.TrainerId), courseId: n(r.CourseId), days: n(r.Days) || 1, price: n(r.Price),
        cost: null, profit: null, breakEven: null, costTrainer: null, costVenue: null, costFood: null, costDoc: null, costOther: null, warns: [],
      })),
      sales: q.recordsets[3].map(r => t(r.SaleName)).filter(Boolean),
      settings: { pass: Number(set.PassScore) || 60, attend: Number(set.AttendPct) || 80, cancelDays: Number(set.CancelFreeDays) || 7 },
    });
    return;
  }
  res.json({ ...(await forUser(req)), seeAll: sc.seeAll });
}));

router.post('/target', TARGET, wrap(async (req, res) => {
  const pct = num((req.body || {}).pct, 'เป้าเติบโต', -50, 200);
  if (pct == null) bad('ต้องระบุเปอร์เซ็นต์เป้าเติบโต');
  await (await pool()).request().input('Pct', sql.Decimal(6, 2), pct).execute('dbo.sp_Tr_SetTargetGrowth');
  res.json({ ok: true, pct });
}));

module.exports = router;
module.exports.snapshot = snapshot;
