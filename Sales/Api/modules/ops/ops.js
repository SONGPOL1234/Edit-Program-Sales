/* เฝ้าสำหรับผู้จัดการฝ่ายขาย : โมดูล บัญชีลูกหนี้ และงานตามเวลา (Database/Ops_Monitor.sql) */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, wrap } = require('../../routes/util');
const weekly = require('./weekly');

const router = express.Router();
router.use(require('./arAsOf'));
router.use(require('./modules'));   // รายงานแต่ละโมดูล
router.use(require('./calreadiness'));   // ความพร้อมย้ายข้อมูล CalLAB
router.use(require('./decommission'));   // รายงานปิดระบบ CalLAB + เช็กลิสต์หยุด sync
/* KPI เซลล์สอบเทียบ (/api/ops/salescal) อยู่ที่ modules/kpi/salescal.js  server.js ต่อ kpi.api ที่ /api/ops ด้วย */

function mapRow(r) {
  return {
    id: r.CheckId, module: r.ModuleCode, code: r.CheckCode, title: r.Title, status: r.Status,
    detail: r.Detail || '', at: r.At, by: r.CheckedBy || '',
  };
}

const LATEST = `
  SELECT CheckId, ModuleCode, CheckCode, Title, Status, Detail, CheckedBy,
         At = CONVERT(CHAR(19), CheckedAt, 120)
  FROM dbo.v_Sys_ModuleCheckLatest
  ORDER BY ModuleCode, CheckCode`;

async function latest(db) {
  const head = await db.request().query(`SELECT Db = DB_NAME(), At = CONVERT(CHAR(19), SYSDATETIME(), 120)`);
  const rows = await db.request().query(LATEST);
  return { ok: true, db: head.recordset[0].Db, at: head.recordset[0].At, rows: rows.recordset.map(mapRow) };
}

router.get('/', wrap(async (req, res) => {
  res.json(await latest(await pool()));
}));

router.post('/run', wrap(async (req, res) => {
  const db = await pool();
  await db.request().input('User', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Sys_RunModuleChecks');
  res.json(await latest(db));
}));

/* ปิดผล KPI ของเดือนก่อน แล้วตรวจใหม่ เพื่อให้แถวปิดเดือนบนหน้าเฝ้าอัปเดต */
router.post('/close-month', wrap(async (req, res) => {
  const db = await pool();
  await db.request().execute('dbo.sp_Kpi_CloseLastMonth');
  await db.request().input('User', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Sys_RunModuleChecks');
  res.json(await latest(db));
}));

router.get('/history', wrap(async (req, res) => {
  const rows = await (await pool()).request().query(`
    SELECT TOP (200) CheckId, ModuleCode, CheckCode, Title, Status, Detail, CheckedBy,
           At = CONVERT(CHAR(19), CheckedAt, 120)
    FROM dbo.Sys_ModuleCheck ORDER BY CheckId DESC`);
  res.json({ ok: true, rows: rows.recordset.map(mapRow) });
}));

router.get('/weekly', wrap(async (req, res) => {
  res.json({ ok: true, ...(await weekly.report()) });
}));

module.exports = router;
