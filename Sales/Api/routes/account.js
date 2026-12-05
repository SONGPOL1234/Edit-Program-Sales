/* API ส่วนบัญชี : ลูกหนี้จากใบแจ้งหนี้ที่ซิงก์แล้ว
   สอบเทียบอ่านจาก St_ItemTrack (IV / RV)  สินค้าอ่านจาก Pd_SaleLine เมื่อมีการขาย
   อ่านอย่างเดียว การรับชำระมาจากโปรแกรมเดิมตอนซิงก์                                      */
const express = require('express');
const { pool } = require('../db');
const { wrap } = require('./util');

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

module.exports = router;
