/* บันทึกเหตุการณ์ KPI ที่ระบบไม่มีตารางงานรองรับ : /api/kpi/process-log */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, bad, wrap } = require('../../routes/util');
const { saleKey } = require('../../routes/scope');

const router = express.Router();

const TOPICS = [
  { code: 'AD_WALK', name: 'แจ้งงาน Walk-in', hint: 'หนึ่งแถวต่อคนต่อวัน', groups: ['AD', 'A2'], pass: 'ครบ 2 ครั้ง', fail: 'ไม่ครบ' },
  { code: 'AD_MEET', name: 'เอกสารประชุม', hint: 'หนึ่งครั้งประชุมต่อหนึ่งแถว', groups: ['AD', 'A2'], pass: 'เอกสารครบ', fail: 'ไม่ครบ' },
  { code: 'AD_INFO', name: 'ส่งข้อมูลภายใน 1 วัน', hint: 'หนึ่งฉบับต่อหนึ่งแถว', groups: ['AD', 'A2'], pass: 'ทัน 1 วัน', fail: 'ช้ากว่า 1 วัน' },
  { code: 'AD_GEAR', name: 'ตรวจอุปกรณ์ Walk-in', hint: 'หนึ่งงานต่อหนึ่งแถว', groups: ['AD', 'A2'], pass: 'ตรวจและแจ้งครบ', fail: 'ไม่ครบ' },
  { code: 'AD_OSR', name: 'ติดตาม On-site Report', hint: 'คิดจากงานออกหน้างานที่มีบันทึกติดตามภายใน 14 วัน ไม่ต้องกรอก', groups: ['AD', 'A2'], pass: 'ติดตามครบ', fail: 'ยังไม่ครบ', auto: true },
  { code: 'AD_TRAIN', name: 'อบรมตาม Road Map', hint: 'คิดจากรายชื่อเข้าอบรมที่มาเรียนในรุ่นที่จบแล้ว ไม่ต้องกรอก', groups: ['AD', 'A2', 'G2'], pass: 'อบรมแล้ว', fail: 'ยังไม่ครบ', auto: true },
  { code: 'RTN_RATE', name: 'คืนสินค้า', hint: 'หนึ่งเหตุต่อหนึ่งแถว ของเซลล์กลุ่ม 2', groups: ['G2'], pass: 'มีเหตุคืน', fail: '' },
];
const byCode = new Map(TOPICS.map(t => [t.code, t]));

