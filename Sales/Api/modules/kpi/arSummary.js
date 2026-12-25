/* สรุปลูกหนี้ให้หน้าเฝ้าระบบ (/ops/) : ยอดค้าง เกินกำหนด อายุหนี้ และเก็บเงินทันกำหนด จาก v_Ac_OpenInvoice */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const num = v => Math.round((Number(v) || 0) * 100) / 100;
const text = v => v == null ? '' : String(v).trim();
const BUCKETS = ['CURRENT', 'A30', 'A60', 'A90', 'A90P'];

router.get('/ar-summary', wrap(async (req, res) => {
  const nowY = new Date().getFullYear();
  let year = Number(req.query.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) year = nowY;
  const q = await (await pool()).request().input('Year', sql.Int, year).query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @from DATE = DATEFROMPARTS(@Year, 1, 1);
    DECLARE @to DATE = CASE WHEN @Year = YEAR(@today) THEN @today ELSE DATEFROMPARTS(@Year, 12, 31) END;

    IF OBJECT_ID('tempdb..#open') IS NOT NULL DROP TABLE #open;
    SELECT InvoiceNo, Biz, CustomerID, CustomerName, SaleName, Amount, Due, DaysOver, IsOver
    INTO #open FROM dbo.v_Ac_OpenInvoice;

    SELECT AsOf = CONVERT(CHAR(10), @today, 23),
           YearFrom = CONVERT(CHAR(10), @from, 23), YearTo = CONVERT(CHAR(10), @to, 23),
           OpenN = COUNT(*), OpenAmt = ISNULL(SUM(Amount), 0),
           OverN = ISNULL(SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END), 0),
           OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
           MaxDays = ISNULL(MAX(CASE WHEN IsOver = 1 THEN DaysOver END), 0),
           CurN = ISNULL(SUM(CASE WHEN IsOver = 0 THEN 1 ELSE 0 END), 0),
           CurAmt = ISNULL(SUM(CASE WHEN IsOver = 0 THEN Amount ELSE 0 END), 0)
    FROM #open;

    SELECT Bucket, n = COUNT(*), amt = SUM(Amount)
    FROM (
      SELECT Amount, Bucket = CASE WHEN IsOver = 0 THEN 'CURRENT'
                                    WHEN DaysOver <= 30 THEN 'A30'
                                    WHEN DaysOver <= 60 THEN 'A60'
                                    WHEN DaysOver <= 90 THEN 'A90'
                                    ELSE 'A90P' END
      FROM #open
    ) a
    GROUP BY Bucket;

    /* เก็บได้ภายในเครดิต : ใบสอบเทียบที่วันครบกำหนดอยู่ในปี เทียบวันที่มีเลข RV กับวันครบกำหนด
       (DueDate ในหัว IV จริง ถ้ามี ไม่งั้นวันที่ใบ + เทอมของรหัสบนใบ นิยามเดียวกับ v_Ac_OpenInvoice) */
    ;WITH cfg AS (
      SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30)
    ), inv AS (
      SELECT InvoiceNo = t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate), CustomerID = MIN(t.CustomerID),
             Paid = CASE WHEN SUM(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL THEN 1 ELSE 0 END) = 0 THEN 1 ELSE 0 END,
             PaidDate = MAX(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL THEN t.TaxInvoiceDate END)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
    )
    SELECT DueN = COUNT(*),
           OnTime = ISNULL(SUM(CASE WHEN i.Paid = 1 AND i.PaidDate <= d.Due THEN 1 ELSE 0 END), 0),
           Late = ISNULL(SUM(CASE WHEN i.Paid = 1 AND (i.PaidDate IS NULL OR i.PaidDate > d.Due) THEN 1 ELSE 0 END), 0),
           Still = ISNULL(SUM(CASE WHEN i.Paid = 0 THEN 1 ELSE 0 END), 0)
    FROM inv i
    CROSS JOIN cfg
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = i.CustomerID
    OUTER APPLY (SELECT TOP (1) v.DueDate FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = i.InvoiceNo) h
    CROSS APPLY (SELECT Due = COALESCE(h.DueDate, DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), i.InvoiceDate))) d
    WHERE d.Due >= @from AND d.Due <= @to;

    DROP TABLE #open;
  `);
  const head = q.recordsets[0][0] || {};
  const age = new Map(q.recordsets[1].map(r => [text(r.Bucket), { n: Number(r.n) || 0, amount: num(r.amt) }]));
  const col = q.recordsets[2][0] || {};
  const due = Number(col.DueN) || 0, onTime = Number(col.OnTime) || 0;
  res.json({
    ok: true, year,
    asof: text(head.AsOf), from: text(head.YearFrom), to: text(head.YearTo),
    open: { n: Number(head.OpenN) || 0, amount: num(head.OpenAmt) },
    overdue: { n: Number(head.OverN) || 0, amount: num(head.OverAmt), maxDays: Number(head.MaxDays) || 0 },
    aging: BUCKETS.map(b => ({ bucket: b, n: (age.get(b) || {}).n || 0, amount: (age.get(b) || {}).amount || 0 })),
    collect: { due, onTime, late: Number(col.Late) || 0, still: Number(col.Still) || 0, pct: due ? Math.round(onTime * 1000 / due) / 10 : null },
  });
}));

module.exports = router;
