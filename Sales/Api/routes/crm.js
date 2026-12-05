/* CRM ขาย : ภาพรวม, งานของฉัน, ลูกค้า, งานซ่อม, ไปป์ไลน์ KPI
   อ่านจากใบเสนอราคา ทะเบียนลูกค้า และวิว KPI  ใบซ่อมสร้างผ่าน sp_Qt_Save (ชนิด Repair) */
const express = require('express');
const { sql, pool } = require('../db');
const { userOf, str, bad, wrap } = require('./util');

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);

router.get('/overview', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT Type = QuotationType,
           OpenN = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN 1 ELSE 0 END),
           OpenAmt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END),
           WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
           WonAmt = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN ISNULL(OrderReceived, QuoPrice) ELSE 0 END)
    FROM dbo.Qt_Quotation
    GROUP BY QuotationType
    ORDER BY QuotationType;
    SELECT DueRecall = (SELECT COUNT(*) FROM dbo.Rc_RecallTask WHERE RecallStatus IN ('OPEN','OVERDUE')),
           OpenQuote = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO'));
  `);
  res.json({
    asof: t(q.recordsets[0][0].AsOf),
    types: q.recordsets[1].map(r => ({
      type: t(r.Type), openN: n(r.OpenN), openAmt: Math.round(n(r.OpenAmt) * 100) / 100,
      wonN: n(r.WonN), wonAmt: Math.round(n(r.WonAmt) * 100) / 100,
    })),
    dueRecall: n(q.recordsets[2][0].DueRecall),
    openQuote: n(q.recordsets[2][0].OpenQuote),
  });
}));

router.get('/my-work', wrap(async (req, res) => {
  const user = str(req.query.user, 100) || userOf(req);
  const q = await (await pool()).request().input('User', sql.NVarChar(100), user).query(`
    SET NOCOUNT ON;
    SELECT TOP (200) q.QNNo, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
           q.ControlBy, Due = CONVERT(CHAR(10), q.DueDate, 23), q.QuoPrice,
           NextFollow = CONVERT(CHAR(10), f.NextFollowDate, 23)
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    OUTER APPLY (SELECT MIN(NextFollowDate) NextFollowDate FROM dbo.Qt_FollowUpLog
                 WHERE QNNo = q.QNNo AND NextFollowDate >= CAST(GETDATE() AS DATE)) f
    WHERE q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')
      AND (@User IS NULL OR q.ControlBy = @User)
    ORDER BY ISNULL(f.NextFollowDate, q.DueDate), q.QNNo;
  `);
  res.json({
    user,
    rows: q.recordset.map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), type: t(r.QuotationType),
      st: t(r.QStatus), stText: t(r.StatusText), sale: t(r.ControlBy), due: d(r.Due),
      amount: n(r.QuoPrice), next: d(r.NextFollow),
    })),
  });
}));

router.get('/customers', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT p.CustomerNo, p.AccountName, p.Phone, p.PartyType, p.CreditDays,
           Quotes = ISNULL(g.n, 0), OpenAmt = ISNULL(g.amt, 0)
    FROM dbo.Cus_Party p
    LEFT JOIN (
      SELECT CustomerID, n = COUNT(*), amt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END)
      FROM dbo.Qt_Quotation GROUP BY CustomerID
    ) g ON g.CustomerID = p.CustomerNo
    WHERE p.IsActive = 1
    ORDER BY p.AccountName;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      cid: t(r.CustomerNo), name: t(r.AccountName), phone: t(r.Phone), type: t(r.PartyType),
      term: r.CreditDays == null ? null : n(r.CreditDays), quotes: n(r.Quotes), openAmt: Math.round(n(r.OpenAmt) * 100) / 100,
    })),
  });
}));

router.get('/customer', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20);
  if (!cid) { res.status(400).json({ ok: false, error: 'ไม่ระบุลูกค้า' }); return; }
  const q = await (await pool()).request().input('Cid', sql.VarChar(20), cid).query(`
    SET NOCOUNT ON;
    SELECT CustomerNo, AccountName, Phone, Email, PartyType, CreditTerm, CreditDays, CreditLimit
    FROM dbo.Cus_Party WHERE CustomerNo = @Cid;
    SELECT TOP (30) QNNo, QuotationType, QStatus, QuoPrice, Due = CONVERT(CHAR(10), DueDate, 23), ControlBy
    FROM dbo.Qt_Quotation WHERE CustomerID = @Cid ORDER BY InquiryDate DESC;
    SELECT TOP (20) InvoiceNo, InvoiceDate = CONVERT(CHAR(10), MIN(InvoiceDate), 23),
           Amount = SUM(ISNULL(UnitPrice,0)),
           Paid = SUM(CASE WHEN TaxInvoiceNo IS NOT NULL THEN 1 ELSE 0 END), Items = COUNT(*)
    FROM dbo.St_ItemTrack WHERE CustomerID = @Cid AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    GROUP BY InvoiceNo ORDER BY MIN(InvoiceDate) DESC;
    SELECT TOP (20) c.ContactName, c.Position, c.Phone, c.Email FROM dbo.Cus_Contact c
    JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
    WHERE p.CustomerNo = @Cid AND c.IsActive = 1;
  `);
  const p = q.recordsets[0][0];
  res.json({
    customer: p ? { cid: t(p.CustomerNo), name: t(p.AccountName), phone: t(p.Phone), email: t(p.Email), type: t(p.PartyType), term: t(p.CreditTerm), days: p.CreditDays == null ? null : n(p.CreditDays), limit: p.CreditLimit == null ? null : n(p.CreditLimit) } : { cid, name: cid },
    quotes: q.recordsets[1].map(r => ({ no: t(r.QNNo), type: t(r.QuotationType), st: t(r.QStatus), amount: n(r.QuoPrice), due: d(r.Due), sale: t(r.ControlBy) })),
    invoices: q.recordsets[2].map(r => ({ no: t(r.InvoiceNo), date: d(r.InvoiceDate), amount: Math.round(n(r.Amount) * 100) / 100, paid: n(r.Paid), items: n(r.Items) })),
    contacts: q.recordsets[3].map(r => ({ name: t(r.ContactName), position: t(r.Position), phone: t(r.Phone), email: t(r.Email) })),
  });
}));

router.get('/repair', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (400) q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, s.StatusText, q.Subject, q.QuoPrice, q.ControlBy,
           Due = CONVERT(CHAR(10), q.DueDate, 23), q.PONo, Inq = CONVERT(CHAR(10), q.InquiryDate, 23),
           Shop = g.Stage, ShopNote = g.Note
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    LEFT JOIN dbo.Qt_RepairStage g ON g.QNNo = q.QNNo
    WHERE q.QuotationType = N'Repair'
    ORDER BY q.InquiryDate DESC, q.QNNo DESC;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), st: t(r.QStatus), stText: t(r.StatusText),
      subject: t(r.Subject), amount: n(r.QuoPrice), sale: t(r.ControlBy), due: d(r.Due), po: t(r.PONo), inq: d(r.Inq),
      shop: t(r.Shop), shopNote: t(r.ShopNote),
    })),
  });
}));

const SHOP = ['RECV', 'PART', 'DONE', 'BACK', 'BILL'];
router.post('/repair-stage', wrap(async (req, res) => {
  const no = str(req.body && req.body.no, 30) || bad('กรุณาระบุเลข QN');
  const stage = str(req.body.stage, 10);
  if (!SHOP.includes(stage)) bad('สถานะงานซ่อมไม่ถูกต้อง');
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Stage', sql.VarChar(10), stage)
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SetRepairStage');
  res.json({ ok: true });
}));

router.get('/kpi', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT BizGroup, n = COUNT(*), amt = SUM(OpenValue), currentN = SUM(CASE WHEN IsCurrent = 1 THEN 1 ELSE 0 END)
    FROM dbo.v_Kpi_Pipeline
    GROUP BY BizGroup;
    SELECT TOP (80) QNNo, SaleName, BizGroup, CustomerID, SubmitDate = CONVERT(CHAR(10), SubmitDate, 23), OpenValue, AgeDays, IsCurrent
    FROM dbo.v_Kpi_Pipeline
    ORDER BY AgeDays DESC;
  `);
  res.json({
    groups: q.recordsets[0].map(r => ({ group: t(r.BizGroup), n: n(r.n), amt: Math.round(n(r.amt) * 100) / 100, currentN: n(r.currentN) })),
    rows: q.recordsets[1].map(r => ({
      no: t(r.QNNo), sale: t(r.SaleName), group: t(r.BizGroup), cid: t(r.CustomerID),
      submit: d(r.SubmitDate), amount: n(r.OpenValue), age: n(r.AgeDays), current: !!r.IsCurrent,
    })),
  });
}));

