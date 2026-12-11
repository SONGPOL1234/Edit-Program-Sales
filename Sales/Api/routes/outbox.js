/* หน้า monitor ตาราง dbo.Sys_Outbox : ดูงาน PENDING / FAILED / ค้าง และรีไดรฟ์เอง
   ผู้ใช้งาน : ผู้จัดการ / ADMIN (ต่อจากหน้า admin/audit.html) */
const express = require('express');
const { sql, pool } = require('../db');
const { str, num, bad, wrap } = require('./util');
const log = require('./log');

const router = express.Router();

const STATUS = ['PENDING', 'FAILED', 'SENT'];

router.get('/', wrap(async (req, res) => {
  const status = STATUS.includes(req.query.status) ? req.query.status : null;
  const q = str(req.query.q, 100);
  const top = Math.min(500, Math.max(1, num(req.query.top, 'จำนวน', 1, 500) || 200));
  try {
    const r = await (await pool()).request()
      .input('Status', sql.VarChar(10), status)
      .input('Q', sql.NVarChar(100), q ? '%' + q.replace(/[%_[\]]/g, '') + '%' : null)
      .input('Top', sql.Int, top)
      .query(`
        IF OBJECT_ID('dbo.Sys_Outbox') IS NULL BEGIN SELECT ready = 0; RETURN; END
        SELECT ready = 1;
        SELECT
          Pending = SUM(CASE WHEN Status = 'PENDING' THEN 1 ELSE 0 END),
          Stuck   = SUM(CASE WHEN Status = 'PENDING' AND NextTryAt <= SYSDATETIME() THEN 1 ELSE 0 END),
          Failed  = SUM(CASE WHEN Status = 'FAILED' THEN 1 ELSE 0 END),
          Sent    = SUM(CASE WHEN Status = 'SENT' THEN 1 ELSE 0 END)
        FROM dbo.Sys_Outbox;
        SELECT TOP (@Top) OutboxID, EventType, RefNo, Payload, Status, Attempts,
               NextTryAt = CONVERT(CHAR(19), NextTryAt, 120), LastError,
               CreatedAt = CONVERT(CHAR(19), CreatedAt, 120), SentAt = CONVERT(CHAR(19), SentAt, 120)
        FROM dbo.Sys_Outbox
        WHERE (@Status IS NULL OR Status = @Status)
          AND (@Q IS NULL OR EventType LIKE @Q OR RefNo LIKE @Q OR LastError LIKE @Q)
        ORDER BY OutboxID DESC;`);
    if (!r.recordsets[0][0].ready) { res.json({ ok: true, ready: false, sum: {}, rows: [] }); return; }
    const s = r.recordsets[1][0] || {};
    res.json({
      ok: true, ready: true,
      sum: {
        pending: Number(s.Pending) || 0, stuck: Number(s.Stuck) || 0,
        failed: Number(s.Failed) || 0, sent: Number(s.Sent) || 0,
      },
      rows: r.recordsets[2].map(x => ({
        id: x.OutboxID, type: x.EventType, ref: x.RefNo || '', payload: x.Payload || '',
        status: x.Status, attempts: x.Attempts, nextTry: x.NextTryAt, lastError: x.LastError || '',
        created: x.CreatedAt, sent: x.SentAt,
      })),
    });
  } catch (e) {
    log.line('outbox-read', e.message);
    res.json({ ok: true, ready: false, sum: {}, rows: [] });
  }
}));

/* รีไดรฟ์ : FAILED กลับเป็น PENDING (เริ่มนับใหม่) ส่วน PENDING ที่ค้างให้ลองใหม่ทันที */
router.post('/retry', wrap(async (req, res) => {
  const b = req.body || {};
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter(n => Number.isInteger(n) && n > 0))] : [];
  if (!ids.length && !b.all) bad('ไม่ได้ระบุรายการ');
  const scope = ids.length
    ? `OutboxID IN (${ids.join(',')}) AND Status IN ('PENDING','FAILED')`
    : `Status = '${b.status === 'PENDING' ? 'PENDING' : 'FAILED'}'`;
  const r = await (await pool()).request().query(`
    IF OBJECT_ID('dbo.Sys_Outbox') IS NULL BEGIN SELECT changed = 0; RETURN; END
    UPDATE dbo.Sys_Outbox SET
      Status    = 'PENDING',
      Attempts  = CASE WHEN Status = 'FAILED' THEN 0 ELSE Attempts END,
      NextTryAt = SYSDATETIME(),
      LastError = CASE WHEN Status = 'FAILED' THEN NULL ELSE LastError END
    WHERE ${scope};
    SELECT changed = @@ROWCOUNT;`);
  res.json({ ok: true, changed: r.recordset[0].changed });
}));

module.exports = { router };