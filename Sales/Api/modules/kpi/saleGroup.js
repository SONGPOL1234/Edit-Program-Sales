/* ย้ายเซลล์ระหว่างกลุ่ม : /api/kpi/sale-group */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, bad, wrap } = require('../../routes/util');

const router = express.Router();
const GROUPS = ['G1', 'G2', 'AD', 'A2'];

router.get('/sale-group', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT p.SaleName, GroupCode = g.GroupCode
    FROM dbo.Kpi_SalesPerson p
    OUTER APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @today) g
    WHERE p.IsActive = 1
    ORDER BY p.SaleName
  `);
  const body = {
    ok: true,
    people: q.recordset.map(r => ({ name: String(r.SaleName), group: r.GroupCode ? String(r.GroupCode).trim() : '' })),
  };
  const sale = str(req.query.sale, 100), group = str(req.query.group, 2);
  if (sale && GROUPS.includes(group)) {
    const from = date(req.query.from, 'วันที่มีผล');
    const year = from ? Number(String(from).slice(0, 4)) : new Date().getFullYear();
    const w = await db.request().input('Sale', sql.NVarChar(100), sale).input('Group', sql.Char(2), group).input('Y', sql.SmallInt, year).query(`
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      DECLARE @Now CHAR(2) = (SELECT TOP 1 GroupCode FROM dbo.fn_Kpi_SaleGroupAt(@Sale, @today));
      SELECT NowGroup = RTRIM(@Now);
      SELECT KpiCode, Weight, Side = 'OLD' FROM dbo.fn_Kpi_GroupKpiAt(@Y) WHERE GroupCode = @Now
      UNION ALL
      SELECT KpiCode, Weight, 'NEW' FROM dbo.fn_Kpi_GroupKpiAt(@Y) WHERE GroupCode = @Group`);
    const now = w.recordsets[0][0] ? String(w.recordsets[0][0].NowGroup || '').trim() : '';
    const olds = new Map(), news = new Map();
    for (const r of w.recordsets[1]) {
      (String(r.Side).trim() === 'NEW' ? news : olds).set(String(r.KpiCode).trim(), Number(r.Weight));
    }
    const codes = new Set([...olds.keys(), ...news.keys()]);
    body.impact = {
      sale, group, now,
      weights: [...codes].filter(c => olds.get(c) !== news.get(c)).map(c => ({ code: c, old: olds.has(c) ? olds.get(c) : null, next: news.has(c) ? news.get(c) : null })),
    };
  }
  res.json(body);
}));

router.post('/sale-group', wrap(async (req, res) => {
  const sale = str(req.body && req.body.sale, 100) || bad('กรุณาเลือกชื่อ');
  const group = str(req.body && req.body.group, 2);
  const reason = str(req.body && req.body.reason, 300);
  if (!GROUPS.includes(group)) bad('กลุ่มไม่ถูกต้อง');
  if (!reason) bad('ย้ายกลุ่มต้องใส่เหตุผล');
  const from = date(req.body && req.body.from, 'วันที่มีผล') || bad('ระบุวันที่มีผล');
  const db = await pool();
  await db.request().input('Sale', sql.NVarChar(100), sale).input('Group', sql.Char(2), group)
    .input('From', sql.Date, from).input('Reason', sql.NVarChar(300), reason).input('By', sql.NVarChar(100), userOf(req))
    .query(`INSERT dbo.Kpi_GroupMoveLog (SaleName, FromGroup, ToGroup, ValidFrom, Reason, ByName)
            SELECT @Sale, g.GroupCode, @Group, @From, @Reason, @By
            FROM (SELECT GroupCode FROM dbo.fn_Kpi_SaleGroupAt(@Sale, CAST(GETDATE() AS DATE))) g`);
  await db.request()
    .input('SaleName', sql.NVarChar(100), sale)
    .input('GroupCode', sql.Char(2), group)
    .input('From', sql.Date, from)
    .execute('dbo.sp_Kpi_MoveSaleGroup');
  res.json({ ok: true, sale, group, from });
}));

module.exports = router;
