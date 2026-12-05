/* CRM ขาย : ภาพรวม, งานของฉัน, ลูกค้า, งานซ่อม, ไปป์ไลน์ KPI
   อ่านจากใบเสนอราคา ทะเบียนลูกค้า และวิว KPI  ใบซ่อมสร้างผ่าน sp_Qt_Save (ชนิด Repair) */
const express = require('express');
const { sql, pool } = require('../db');
const { userOf, str, num, date, bad, wrap } = require('./util');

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
    SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
    FROM dbo.v_Qt_Forecast
    GROUP BY ForecastMonth
    ORDER BY ForecastMonth;
  `);
  res.json({
    asof: t(q.recordsets[0][0].AsOf),
    types: q.recordsets[1].map(r => ({
      type: t(r.Type), openN: n(r.OpenN), openAmt: Math.round(n(r.OpenAmt) * 100) / 100,
      wonN: n(r.WonN), wonAmt: Math.round(n(r.WonAmt) * 100) / 100,
    })),
    dueRecall: n(q.recordsets[2][0].DueRecall),
    openQuote: n(q.recordsets[2][0].OpenQuote),
    forecast: q.recordsets[3].map(r => ({ month: t(r.ForecastMonth), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })),
  });
}));

router.get('/my-work', wrap(async (req, res) => {
  const user = str(req.query.user, 100) || userOf(req);
  const q = await (await pool()).request().input('User', sql.NVarChar(100), user).query(`
    SET NOCOUNT ON;
    SELECT TOP (200) q.QNNo, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
           q.ControlBy, q.ReferSaleName, Due = CONVERT(CHAR(10), q.DueDate, 23), q.QuoPrice,
           NextFollow = CONVERT(CHAR(10), f.NextFollowDate, 23),
           Mine = CASE WHEN @User IS NOT NULL AND q.ReferSaleName = @User AND ISNULL(q.ControlBy, N'') <> @User THEN 'REFER' ELSE 'OWN' END
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    OUTER APPLY (SELECT MIN(NextFollowDate) NextFollowDate FROM dbo.Qt_FollowUpLog
                 WHERE QNNo = q.QNNo AND NextFollowDate >= CAST(GETDATE() AS DATE)) f
    WHERE q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')
      AND (@User IS NULL OR q.ControlBy = @User OR q.ReferSaleName = @User)
    ORDER BY ISNULL(f.NextFollowDate, q.DueDate), q.QNNo;
    SELECT TOP (50) g.ClassNo, co.CourseName, g.CustomerId, g.Amount,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23)
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE @User IS NOT NULL AND g.ReferSaleName = @User AND c.Status <> 'CANCEL'
    ORDER BY c.StartDate DESC;
  `);
  res.json({
    user,
    rows: q.recordsets[0].map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), type: t(r.QuotationType),
      st: t(r.QStatus), stText: t(r.StatusText), sale: t(r.ControlBy), refer: t(r.ReferSaleName),
      mine: t(r.Mine), due: d(r.Due), amount: n(r.QuoPrice), next: d(r.NextFollow),
    })),
    training: q.recordsets[1].map(r => ({
      classNo: t(r.ClassNo), course: t(r.CourseName), cid: t(r.CustomerId),
      amount: Math.round(n(r.Amount) * 100) / 100, start: d(r.StartDate),
    })),
  });
}));

router.get('/customers', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT p.CustomerNo, p.AccountName, p.Phone, p.PartyType, p.CreditDays,
           Quotes = ISNULL(g.n, 0), OpenAmt = ISNULL(g.amt, 0), SaleG2 = g2.SaleName
    FROM dbo.Cus_Party p
    LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
    LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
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
      saleG2: t(r.SaleG2),
    })),
  });
}));

router.get('/sales', wrap(async (req, res) => {
  const group = str(req.query.group, 2) || 'G2';
  if (group !== 'G1' && group !== 'G2') bad('กลุ่มไม่ถูกต้อง');
  const q = await (await pool()).request().input('G', sql.Char(2), group).query(`
    SET NOCOUNT ON;
    SELECT p.SaleID, p.SaleName
    FROM dbo.Kpi_SalesPerson p
    JOIN dbo.Kpi_SalesPersonGroup g ON g.SaleName = p.SaleName AND g.GroupCode = @G AND g.ValidTo IS NULL
    WHERE p.IsActive = 1 AND p.SaleID IS NOT NULL
    ORDER BY p.SaleName;
  `);
  res.json({ rows: q.recordset.map(r => ({ id: n(r.SaleID), name: t(r.SaleName) })) });
}));

/* กำหนดผู้ดูแลกลุ่ม 2 ครั้งแรก ลูกค้าที่มีผู้ดูแลแล้วต้องโอนผ่าน sp_Cus_TransferSaleGroup */
router.post('/group-sale', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const saleId = num(req.body.saleId, 'ผู้ดูแล', 1);
  if (saleId == null) bad('กรุณาเลือกผู้ดูแล');
  const party = (await (await pool()).request().input('C', sql.VarChar(20), cid)
    .query('SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
  if (!party) bad('ไม่พบลูกค้า');
  await (await pool()).request()
    .input('PartyID', sql.Int, party.PartyID)
    .input('SaleID', sql.Int, saleId)
    .input('GroupCode', sql.Char(2), 'G2')
    .execute('dbo.sp_Cus_SetGroupSale');
  res.json({ ok: true });
}));

router.get('/customer', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20);
  if (!cid) { res.status(400).json({ ok: false, error: 'ไม่ระบุลูกค้า' }); return; }
  const q = await (await pool()).request().input('Cid', sql.VarChar(20), cid).query(`
    SET NOCOUNT ON;
    SELECT p.CustomerNo, p.AccountName, p.Phone, p.Email, p.PartyType, p.CreditTerm, p.CreditDays, p.CreditLimit,
           SaleG1 = g1.SaleName, SaleG2 = g2.SaleName
    FROM dbo.Cus_Party p
    LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
    LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
    LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
    WHERE p.CustomerNo = @Cid;
    SELECT TOP (30) QNNo, QuotationType, QStatus, QuoPrice, Due = CONVERT(CHAR(10), DueDate, 23), ControlBy, ReferSaleName
    FROM dbo.Qt_Quotation WHERE CustomerID = @Cid ORDER BY InquiryDate DESC;
    SELECT TOP (20) InvoiceNo, InvoiceDate = CONVERT(CHAR(10), MIN(InvoiceDate), 23),
           Amount = SUM(ISNULL(UnitPrice,0)),
           Paid = SUM(CASE WHEN TaxInvoiceNo IS NOT NULL THEN 1 ELSE 0 END), Items = COUNT(*)
    FROM dbo.St_ItemTrack WHERE CustomerID = @Cid AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    GROUP BY InvoiceNo ORDER BY MIN(InvoiceDate) DESC;
    SELECT TOP (20) c.ContactName, c.Position, c.Phone, c.Email FROM dbo.Cus_Contact c
    JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
    WHERE p.CustomerNo = @Cid AND c.IsActive = 1;
    SELECT TOP (20) s.InvoiceNo, InvoiceDate = CONVERT(CHAR(10), s.InvoiceDate, 23), pr.Sku, pr.ProductName,
           s.Qty, Amount = s.Qty * s.UnitPrice
    FROM dbo.Pd_SaleLine s
    JOIN dbo.Pd_Product pr ON pr.ProductId = s.ProductId
    WHERE s.CustomerId = @Cid
    ORDER BY s.InvoiceDate DESC;
    SELECT TOP (20) g.ClassNo, co.CourseName, StartDate = CONVERT(CHAR(10), c.StartDate, 23), g.Amount, g.ReferSaleName
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE g.CustomerId = @Cid
    ORDER BY c.StartDate DESC;
  `);
  const p = q.recordsets[0][0];
  res.json({
    customer: p ? {
      cid: t(p.CustomerNo), name: t(p.AccountName), phone: t(p.Phone), email: t(p.Email), type: t(p.PartyType),
      term: t(p.CreditTerm), days: p.CreditDays == null ? null : n(p.CreditDays), limit: p.CreditLimit == null ? null : n(p.CreditLimit),
      saleG1: t(p.SaleG1), saleG2: t(p.SaleG2),
    } : { cid, name: cid },
    quotes: q.recordsets[1].map(r => ({ no: t(r.QNNo), type: t(r.QuotationType), st: t(r.QStatus), amount: n(r.QuoPrice), due: d(r.Due), sale: t(r.ControlBy), refer: t(r.ReferSaleName) })),
    invoices: q.recordsets[2].map(r => ({ no: t(r.InvoiceNo), date: d(r.InvoiceDate), amount: Math.round(n(r.Amount) * 100) / 100, paid: n(r.Paid), items: n(r.Items) })),
    contacts: q.recordsets[3].map(r => ({ name: t(r.ContactName), position: t(r.Position), phone: t(r.Phone), email: t(r.Email) })),
    products: q.recordsets[4].map(r => ({ no: t(r.InvoiceNo), date: d(r.InvoiceDate), sku: t(r.Sku), name: t(r.ProductName), qty: n(r.Qty), amount: Math.round(n(r.Amount) * 100) / 100 })),
    training: q.recordsets[5].map(r => ({ classNo: t(r.ClassNo), course: t(r.CourseName), start: d(r.StartDate), amount: Math.round(n(r.Amount) * 100) / 100, refer: t(r.ReferSaleName) })),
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

router.get('/contracts', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT c.ContractId, c.CustomerNo, p.AccountName, c.Title,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23), EndDate = CONVERT(CHAR(10), c.EndDate, 23),
           c.Amount, NextQuote = CONVERT(CHAR(10), c.NextQuote, 23), c.Note, c.IsActive
    FROM dbo.Cus_ServiceContract c
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo
    ORDER BY c.IsActive DESC, c.EndDate, c.ContractId DESC;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      id: n(r.ContractId), cid: t(r.CustomerNo), name: t(r.AccountName), title: t(r.Title),
      start: d(r.StartDate), end: d(r.EndDate), amount: Math.round(n(r.Amount) * 100) / 100,
      next: d(r.NextQuote), note: t(r.Note), active: !!r.IsActive,
    })),
  });
}));

router.post('/contract', wrap(async (req, res) => {
  const b = req.body || {};
  const cid = str(b.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const title = str(b.title, 200) || bad('กรุณาใส่ชื่อสัญญา');
  const r = await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cid)
    .input('Title', sql.NVarChar(200), title)
    .input('StartDate', sql.Date, date(b.start, 'วันเริ่ม'))
    .input('EndDate', sql.Date, date(b.end, 'วันสิ้นสุด'))
    .input('Amount', sql.Decimal(18, 2), num(b.amount, 'มูลค่า', 0))
    .input('NextQuote', sql.Date, date(b.next, 'รอบใบเสนอราคา'))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('ContractId', sql.Int)
    .execute('dbo.sp_Cus_SaveContract');
  res.json({ ok: true, id: r.output.ContractId });
}));

router.post('/contract-end', wrap(async (req, res) => {
  const id = num(req.body && req.body.id, 'สัญญา', 1);
  if (id == null) bad('กรุณาระบุสัญญา');
  await (await pool()).request()
    .input('ContractId', sql.Int, id)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_EndContract');
  res.json({ ok: true });
}));

module.exports = router;