router.get('/scorecard', wrap(async (req, res) => {
  const year = new Date().getFullYear();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${year}-01-01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : new Date().toISOString().slice(0, 10);
  try {
    const r = await (await pool()).request()
      .input('From', sql.Date, from)
      .input('To', sql.Date, to)
      .execute('dbo.sp_Kpi_Scorecard');
    res.json({
      allowed: true, from, to,
      lines: (r.recordsets[0] || []).map(x => ({
        sale: t(x.SaleName), group: t(x.GroupCode), code: t(x.KpiCode), name: t(x.KpiName),
        target: x.TargetValue == null ? null : n(x.TargetValue), weight: x.Weight == null ? null : n(x.Weight),
        actual: x.ActualValue == null ? null : n(x.ActualValue), score: x.Score == null ? null : n(x.Score),
      })),
      people: (r.recordsets[1] || []).map(x => ({
        sale: t(x.SaleName), group: t(x.GroupCode), score: x.TotalScore == null ? null : n(x.TotalScore),
        weight: x.WeightUsed == null ? null : n(x.WeightUsed), grade: t(x.Grade),
      })),
    });
  } catch (e) {
    if (e.number >= 50000 && e.number < 60000) {
      res.json({ allowed: false, error: e.message, from, to });
      return;
    }
    throw e;
  }
}));

module.exports = router;
