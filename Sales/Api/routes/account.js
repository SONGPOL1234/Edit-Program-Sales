/* API ส่วนบัญชี : ลูกหนี้จากใบแจ้งหนี้ที่ซิงก์แล้ว
   สอบเทียบอ่านจาก St_ItemTrack (IV / RV)  สินค้าอ่านจาก Pd_SaleLine เมื่อมีการขาย
   การรับชำระมาจากโปรแกรมเดิมตอนซิงก์  วงเงินเครดิตบันทึกผ่าน sp_Cus_SetCreditLimit     */
const express = require('express');
const { sql, pool } = require('../db');
const { userOf, str, num: reqNum, bad, wrap } = require('./util');

const router = express.Router();

const INV_FIELDS = ['InvoiceNo', 'InvoiceDate', 'CustomerID', 'CustomerName', 'SaleName', 'Biz', 'Items', 'Amount',
  'TaxInvoiceNo', 'TaxInvoiceDate', 'Days', 'Status'];
const LINE_FIELDS = ['InvoiceNo', 'Ref', 'Description', 'Amount', 'Biz'];

const num = v => v == null ? 0 : Number(v);
const text = v => v == null ? null : String(v).trim() || null;

router.get('/data', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23),
           PayFollowDays = (SELECT PayFollowDays FROM dbo.St_Setting);

    SELECT InvoiceNo, InvoiceDate = CONVERT(CHAR(10), InvoiceDate, 23), CustomerID, CustomerName, SaleName,
           Biz, Items, Amount, TaxInvoiceNo, TaxInvoiceDate = CONVERT(CHAR(10), TaxInvoiceDate, 23), Days,
           Status = CASE WHEN PaidItems = 0 THEN 'OPEN' WHEN PaidItems < Items THEN 'PARTIAL' ELSE 'PAID' END
    FROM (
      SELECT t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate), CustomerID = MIN(t.CustomerID),
             CustomerName = MIN(t.CustomerName), SaleName = MIN(t.ControlBy), Biz = 'CAL',
             Items = COUNT(*), Amount = SUM(ISNULL(t.UnitPrice, 0)),
             TaxInvoiceNo = MAX(t.TaxInvoiceNo), TaxInvoiceDate = MAX(t.TaxInvoiceDate),
             Days = DATEDIFF(DAY, MIN(t.InvoiceDate), CAST(GETDATE() AS DATE)),
             PaidItems = SUM(CASE WHEN t.TaxInvoiceNo IS NOT NULL THEN 1 ELSE 0 END)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
      UNION ALL
      SELECT s.InvoiceNo, MIN(s.InvoiceDate), MIN(s.CustomerId),
             MIN(COALESCE(n.CustomerName, s.CustomerId)), MIN(s.SaleName), 'PRD',
             COUNT(*), SUM(s.Qty * s.UnitPrice), NULL, NULL,
             DATEDIFF(DAY, MIN(s.InvoiceDate), CAST(GETDATE() AS DATE)), 0
      FROM dbo.Pd_SaleLine s
      LEFT JOIN (
        SELECT CustomerID, CustomerName = MAX(CustomerName)
        FROM dbo.St_ItemTrack
        WHERE NULLIF(LTRIM(RTRIM(CustomerName)), N'') IS NOT NULL
        GROUP BY CustomerID
      ) n ON n.CustomerID = s.CustomerId
      GROUP BY s.InvoiceNo
    ) x
    ORDER BY InvoiceDate DESC, InvoiceNo;

    SELECT InvoiceNo, Ref = CalID, Description, Amount = ISNULL(UnitPrice, 0), Biz = 'CAL'
    FROM dbo.St_ItemTrack
    WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT s.InvoiceNo, p.Sku, p.ProductName, s.Qty * s.UnitPrice, 'PRD'
    FROM dbo.Pd_SaleLine s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId;
  `);
  const meta = q.recordsets[0][0] || { AsOf: null, PayFollowDays: 30 };
  res.json({
    asof: text(meta.AsOf),
    payDays: num(meta.PayFollowDays) || 30,
    fields: INV_FIELDS,
    rows: q.recordsets[1].map(r => INV_FIELDS.map(f => {
      const v = r[f];
      if (f === 'Items' || f === 'Days') return num(v);
      if (f === 'Amount') return Math.round(num(v) * 100) / 100;
      return text(v);
    })),
    lineFields: LINE_FIELDS,
    lines: q.recordsets[2].map(r => LINE_FIELDS.map(f => f === 'Amount' ? Math.round(num(r[f]) * 100) / 100 : text(r[f]))),
  });
}));

router.get('/board', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Type = QuotationType,
           WonAmt = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN ISNULL(OrderReceived, QuoPrice) ELSE 0 END),
           WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END)
    FROM dbo.Qt_Quotation GROUP BY QuotationType;
    SELECT TOP (80) q.QNNo, q.QuotationType, q.CustomerName, q.QuoPrice, m.TotalCost, m.GP, m.GPPct
    FROM dbo.v_Qt_MarginPct m
    JOIN dbo.Qt_Quotation q ON q.QNNo = m.QNNo
    WHERE q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
    ORDER BY q.PODate DESC, q.QNNo DESC;
    SELECT Sales = ISNULL(SUM(Qty * UnitPrice), 0), Cost = ISNULL(SUM(Qty * UnitCostAtSale), 0)
    FROM dbo.Pd_SaleLine;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const prod = q.recordsets[2][0] || { Sales: 0, Cost: 0 };
  res.json({
    won: q.recordsets[0].map(r => ({ type: text(r.Type), n: num(r.WonN), amount: round(r.WonAmt) })),
    jobs: q.recordsets[1].map(r => ({
      no: text(r.QNNo), type: text(r.QuotationType), cust: text(r.CustomerName),
      sales: round(r.QuoPrice), cost: round(r.TotalCost), gp: round(r.GP), gpPct: r.GPPct == null ? null : Number(r.GPPct),
    })),
    product: { sales: round(prod.Sales), cost: round(prod.Cost), gp: round(num(prod.Sales) - num(prod.Cost)) },
  });
}));

/* รับชำระและใบกำกับจากเลข RV ที่ซิงก์แล้ว, เครดิตจากเทอมในทะเบียน, พยากรณ์จากใบที่ยังไม่รับเงิน */
router.get('/collect', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @pay INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @open TABLE (
      CustomerID NVARCHAR(20), CustomerName NVARCHAR(255), Amount DECIMAL(18,2), Due DATE
    );
    INSERT @open
    SELECT MIN(t.CustomerID), MIN(t.CustomerName), SUM(ISNULL(t.UnitPrice, 0)),
           DATEADD(DAY, ISNULL(MAX(p.CreditDays), @pay), MIN(t.InvoiceDate))
    FROM dbo.St_ItemTrack t
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = t.CustomerID
    WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL AND t.TaxInvoiceNo IS NULL
    GROUP BY t.InvoiceNo;
    INSERT @open
    SELECT MIN(s.CustomerId), MIN(COALESCE(p.AccountName, s.CustomerId)), SUM(s.Qty * s.UnitPrice),
           DATEADD(DAY, ISNULL(MAX(p.CreditDays), @pay), MIN(s.InvoiceDate))
    FROM dbo.Pd_SaleLine s
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    GROUP BY s.InvoiceNo;

    SELECT AsOf = CONVERT(CHAR(10), @today, 23), PayDays = @pay;

    SELECT TaxInvoiceNo, TaxDate = CONVERT(CHAR(10), MIN(TaxInvoiceDate), 23),
           CustomerID = MIN(CustomerID), CustomerName = MIN(CustomerName),
           Invoices = COUNT(DISTINCT InvoiceNo), Amount = SUM(ISNULL(UnitPrice, 0))
    FROM dbo.St_ItemTrack
    WHERE NULLIF(LTRIM(RTRIM(TaxInvoiceNo)), N'') IS NOT NULL
    GROUP BY TaxInvoiceNo
    ORDER BY MIN(TaxInvoiceDate) DESC, TaxInvoiceNo;

    SELECT o.CustomerID, CustomerName = MIN(o.CustomerName), Term = MAX(p.CreditTerm), Days = MAX(p.CreditDays),
           LimitAmt = MAX(p.CreditLimit),
           OpenAmt = SUM(o.Amount),
           OverAmt = SUM(CASE WHEN o.Due < @today THEN o.Amount ELSE 0 END),
           NextDue = CONVERT(CHAR(10), MIN(o.Due), 23)
    FROM @open o
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = o.CustomerID
    GROUP BY o.CustomerID
    ORDER BY SUM(o.Amount) DESC;

    SELECT Bucket, n = COUNT(*), amt = SUM(Amount)
    FROM (
      SELECT Amount, Bucket = CASE WHEN Due < @today THEN 'OVER'
                                    WHEN Due <= DATEADD(DAY, 30, @today) THEN 'D30'
                                    WHEN Due <= DATEADD(DAY, 60, @today) THEN 'D60'
                                    ELSE 'LATER' END
      FROM @open
    ) b
    GROUP BY Bucket;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const meta = q.recordsets[0][0] || {};
  res.json({
    asof: text(meta.AsOf),
    payDays: num(meta.PayDays) || 30,
    receipts: q.recordsets[1].map(r => ({
      rv: text(r.TaxInvoiceNo), date: text(r.TaxDate), cid: text(r.CustomerID), cust: text(r.CustomerName),
      invoices: num(r.Invoices), amount: round(r.Amount),
    })),
    credit: q.recordsets[2].map(r => ({
      cid: text(r.CustomerID), name: text(r.CustomerName), term: text(r.Term),
      days: r.Days == null ? null : num(r.Days), limit: r.LimitAmt == null ? null : round(r.LimitAmt),
      open: round(r.OpenAmt), over: round(r.OverAmt), due: text(r.NextDue),
    })),
    forecast: q.recordsets[3].map(r => ({ bucket: text(r.Bucket), n: num(r.n), amount: round(r.amt) })),
  });
}));

/* วงเงินในทะเบียนลูกค้า ว่างคือยังไม่กำหนด */
router.post('/credit', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const limit = reqNum(req.body.limit, 'วงเงิน', 0);
  await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cid)
    .input('CreditLimit', sql.Decimal(18, 2), limit)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SetCreditLimit');
  res.json({ ok: true, cid, limit });
}));

router.get('/writeoff', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT WriteOffId, InvoiceNo, CustomerID, CustomerName, Amount, Reason, Status,
           RequestedAt = CONVERT(CHAR(10), RequestedAt, 23), RequestedBy
    FROM dbo.St_WriteOff
    ORDER BY CASE WHEN Status = 'P' THEN 0 ELSE 1 END, WriteOffId DESC;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      id: num(r.WriteOffId), invoice: text(r.InvoiceNo), cid: text(r.CustomerID), name: text(r.CustomerName),
      amount: Math.round(num(r.Amount) * 100) / 100, reason: text(r.Reason), status: text(r.Status),
      date: text(r.RequestedAt), by: text(r.RequestedBy),
    })),
  });
}));

router.post('/writeoff', wrap(async (req, res) => {
  const invoice = str(req.body && req.body.invoice, 30) || bad('กรุณาระบุใบแจ้งหนี้');
  const reason = str(req.body.reason, 400) || bad('กรุณาใส่เหตุผล');
  await (await pool()).request()
    .input('InvoiceNo', sql.NVarChar(30), invoice)
    .input('Reason', sql.NVarChar(400), reason)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_ProposeWriteOff');
  res.json({ ok: true });
}));

router.post('/writeoff-cancel', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'คำขอ', 1);
  if (id == null) bad('กรุณาระบุคำขอ');
  await (await pool()).request().input('WriteOffId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_CancelWriteOff');
  res.json({ ok: true });
}));

module.exports = router;