router.get('/process-log', wrap(async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) bad('ปีไม่ถูกต้อง');
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT p.SaleName, g.GroupCode
    FROM dbo.Kpi_SalesPerson p
    CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @today) g
    WHERE p.IsActive = 1 AND g.GroupCode IN ('G2', 'AD', 'A2')
    ORDER BY g.GroupCode, p.SaleName;
    SELECT LogId, KpiCode, EventDate = CONVERT(CHAR(10), EventDate, 23), SaleName, Passed, RefNo, Note,
           Voided = CASE WHEN VoidAt IS NULL THEN 0 ELSE 1 END, VoidReason
    FROM dbo.Kpi_ProcessLog
    WHERE EventDate >= DATEFROMPARTS(@Y, 1, 1) AND EventDate <= DATEFROMPARTS(@Y, 12, 31)
    ORDER BY EventDate DESC, LogId DESC;
  `);
  res.json({
    ok: true,
    year,
    topics: TOPICS,
    people: q.recordsets[0].map(r => ({ name: String(r.SaleName), group: String(r.GroupCode).trim() })),
    rows: q.recordsets[1].filter(r => !r.Voided).map(r => ({
      id: Number(r.LogId), code: String(r.KpiCode).trim(), date: String(r.EventDate).slice(0, 10),
      sale: String(r.SaleName), passed: !!r.Passed, ref: r.RefNo || '', note: r.Note || '',
    })),
    voided: q.recordsets[1].filter(r => r.Voided).map(r => ({
      id: Number(r.LogId), date: String(r.EventDate).slice(0, 10), sale: String(r.SaleName),
      note: r.Note || '', reason: r.VoidReason || '',
    })),
  });
}));

router.post('/process-log', wrap(async (req, res) => {
  const topic = byCode.get(str(req.body && req.body.code, 20));
  if (!topic) bad('ไม่พบหัวข้อ');
  if (topic.auto) bad('หัวข้อนี้คิดจากระบบ ไม่ต้องบันทึกเอง');
  const when = date(req.body.date, 'วันที่') || bad('กรุณาระบุวันที่');
  const sale = str(req.body.sale, 100) || bad('กรุณาเลือกชื่อ');
  const ref = str(req.body.ref, 80);
  const note = str(req.body.note, 400);
  const passed = topic.code === 'RTN_RATE' ? true : req.body.passed !== false && req.body.passed !== 0 && req.body.passed !== '0';
  const me = [saleKey(userOf(req)), saleKey(req.user && req.user.saleName)].filter(Boolean);
  if (topic.code !== 'RTN_RATE' && me.includes(saleKey(sale))) bad('บันทึกผลให้ตัวเองไม่ได้');
  const db = await pool();
  const who = await db.request().input('Name', sql.NVarChar(100), sale).input('At', sql.Date, when).query(`
    SELECT g.GroupCode
    FROM dbo.Kpi_SalesPerson p
    CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @At) g
    WHERE p.SaleName = @Name AND p.IsActive = 1
  `);
  const group = who.recordset[0] && String(who.recordset[0].GroupCode).trim();
  if (!group || !topic.groups.includes(group)) bad('ชื่อนี้ไม่อยู่ในกลุ่มของหัวข้อนี้');
  if (topic.code === 'AD_WALK') {
    const dup = await db.request().input('Name', sql.NVarChar(100), sale).input('At', sql.Date, when).query(`
      SELECT 1 AS x FROM dbo.Kpi_ProcessLog WHERE KpiCode = 'AD_WALK' AND SaleName = @Name AND EventDate = @At AND VoidAt IS NULL
    `);
    if (dup.recordset.length) bad('วันนี้บันทึก Walk-in ของคนนี้แล้ว');
  }
  await db.request()
    .input('Code', sql.VarChar(20), topic.code)
    .input('At', sql.Date, when)
    .input('Name', sql.NVarChar(100), sale)
    .input('Passed', sql.Bit, passed ? 1 : 0)
    .input('Ref', sql.NVarChar(80), ref)
    .input('Note', sql.NVarChar(400), note)
    .input('By', sql.NVarChar(100), userOf(req))
    .query(`INSERT dbo.Kpi_ProcessLog (KpiCode, EventDate, SaleName, Passed, RefNo, Note, CreatedBy)
            VALUES (@Code, @At, @Name, @Passed, @Ref, @Note, @By)`);
  res.json({ ok: true });
}));

router.post('/process-log/remove', wrap(async (req, res) => {
  const id = Number(req.body && req.body.id);
  const reason = str(req.body && req.body.reason, 300);
  if (!Number.isInteger(id) || id < 1) bad('ไม่พบรายการ');
  if (!reason) bad('ยกเลิกต้องใส่เหตุผล');
  const q = await (await pool()).request()
    .input('Id', sql.Int, id).input('By', sql.NVarChar(100), userOf(req)).input('Reason', sql.NVarChar(300), reason)
    .query(`UPDATE dbo.Kpi_ProcessLog SET VoidAt = SYSDATETIME(), VoidBy = @By, VoidReason = @Reason
            OUTPUT INSERTED.LogId WHERE LogId = @Id AND VoidAt IS NULL`);
  if (!q.recordset.length) bad('ไม่พบรายการหรือยกเลิกไปแล้ว');
  res.json({ ok: true });
}));

module.exports = router;
