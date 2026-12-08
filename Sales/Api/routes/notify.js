/* แจ้งเตือนของผู้ที่เข้าระบบ  รายการมาจาก sp_Sys_RefreshNotify */
const express = require('express');
const { sql, pool } = require('../db');
const { wrap, num, bad } = require('./util');
const { has, MANAGERS } = require('./auth');
const log = require('./log');

const router = express.Router();

router.get('/', wrap(async (req, res) => {
  try {
    const r = await (await pool()).request().input('L', sql.NVarChar(128), req.user.login).query(`
      IF OBJECT_ID('dbo.Sys_Notify') IS NULL BEGIN SELECT ready = 0; RETURN; END
      SELECT ready = 1;
      SELECT TOP (50) NotifyID, Kind, Title, Body, Href, DocRef, Due = CONVERT(CHAR(10), DueDate, 23),
             At = CONVERT(CHAR(16), CreatedAt, 120), ReadAt
      FROM dbo.Sys_Notify
      WHERE LoginName = @L
      ORDER BY CASE WHEN ReadAt IS NULL THEN 0 ELSE 1 END, NotifyID DESC`);
    if (!r.recordsets[0][0].ready) { res.json({ ok: true, ready: false, unread: 0, rows: [] }); return; }
    const rows = r.recordsets[1].map(x => ({
      id: x.NotifyID, kind: x.Kind, title: x.Title, body: x.Body || '', href: x.Href || '',
      doc: x.DocRef || '', due: x.Due || '', at: x.At, read: !!x.ReadAt,
    }));
    res.json({ ok: true, ready: true, unread: rows.filter(x => !x.read).length, rows });
  } catch (e) {
    log.line('notify', e.message);
    res.json({ ok: true, ready: false, unread: 0, rows: [] });
  }
}));

router.post('/read', wrap(async (req, res) => {
  const all = !!(req.body && req.body.all);
  const id = all ? null : num(req.body && req.body.id, 'รายการ', 1);
  if (!all && id == null) bad('ไม่ได้ระบุรายการ');
  await (await pool()).request().input('L', sql.NVarChar(128), req.user.login).input('Id', sql.BigInt, id).query(`
    IF OBJECT_ID('dbo.Sys_Notify') IS NULL RETURN;
    UPDATE dbo.Sys_Notify SET ReadAt = SYSDATETIME()
    WHERE LoginName = @L AND ReadAt IS NULL AND (@Id IS NULL OR NotifyID = @Id)`);
  res.json({ ok: true });
}));

router.post('/refresh', wrap(async (req, res) => {
  if (!has(req.user, ...MANAGERS, 'ADMIN')) { res.status(403).json({ ok: false, error: 'อัปเดตแจ้งเตือนได้เฉพาะผู้จัดการ' }); return; }
  await (await pool()).request().execute('dbo.sp_Sys_RefreshNotify');
  res.json({ ok: true });
}));

module.exports = { router };
