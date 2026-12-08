/* ย้ายเซลล์ระหว่างกลุ่ม : /api/kpi/sale-group */
const express = require('express');
const { sql, pool } = require('../../db');
const { str, date, bad, wrap } = require('../../routes/util');

const router = express.Router();
const GROUPS = ['G1', 'G2', 'AD', 'A2'];

router.get('/sale-group', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT p.SaleName, GroupCode = g.GroupCode
    FROM dbo.Kpi_SalesPerson p
    OUTER APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @today) g
    WHERE p.IsActive = 1
    ORDER BY p.SaleName
  `);
  res.json({
    ok: true,
    people: q.recordset.map(r => ({ name: String(r.SaleName), group: r.GroupCode ? String(r.GroupCode).trim() : '' })),
  });
}));

router.post('/sale-group', wrap(async (req, res) => {
  const sale = str(req.body && req.body.sale, 100) || bad('กรุณาเลือกชื่อ');
  const group = str(req.body && req.body.group, 2);
  if (!GROUPS.includes(group)) bad('กลุ่มไม่ถูกต้อง');
  const from = date(req.body && req.body.from, 'วันที่มีผล') || bad('ระบุวันที่มีผล');
  await (await pool()).request()
    .input('SaleName', sql.NVarChar(100), sale)
    .input('GroupCode', sql.Char(2), group)
    .input('From', sql.Date, from)
    .execute('dbo.sp_Kpi_MoveSaleGroup');
  res.json({ ok: true, sale, group, from });
}));

module.exports = router;
