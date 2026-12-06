/* อบรมกลุ่ม 2 : หลักสูตร วิทยากร รุ่น ลงทะเบียน อ่านวิว Tr_ เขียนผ่าน sp_Tr_* */
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, date, num, wrap } = require('../../routes/util');

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

router.get('/data', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT CourseId, CourseCode, CourseName, Hours, PublicPrice, InhousePrice, DefaultSeats, InstCategory, Active
    FROM dbo.Tr_Course ORDER BY CourseCode;
    SELECT TrainerId, TrainerName, Expertise, Active FROM dbo.Tr_Trainer WHERE Active = 1 ORDER BY TrainerName;
    SELECT ClassNo, StartDate = CONVERT(CHAR(10), StartDate, 23), EndDate = CONVERT(CHAR(10), EndDate, 23),
           ClassType, Status, CourseCode, CourseName, Venue, TrainerName, Seats, Pax, FillPct, Revenue, CustomerId
    FROM dbo.v_Tr_ClassSummary ORDER BY StartDate;
    SELECT TOP (200) g.RegId, g.ClassNo, g.CustomerId, g.Amount, g.Source, g.ReferSaleName,
           D = CONVERT(CHAR(10), g.RegDate, 23),
           Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee x WHERE x.RegId = g.RegId)
    FROM dbo.Tr_Registration g ORDER BY g.RegId DESC;
    SELECT TOP (200) x.AttendeeId, x.FullName, x.Attended, x.Score, x.CertNo, g.ClassNo
    FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    ORDER BY x.AttendeeId DESC;
  `);
  res.json({
    courses: q.recordsets[0].map(r => ({
      id: r.CourseId, code: t(r.CourseCode), name: t(r.CourseName), hours: n(r.Hours),
      publicPrice: n(r.PublicPrice), inhousePrice: n(r.InhousePrice), seats: n(r.DefaultSeats),
      category: r.InstCategory, active: !!r.Active,
    })),
    trainers: q.recordsets[1].map(r => ({ id: r.TrainerId, name: t(r.TrainerName), expertise: t(r.Expertise) })),
    classes: q.recordsets[2].map(r => ({
      no: t(r.ClassNo), start: d(r.StartDate), end: d(r.EndDate), type: t(r.ClassType), st: t(r.Status),
      code: t(r.CourseCode), name: t(r.CourseName), venue: t(r.Venue), trainer: t(r.TrainerName),
      seats: n(r.Seats), pax: n(r.Pax), fill: r.FillPct == null ? null : n(r.FillPct), revenue: n(r.Revenue), cid: t(r.CustomerId),
    })),
    regs: q.recordsets[3].map(r => ({
      id: r.RegId, classNo: t(r.ClassNo), cid: t(r.CustomerId), amount: n(r.Amount),
      source: t(r.Source), refer: t(r.ReferSaleName), date: d(r.D), pax: n(r.Pax),
    })),
    attendees: q.recordsets[4].map(r => ({
      id: r.AttendeeId, name: t(r.FullName), attended: r.Attended == null ? null : !!r.Attended,
      score: r.Score == null ? null : n(r.Score), cert: t(r.CertNo), classNo: t(r.ClassNo),
    })),
  });
}));

router.post('/course', wrap(async (req, res) => {
  const b = req.body || {};
  const code = str(b.code, 20);
  const name = str(b.name, 250);
  const hours = num(b.hours, 'ชั่วโมง', 0.5, 999);
  const pub = num(b.publicPrice, 'ราคา public', 0);
  const inn = num(b.inhousePrice, 'ราคา in-house', 0);
  if (!code || !name || hours == null || pub == null || inn == null) bad('ต้องมีรหัส ชื่อ ชั่วโมง และราคา');
  const r = await (await pool()).request()
    .input('CourseCode', sql.VarChar(20), code)
    .input('CourseName', sql.NVarChar(250), name)
    .input('Hours', sql.Decimal(5, 1), hours)
    .input('PublicPrice', sql.Decimal(12, 2), pub)
    .input('InhousePrice', sql.Decimal(12, 2), inn)
    .input('Seats', sql.SmallInt, num(b.seats, 'ที่นั่ง', 1, 500) || 25)
    .input('Category', sql.TinyInt, num(b.category, 'หมวด', 0, 5) ?? 5)
    .execute('dbo.sp_Tr_SaveCourse');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, id: row && row.CourseId, code: row && row.CourseCode });
}));

router.post('/trainer', wrap(async (req, res) => {
  const name = str((req.body || {}).name, 150);
  if (!name) bad('ต้องมีชื่อวิทยากร');
  const r = await (await pool()).request()
    .input('TrainerName', sql.NVarChar(150), name)
    .input('Expertise', sql.NVarChar(200), str((req.body || {}).expertise, 200))
    .execute('dbo.sp_Tr_SaveTrainer');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, id: row && Number(row.TrainerId), name: row && row.TrainerName });
}));

router.post('/class', wrap(async (req, res) => {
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

router.post('/register', wrap(async (req, res) => {
  const b = req.body || {};
  const classNo = str(b.classNo, 20);
  const customer = str(b.customer, 20);
  const names = Array.isArray(b.names) ? b.names.map(x => ({
    name: str(x.name, 150), position: str(x.position, 100), email: str(x.email, 150),
  })).filter(x => x.name) : [];
  if (!classNo || !customer || !names.length) bad('ต้องมีรุ่น ลูกค้า และชื่อผู้เข้าอบรม');
  const r = await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), classNo)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('Names', sql.NVarChar(sql.MAX), JSON.stringify(names))
    .input('Source', sql.VarChar(5), str(b.source, 5) || 'TEAM')
    .input('ReferSaleName', sql.NVarChar(100), str(b.refer, 100))
    .input('Amount', sql.Decimal(12, 2), num(b.amount, 'ยอด', 0))
    .output('RegId', sql.Int)
    .execute('dbo.sp_Tr_Register');
  res.json({ ok: true, id: r.output.RegId });
}));

router.post('/result', wrap(async (req, res) => {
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

router.post('/certificates', wrap(async (req, res) => {
  const classNo = str((req.body || {}).classNo, 20);
  if (!classNo) bad('ต้องระบุรุ่น');
  const r = await (await pool()).request().input('ClassNo', sql.VarChar(20), classNo).execute('dbo.sp_Tr_IssueCertificates');
  res.json({ ok: true, certs: (r.recordset || []).map(x => ({ name: t(x.FullName), no: t(x.CertNo), expire: d(x.CertExpireDate) })) });
}));

module.exports = router;
