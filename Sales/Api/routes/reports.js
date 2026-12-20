/* สมัครรับรายงานตามบทบาท : ตาราง dbo.Sys_ReportSubscription (Database/Report_Subscription.sql)
   ผู้จัดการและผู้ดูแลระบบตั้งได้ว่าแต่ละรายงานส่งให้บทบาทใดบ้าง (ใช้โดย tools/*.js ที่แจ้งผ่าน outbox) */
const express = require('express');
const { sql, pool } = require('../db');
const { str, bad, wrap } = require('./util');

const router = express.Router();

const REPORTS = [
  { code: 'WEEKLY', name: 'สรุปผู้บริหารรายสัปดาห์' },
  { code: 'COMMISSION', name: 'สรุปค่าคอมมิชชันประจำเดือน' },
  { code: 'CALQUALITY', name: 'ตรวจคุณภาพข้อมูล CalLAB' },
];

router.get('/', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Ready = CASE WHEN OBJECT_ID('dbo.Sys_ReportSubscription') IS NULL THEN 0 ELSE 1 END;
    SELECT RoleCode, RoleText FROM dbo.Sys_Role ORDER BY SortNo;
    SELECT ReportCode, RoleCode FROM dbo.Sys_ReportSubscription WHERE IsActive = 1;`);
  const ready = !!(q.recordsets[0][0].Ready);
  const roles = q.recordsets[1].map(r => ({ code: r.RoleCode, text: r.RoleText }));
  const subscriptions = ready ? q.recordsets[2].map(r => ({ report: r.ReportCode, role: r.RoleCode })) : [];
  res.json({ ok: true, ready, reports: REPORTS, roles, subscriptions });
}));

router.post('/', wrap(async (req, res) => {
  const b = req.body || {};
  const report = str(b.report, 20);
  const roles = (Array.isArray(b.roles) ? b.roles : []).map(r => str(r, 20)).filter(Boolean);
  if (!REPORTS.some(r => r.code === report)) bad('ไม่รู้จักรายงานนี้');
  const r = await (await pool()).request()
    .input('ReportCode', sql.VarChar(20), report)
    .input('Roles', sql.NVarChar(400), JSON.stringify(roles))
    .input('ByUser', sql.NVarChar(100), req.user.name)
    .execute('dbo.sp_Sys_SaveReportSubscription');
  res.json({ ok: true, count: Number(r.recordset[0].Count) || 0 });
}));

module.exports = { router };