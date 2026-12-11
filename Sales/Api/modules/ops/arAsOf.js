/* ลูกหนี้ค้าง ณ วันที่ : /api/ops/ar-asof?date= วันนี้ใช้เงื่อนไขเดียวกับหน้ารายการ และเก็บยอดวันนั้นไว้ */
const express = require('express');
const { sql, pool } = require('../../db');
const { date, bad, wrap } = require('../../routes/util');

const router = express.Router();

function todayIso() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

router.get('/ar-asof', wrap(async (req, res) => {
  const at = date(req.query.date, 'วันที่') || bad('ระบุวันที่');
  const today = todayIso();
  if (at > today) bad('วันที่ต้องไม่เกินวันนี้');
  const db = await pool();
  const q = await db.request().input('At', sql.Date, at).execute('dbo.sp_Ac_ArAsOf');
  const r = q.recordset[0] || {};
  const row = {
    date: at,
    open: { n: Number(r.OpenN) || 0, amount: Number(r.OpenAmt) || 0 },
    overdue: { n: Number(r.OverN) || 0, amount: Number(r.OverAmt) || 0 },
  };
  if (at === today) {
    await db.request()
      .input('AsOf', sql.Date, at)
      .input('OpenN', sql.Int, row.open.n)
      .input('OpenAmt', sql.Decimal(18, 2), row.open.amount)
      .input('OverN', sql.Int, row.overdue.n)
      .input('OverAmt', sql.Decimal(18, 2), row.overdue.amount)
      .query(`
        MERGE dbo.Ac_ArDay AS t
        USING (SELECT @AsOf AS AsOf) s ON t.AsOf = s.AsOf
        WHEN MATCHED THEN UPDATE SET OpenN = @OpenN, OpenAmt = @OpenAmt, OverN = @OverN, OverAmt = @OverAmt, SavedAt = SYSDATETIME()
        WHEN NOT MATCHED THEN INSERT (AsOf, OpenN, OpenAmt, OverN, OverAmt) VALUES (@AsOf, @OpenN, @OpenAmt, @OverN, @OverAmt);
      `);
  }
  res.json({ ok: true, ...row });
}));

module.exports = router;
