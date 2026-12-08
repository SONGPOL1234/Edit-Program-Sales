/* สรุปผู้บริหารรายสัปดาห์ อ่านจากวิวที่มีอยู่แล้ว */
const { pool } = require('../../db');

async function report() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT AsOf = CONVERT(CHAR(10), @today, 23),
           OpenN = COUNT(*), OpenAmt = ISNULL(SUM(Amount), 0),
           OverN = SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END),
           OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount END), 0)
    FROM dbo.v_Ac_OpenInvoice;
    SELECT Pending = COUNT(*) FROM dbo.Qt_QuoteApproval a
      JOIN dbo.v_Qt_ApprovalState s ON s.ApprovalId = a.ApprovalId
      WHERE a.Status = 'PENDING' AND s.State = 'PENDING';
    SELECT WaitPo = COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus = 'WAIT_PO';
    SELECT Soon = COUNT(*) FROM dbo.Qt_Quotation
      WHERE QStatus = 'WAIT_PO'
        AND COALESCE(DueDate, DATEADD(DAY, 30, SubmitDate)) >= @today
        AND COALESCE(DueDate, DATEADD(DAY, 30, SubmitDate)) < DATEADD(DAY, 8, @today);
    SELECT PayLate = COUNT(*) FROM dbo.Ac_CollectLog l
      JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = l.InvoiceNo AND o.CustomerID = l.CustomerID
      WHERE l.Result = 'PROMISE' AND l.PromiseDate < @today
        AND l.LogID = (SELECT MAX(x.LogID) FROM dbo.Ac_CollectLog x WHERE x.InvoiceNo = l.InvoiceNo AND x.CustomerID = l.CustomerID);
    SELECT TOP (8) o.InvoiceNo, o.CustomerName, o.Amount, Due = CONVERT(CHAR(10), o.Due, 23)
    FROM dbo.v_Ac_OpenInvoice o WHERE o.IsOver = 1 ORDER BY o.Amount DESC;
  `);
  const a = q.recordsets[0][0];
  const money = v => Math.round(Number(v || 0) * 100) / 100;
  return {
    asof: a.AsOf,
    ar: { openN: a.OpenN, openAmt: money(a.OpenAmt), overN: a.OverN, overAmt: money(a.OverAmt) },
    approvals: q.recordsets[1][0].Pending,
    waitPo: q.recordsets[2][0].WaitPo,
    soon: q.recordsets[3][0].Soon,
    payLate: q.recordsets[4][0].PayLate,
    overdue: q.recordsets[5].map(r => ({ no: r.InvoiceNo, name: r.CustomerName || '', amount: money(r.Amount), due: r.Due })),
  };
}

module.exports = { report };
