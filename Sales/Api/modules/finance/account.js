/* API ส่วนบัญชี : ลูกหนี้จากใบแจ้งหนี้ที่ซิงก์แล้ว
   สอบเทียบอ่านจาก St_ItemTrack (IV / RV)  สินค้าอ่านจาก Pd_SaleLine เมื่อมีการขาย
   อบรมอ่านจาก Tr_Registration ที่วางบิลแล้ว (รับเงินก่อนมีระบบวางบิลและไม่มีวันที่ใบ ไม่นับเป็นใบแจ้งหนี้) (เลขใบ วันที่ใบ วันรับเงิน เลขใบเสร็จ บันทึกที่หน้าอบรม sp_Tr_SetBilling)
   การรับชำระมาจากโปรแกรมเดิมตอนซิงก์  วงเงินเครดิตบันทึกผ่าน sp_Cus_SetCreditLimit     */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, num: reqNum, bad, wrap } = require('../../routes/util');

const router = express.Router();

const INV_FIELDS = ['InvoiceNo', 'InvoiceDate', 'CustomerID', 'CustomerName', 'SaleName', 'Biz', 'Items', 'Amount',
  'TaxInvoiceNo', 'TaxInvoiceDate', 'Days', 'Status', 'Over', 'Due'];
const LINE_FIELDS = ['InvoiceNo', 'Ref', 'Description', 'Amount', 'Biz'];

const num = v => v == null ? 0 : Number(v);
const text = v => v == null ? null : String(v).trim() || null;

router.get('/data', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23),
           PayFollowDays = (SELECT PayFollowDays FROM dbo.St_Setting);

    /* ใบค้างที่โอนหนี้ไปรหัสใหม่ (เปลี่ยนนิติบุคคล) : ลูกหนี้ = รหัสใหม่ตาม v_Ac_OpenInvoice */
    SELECT x.InvoiceNo, InvoiceDate = CONVERT(CHAR(10), x.InvoiceDate, 23), CustomerID = COALESCE(o.CustomerID, x.CustomerID), x.CustomerName, x.SaleName,
           x.Biz, x.Items, x.Amount, x.TaxInvoiceNo, TaxInvoiceDate = CONVERT(CHAR(10), x.TaxInvoiceDate, 23), x.Days,
           Status = CASE WHEN x.PaidItems = 0 THEN 'OPEN' WHEN x.PaidItems < x.Items THEN 'PARTIAL' ELSE 'PAID' END,
           /* เกินกำหนดตามเครดิตเทอมของลูกค้า : นิยามเดียวกับหน้าทวงหนี้ (v_Ac_OpenInvoice) */
           [Over] = CASE WHEN o.IsOver = 1 THEN '1' ELSE '0' END, Due = CONVERT(CHAR(10), o.Due, 23)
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
      WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t2 WHERE t2.InvoiceNo = s.InvoiceNo)   /* ขายผ่านรับเข้า CalLAB นับที่ CAL แล้ว */
      GROUP BY s.InvoiceNo
      UNION ALL
      SELECT k.InvoiceNo, MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)), CONVERT(NVARCHAR(20), MIN(g.CustomerId)),
             MIN(COALESCE(p.AccountName, g.CustomerId)), MIN(g.ReferSaleName), 'TRN',
             COUNT(*), SUM(ISNULL(g.Amount, 0)), MAX(g.ReceiptNo), MAX(g.PaidDate),
             DATEDIFF(DAY, MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)), CAST(GETDATE() AS DATE)),
             SUM(CASE WHEN g.PayStatus = 'PAID' THEN 1 ELSE 0 END)
      FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
      CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
      WHERE (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL'
      GROUP BY k.InvoiceNo
    ) x
    LEFT JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = x.InvoiceNo AND o.Biz = x.Biz
    ORDER BY x.InvoiceDate DESC, x.InvoiceNo;

    SELECT InvoiceNo, Ref = CalID, Description, Amount = ISNULL(UnitPrice, 0), Biz = 'CAL'
    FROM dbo.St_ItemTrack
    WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT s.InvoiceNo, p.Sku, p.ProductName, s.Qty * s.UnitPrice, 'PRD'
    FROM dbo.Pd_SaleLine s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t2 WHERE t2.InvoiceNo = s.InvoiceNo)
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId))), g.ClassNo,
           ISNULL(co.CourseCode + N' ', N'') + ISNULL(co.CourseName, N'อบรม') + N' · ' + CONVERT(NVARCHAR(10), c.StartDate, 23), ISNULL(g.Amount, 0), 'TRN'
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL';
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
    /* อบรม : รายได้และต้นทุนรุ่นจริง (v_Tr_ClassFinance ชุดเดียวกับหน้าอบรม) ไม่นับรุ่นที่ยกเลิก */
    SELECT Revenue = ISNULL(SUM(s.Revenue), 0),
           Delivered = ISNULL(SUM(CASE WHEN c.StartDate <= CAST(GETDATE() AS DATE) THEN s.Revenue ELSE 0 END), 0),
           n = ISNULL(SUM(s.Pax), 0), Cost = ISNULL(SUM(f.TotalCost), 0), Classes = COUNT(*)
    FROM dbo.Tr_Class c
    JOIN dbo.v_Tr_ClassSummary s ON s.ClassNo = c.ClassNo
    JOIN dbo.v_Tr_ClassFinance f ON f.ClassNo = c.ClassNo
    WHERE c.Status <> 'CANCEL';
    SELECT n = COUNT(*), Sales = ISNULL(SUM(QuoPrice), 0), Cost = ISNULL(SUM(ActualCost), 0),
           Missing = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE Approved = 1 AND HasActual = 0)
    FROM dbo.v_Qt_RepairJob WHERE Approved = 1 AND HasActual = 1;
    IF OBJECT_ID('dbo.v_Pd_Payable') IS NOT NULL
      EXEC (N'SELECT n = COUNT(*), OpenAmt = ISNULL(SUM(Amount), 0), OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
                     OverN = ISNULL(SUM(IsOver), 0),
                     Due7 = ISNULL(SUM(CASE WHEN IsOver = 0 AND DueDate <= DATEADD(DAY, 7, CAST(GETDATE() AS DATE)) THEN Amount ELSE 0 END), 0)
              FROM dbo.v_Pd_Payable WHERE IsPaid = 0');
    ELSE SELECT n = 0, OpenAmt = 0, OverAmt = 0, OverN = 0, Due7 = 0;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const prod = q.recordsets[2][0] || { Sales: 0, Cost: 0 };
  const tr = q.recordsets[3][0] || { Revenue: 0, Delivered: 0, n: 0 };
  const rp = q.recordsets[4][0] || { n: 0, Sales: 0, Cost: 0, Missing: 0 };
  res.json({
    won: q.recordsets[0].map(r => ({ type: text(r.Type), n: num(r.WonN), amount: round(r.WonAmt) })),
    jobs: q.recordsets[1].map(r => ({
      no: text(r.QNNo), type: text(r.QuotationType), cust: text(r.CustomerName),
      sales: round(r.QuoPrice), cost: round(r.TotalCost), gp: round(r.GP), gpPct: r.GPPct == null ? null : Number(r.GPPct),
    })),
    product: { sales: round(prod.Sales), cost: round(prod.Cost), gp: round(num(prod.Sales) - num(prod.Cost)) },
    training: { sales: round(tr.Revenue), delivered: round(tr.Delivered), n: num(tr.n), classes: num(tr.Classes), cost: round(tr.Cost), gp: round(num(tr.Revenue) - num(tr.Cost)) },
    /* งานซ่อมที่ได้งานแล้วและบันทึกต้นทุนจริง (ค่าผู้รับเหมา + อะไหล่ ที่หน้างานซ่อม)  missing = ได้งานแล้วแต่ยังไม่บันทึกต้นทุนจริง */
    repair: { n: num(rp.n), sales: round(rp.Sales), cost: round(rp.Cost), gp: round(num(rp.Sales) - num(rp.Cost)), missing: num(rp.Missing) },
    /* เจ้าหนี้ผู้ขายที่ยังไม่จ่าย (ใบรับของ) */
    payable: (r => ({ n: num(r.n), open: round(r.OpenAmt), over: round(r.OverAmt), overN: num(r.OverN), due7: round(r.Due7) }))(q.recordsets[5][0] || {}),
  });
}));

/* ภาษีขายอ่านอย่างเดียว : ยอดใบสอบเทียบที่ซิงก์คูณอัตรา VAT ในแบบฟอร์มใบเสนอราคา ราคายังไม่รวมภาษี */
router.get('/tax', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @vat DECIMAL(9,4) = ISNULL((SELECT TOP (1) VatRate FROM dbo.Qt_FormSetting), 7);
    SELECT VatRate = @vat;
    SELECT Month = CONVERT(CHAR(7), InvoiceDate, 23), n = COUNT(*), Amount = SUM(Amount)
    FROM (
      SELECT InvoiceNo, InvoiceDate = MIN(InvoiceDate), Amount = SUM(ISNULL(UnitPrice, 0))
      FROM dbo.St_ItemTrack
      WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
      GROUP BY InvoiceNo
    ) x
    GROUP BY CONVERT(CHAR(7), InvoiceDate, 23)
    ORDER BY CONVERT(CHAR(7), InvoiceDate, 23) DESC`);
  const rate = num(q.recordsets[0][0] && q.recordsets[0][0].VatRate) || 7;
  const round = v => Math.round(num(v) * 100) / 100;
  res.json({
    vatRate: rate,
    rows: q.recordsets[1].map(r => {
      const amount = round(r.Amount);
      return { month: text(r.Month), n: num(r.n), amount, vat: round(amount * rate / 100) };
    }),
  });
}));

/* รับชำระและใบกำกับจากเลข RV ที่ซิงก์แล้ว, เครดิตจากเทอมในทะเบียน, พยากรณ์จากใบที่ยังไม่รับเงิน */
router.get('/collect', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @pay INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    /* ใบค้างชำระจาก v_Ac_OpenInvoice (ครบกำหนดตามเครดิตเทอม) Expect = วันนัดจ่ายล่าสุด หรือวันครบกำหนด */
    IF OBJECT_ID('tempdb..#open') IS NOT NULL DROP TABLE #open;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    SELECT InvoiceNo, CustomerID, CustomerName, SaleName, Amount, Due, Expect = ExpectDate,
           Contacts, LastContact, LastChannel, LastResult, LastNote, LastBy, PromiseDate, PromiseAmt
    INTO #open FROM dbo.v_Ac_OpenInvoice;

    SELECT AsOf = CONVERT(CHAR(10), @today, 23), PayDays = @pay;

    SELECT TaxInvoiceNo, TaxDate, CustomerID, CustomerName, Invoices, Amount, Biz FROM (
      SELECT TaxInvoiceNo, TaxDate = CONVERT(CHAR(10), MIN(TaxInvoiceDate), 23),
             CustomerID = MIN(CustomerID), CustomerName = MIN(CustomerName),
             Invoices = COUNT(DISTINCT InvoiceNo), Amount = SUM(ISNULL(UnitPrice, 0)), Biz = 'CAL'
      FROM dbo.St_ItemTrack
      WHERE NULLIF(LTRIM(RTRIM(TaxInvoiceNo)), N'') IS NOT NULL
      GROUP BY TaxInvoiceNo
      UNION ALL
      /* รับเงินค่าอบรม : เลขใบเสร็จ (ไม่มีใช้ TRN-รหัสลงทะเบียน) ตามวันรับเงิน */
      SELECT CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.ReceiptNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), MIN(g.RegId)))),
             CONVERT(CHAR(10), MIN(g.PaidDate), 23), CONVERT(NVARCHAR(20), MIN(g.CustomerId)), MIN(COALESCE(p.AccountName, g.CustomerId)),
             COUNT(*), SUM(ISNULL(g.Amount, 0)), 'TRN'
      FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
      WHERE g.PayStatus = 'PAID' AND g.PaidDate IS NOT NULL AND c.Status <> 'CANCEL'
      GROUP BY NULLIF(LTRIM(RTRIM(g.ReceiptNo)), ''), CASE WHEN NULLIF(LTRIM(RTRIM(g.ReceiptNo)), '') IS NULL THEN g.RegId END
    ) r
    ORDER BY TaxDate DESC, TaxInvoiceNo;

    SELECT o.CustomerID, CustomerName = MIN(o.CustomerName), Term = MAX(p.CreditTerm), Days = MAX(p.CreditDays),
           LimitAmt = MAX(p.CreditLimit),
           OpenAmt = SUM(o.Amount),
           OverAmt = SUM(CASE WHEN o.Due < @today THEN o.Amount ELSE 0 END),
           NextDue = CONVERT(CHAR(10), MIN(o.Due), 23)
    FROM #open o
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = o.CustomerID
    GROUP BY o.CustomerID
    ORDER BY SUM(o.Amount) DESC;

    SELECT Bucket, n = COUNT(*), amt = SUM(Amount)
    FROM (
      SELECT Amount, Bucket = CASE WHEN Expect < @today THEN 'OVER'
                                    WHEN Expect <= DATEADD(DAY, 30, @today) THEN 'D30'
                                    WHEN Expect <= DATEADD(DAY, 60, @today) THEN 'D60'
                                    ELSE 'LATER' END
      FROM #open
    ) b
    GROUP BY Bucket;

    /* เงินออกรายเดือน = ค่าใช้จ่าย + จ่ายเจ้าหนี้ผู้ขาย (Procurement_Workflow.sql) */
    IF OBJECT_ID('tempdb..#out') IS NOT NULL DROP TABLE #out;
    CREATE TABLE #out (D DATE, Amt DECIMAL(18,2));
    INSERT #out SELECT ExpenseDate, Amount FROM dbo.Ac_Expense WHERE IsActive = 1;
    IF COL_LENGTH('dbo.Pd_PoReceipt', 'PaidDate') IS NOT NULL
      INSERT #out EXEC (N'SELECT PaidDate, GoodsThb FROM dbo.Pd_PoReceipt WHERE PaidDate IS NOT NULL');
    SELECT Month = CONVERT(CHAR(7), D, 23), n = COUNT(*), amt = SUM(Amt)
    FROM #out GROUP BY CONVERT(CHAR(7), D, 23);
    DROP TABLE #out;

    SELECT Bucket, n = COUNT(*), amt = SUM(Amount)
    FROM (
      SELECT Amount, Bucket = CASE WHEN Due >= @today THEN 'CURRENT'
                                    WHEN DATEDIFF(DAY, Due, @today) <= 30 THEN 'A30'
                                    WHEN DATEDIFF(DAY, Due, @today) <= 60 THEN 'A60'
                                    WHEN DATEDIFF(DAY, Due, @today) <= 90 THEN 'A90'
                                    ELSE 'A90P' END
      FROM #open
    ) a
    GROUP BY Bucket;

    SELECT TOP (300) o.InvoiceNo, o.CustomerID, o.CustomerName, o.SaleName, o.Amount,
           Due = CONVERT(CHAR(10), o.Due, 23), Days = DATEDIFF(DAY, o.Due, @today),
           o.Contacts, LastContact = CONVERT(CHAR(10), o.LastContact, 23), o.LastChannel, o.LastResult, o.LastNote, o.LastBy,
           PromiseDate = CONVERT(CHAR(10), o.PromiseDate, 23), o.PromiseAmt
    FROM #open o
    WHERE o.Due < @today
    ORDER BY o.Due, o.InvoiceNo;
    DROP TABLE #open;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const meta = q.recordsets[0][0] || {};
  res.json({
    asof: text(meta.AsOf),
    payDays: num(meta.PayDays) || 30,
    receipts: q.recordsets[1].map(r => ({
      rv: text(r.TaxInvoiceNo), date: text(r.TaxDate), cid: text(r.CustomerID), cust: text(r.CustomerName),
      invoices: num(r.Invoices), amount: round(r.Amount), biz: text(r.Biz),
    })),
    credit: q.recordsets[2].map(r => ({
      cid: text(r.CustomerID), name: text(r.CustomerName), term: text(r.Term),
      days: r.Days == null ? null : num(r.Days), limit: r.LimitAmt == null ? null : round(r.LimitAmt),
      open: round(r.OpenAmt), over: round(r.OverAmt), due: text(r.NextDue),
    })),
    forecast: q.recordsets[3].map(r => ({ bucket: text(r.Bucket), n: num(r.n), amount: round(r.amt) })),
    outflows: (q.recordsets[4] || []).map(r => ({ month: text(r.Month), n: num(r.n), amount: round(r.amt) })),
    aging: (q.recordsets[5] || []).map(r => ({ bucket: text(r.Bucket), n: num(r.n), amount: round(r.amt) })),
    chase: (q.recordsets[6] || []).map(r => ({
      invoice: text(r.InvoiceNo), cid: text(r.CustomerID), cust: text(r.CustomerName),
      amount: round(r.Amount), due: text(r.Due), days: num(r.Days), sale: text(r.SaleName),
      contacts: num(r.Contacts), last: text(r.LastContact), channel: text(r.LastChannel), result: text(r.LastResult),
      note: text(r.LastNote), by: text(r.LastBy), promise: text(r.PromiseDate), promiseAmt: r.PromiseAmt == null ? null : round(r.PromiseAmt),
    })),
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
           RequestedAt = CONVERT(CHAR(10), RequestedAt, 23), RequestedBy,
           ApprovedAt = CONVERT(CHAR(10), ApprovedAt, 23), ApprovedBy
    FROM dbo.St_WriteOff
    ORDER BY CASE Status WHEN 'P' THEN 0 WHEN 'A' THEN 1 ELSE 2 END, WriteOffId DESC;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      id: num(r.WriteOffId), invoice: text(r.InvoiceNo), cid: text(r.CustomerID), name: text(r.CustomerName),
      amount: Math.round(num(r.Amount) * 100) / 100, reason: text(r.Reason), status: text(r.Status),
      date: text(r.RequestedAt), by: text(r.RequestedBy),
      approved: text(r.ApprovedAt), approvedBy: text(r.ApprovedBy),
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

/* รายได้ที่รับแล้วจากเลข RV แยกในแล็บ นอกสถานที่ และงานซ่อม ไม่รวมสินค้ากับอบรมเพราะไม่มี RV */
router.get('/income', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT Month = CONVERT(CHAR(7), t.TaxInvoiceDate, 23),
           Kind = CASE WHEN qn.QuotationType = 'Repair' THEN 'repair'
                       WHEN c.OnSiteDate IS NOT NULL THEN 'onSite' ELSE 'inLab' END,
           n = COUNT(*), rv = COUNT(DISTINCT t.TaxInvoiceNo), amt = SUM(ISNULL(t.UnitPrice, 0))
    FROM dbo.St_ItemTrack t
    LEFT JOIN dbo.Qt_Quotation qn ON qn.QNNo = t.QNNo
    LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = t.QNNo
    WHERE t.TaxInvoiceNo IS NOT NULL AND t.TaxInvoiceDate IS NOT NULL
    GROUP BY CONVERT(CHAR(7), t.TaxInvoiceDate, 23),
             CASE WHEN qn.QuotationType = 'Repair' THEN 'repair'
                  WHEN c.OnSiteDate IS NOT NULL THEN 'onSite' ELSE 'inLab' END
    UNION ALL
    /* รับเงินค่าอบรม (บันทึกวันรับเงินที่หน้าอบรม) */
    SELECT CONVERT(CHAR(7), g.PaidDate, 23), 'training', COUNT(*), COUNT(DISTINCT g.ReceiptNo), SUM(ISNULL(g.Amount, 0))
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    WHERE g.PayStatus = 'PAID' AND g.PaidDate IS NOT NULL AND c.Status <> 'CANCEL'
    GROUP BY CONVERT(CHAR(7), g.PaidDate, 23);
  `);
  const asof = text(q.recordsets[0][0].AsOf);
  const round = v => Math.round(num(v) * 100) / 100;
  const byMonth = new Map();
  for (const r of q.recordsets[1]) {
    const month = text(r.Month);
    const row = byMonth.get(month) || { month, inLab: 0, onSite: 0, repair: 0, training: 0, n: 0, rv: 0, amount: 0 };
    const amt = round(r.amt);
    if (r.Kind === 'training') row.training = round(row.training + amt);
    else if (r.Kind === 'repair') row.repair = round(row.repair + amt);
    else if (r.Kind === 'onSite') row.onSite = round(row.onSite + amt);
    else row.inLab = round(row.inLab + amt);
    row.n += num(r.n);
    row.rv += num(r.rv);
    row.amount = round(row.amount + amt);
    byMonth.set(month, row);
  }
  const months = [...byMonth.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
  const sum = list => round(list.reduce((a, x) => a + x.amount, 0));
  const year = (asof || '').slice(0, 4);
  const thisKey = (asof || '').slice(0, 7);
  const parts = thisKey.split('-').map(Number);
  const lastKey = parts[1] === 1 ? `${parts[0] - 1}-12` : `${parts[0]}-${String(parts[1] - 1).padStart(2, '0')}`;
  res.json({
    asof,
    thisMonth: sum(months.filter(x => x.month === thisKey)),
    lastMonth: sum(months.filter(x => x.month === lastKey)),
    ytd: sum(months.filter(x => x.month && x.month.startsWith(year))),
    months,
  });
}));

router.post('/writeoff-cancel', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'คำขอ', 1);
  if (id == null) bad('กรุณาระบุคำขอ');
  await (await pool()).request().input('WriteOffId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_CancelWriteOff');
  res.json({ ok: true });
}));

router.post('/writeoff-approve', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'คำขอ', 1);
  if (id == null) bad('กรุณาระบุคำขอ');
  await (await pool()).request().input('WriteOffId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_ApproveWriteOff');
  res.json({ ok: true });
}));

/* รายการเดินบัญชีที่บันทึกเอง เทียบยอดรวมกับเงินเข้า (เลข RV และค่าอบรมที่รับแล้ว) และเงินออก (รายจ่ายกับการจ่ายเจ้าหนี้) */
router.get('/bank', wrap(async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) bad('ปีไม่ถูกต้อง');
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SET NOCOUNT ON;
    DECLARE @from DATE = DATEFROMPARTS(@Y, 1, 1), @to DATE = DATEFROMPARTS(@Y, 12, 31);
    SELECT LineId, TxnDate = CONVERT(CHAR(10), TxnDate, 23), Detail, Amount, RefNo, Note
    FROM dbo.Ac_BankLine
    WHERE IsActive = 1 AND TxnDate BETWEEN @from AND @to
    ORDER BY TxnDate DESC, LineId DESC;
    SELECT InAmt = (
      SELECT ISNULL(SUM(ISNULL(t.UnitPrice, 0)), 0) FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL AND t.TaxInvoiceDate BETWEEN @from AND @to
    ) + (
      SELECT ISNULL(SUM(ISNULL(g.Amount, 0)), 0)
      FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      WHERE g.PayStatus = 'PAID' AND g.PaidDate BETWEEN @from AND @to AND c.Status <> 'CANCEL'
    );
    IF OBJECT_ID('tempdb..#out') IS NOT NULL DROP TABLE #out;
    CREATE TABLE #out (Amt DECIMAL(18,2));
    INSERT #out SELECT Amount FROM dbo.Ac_Expense WHERE IsActive = 1 AND ExpenseDate BETWEEN @from AND @to;
    IF COL_LENGTH('dbo.Pd_PoReceipt', 'PaidDate') IS NOT NULL
      EXEC sys.sp_executesql
        N'INSERT #out SELECT ISNULL(GoodsThb, 0) FROM dbo.Pd_PoReceipt WHERE PaidDate BETWEEN @from AND @to',
        N'@from DATE, @to DATE', @from = @from, @to = @to;
    SELECT OutAmt = ISNULL(SUM(Amt), 0) FROM #out;
    DROP TABLE #out;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const rows = q.recordsets[0].map(r => ({
    id: num(r.LineId), date: text(r.TxnDate), detail: text(r.Detail),
    amount: round(r.Amount), ref: text(r.RefNo), note: text(r.Note),
  }));
  const bankIn = round(rows.filter(x => x.amount > 0).reduce((s, x) => s + x.amount, 0));
  const bankOut = round(rows.filter(x => x.amount < 0).reduce((s, x) => s + -x.amount, 0));
  const systemIn = round((q.recordsets[1][0] || {}).InAmt);
  const systemOut = round((q.recordsets[2][0] || {}).OutAmt);
  res.json({ ok: true, year, rows, bankIn, bankOut, systemIn, systemOut });
}));

router.post('/bank', wrap(async (req, res) => {
  const when = date(req.body && req.body.date, 'วันที่') || bad('กรุณาระบุวันที่');
  const detail = str(req.body.detail, 200) || bad('กรุณาระบุรายการ');
  const amount = reqNum(req.body.amount, 'ยอด');
  if (amount == null || amount === 0) bad('ยอดต้องไม่เป็นศูนย์ เงินเข้าเป็นบวก เงินออกเป็นลบ');
  await (await pool()).request()
    .input('D', sql.Date, when)
    .input('Detail', sql.NVarChar(200), detail)
    .input('Amt', sql.Decimal(18, 2), amount)
    .input('Ref', sql.NVarChar(60), str(req.body.ref, 60))
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('By', sql.NVarChar(100), userOf(req))
    .query(`INSERT dbo.Ac_BankLine (TxnDate, Detail, Amount, RefNo, Note, UpdatedBy)
            VALUES (@D, @Detail, @Amt, @Ref, @Note, @By)`);
  res.json({ ok: true });
}));

router.post('/bank-void', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายการ', 1);
  if (id == null) bad('กรุณาระบุรายการ');
  const q = await (await pool()).request().input('Id', sql.Int, id).input('By', sql.NVarChar(100), userOf(req))
    .query(`UPDATE dbo.Ac_BankLine SET IsActive = 0, UpdatedBy = @By, UpdatedAt = SYSDATETIME()
            OUTPUT INSERTED.LineId WHERE LineId = @Id AND IsActive = 1`);
  if (!q.recordset.length) bad('ไม่พบรายการ');
  res.json({ ok: true });
}));

router.get('/expenses', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT ExpenseId, ExpenseDate = CONVERT(CHAR(10), ExpenseDate, 23), Payee, Title, Amount, QNNo, ClassNo, Note
    FROM dbo.Ac_Expense WHERE IsActive = 1
    ORDER BY ExpenseDate DESC, ExpenseId DESC;
  `);
  const rows = q.recordset.map(r => ({
    id: num(r.ExpenseId), date: text(r.ExpenseDate), payee: text(r.Payee), title: text(r.Title),
    amount: Math.round(num(r.Amount) * 100) / 100, qn: text(r.QNNo), classNo: text(r.ClassNo), note: text(r.Note),
  }));
  const jobs = new Map();
  for (const x of rows) {
    const key = x.qn || x.classNo || '';
    const row = jobs.get(key) || { qn: x.qn, classNo: x.classNo, n: 0, amount: 0 };
    row.n += 1;
    row.amount = Math.round((row.amount + x.amount) * 100) / 100;
    jobs.set(key, row);
  }
  res.json({ rows, jobs: [...jobs.values()].sort((a, b) => b.amount - a.amount) });
}));

router.post('/expense', wrap(async (req, res) => {
  const b = req.body || {};
  const r = await (await pool()).request()
    .input('ExpenseDate', sql.Date, date(b.date, 'วันที่จ่าย'))
    .input('Payee', sql.NVarChar(200), str(b.payee, 200))
    .input('Title', sql.NVarChar(200), str(b.title, 200))
    .input('Amount', sql.Decimal(18, 2), reqNum(b.amount, 'ยอด', 0))
    .input('QNNo', sql.NVarChar(30), str(b.qn, 30))
    .input('ClassNo', sql.VarChar(20), str(b.classNo, 20))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('ExpenseId', sql.Int)
    .execute('dbo.sp_Ac_SaveExpense');
  res.json({ ok: true, id: r.output.ExpenseId });
}));

router.post('/expense-void', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายจ่าย', 1);
  if (id == null) bad('กรุณาระบุรายจ่าย');
  await (await pool()).request()
    .input('ExpenseId', sql.Int, id)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_VoidExpense');
  res.json({ ok: true });
}));

router.get('/budget', wrap(async (req, res) => {
  const year = reqNum(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SET NOCOUNT ON;
    SELECT M = MONTH(TaxInvoiceDate), amt = SUM(ISNULL(UnitPrice, 0))
    FROM dbo.St_ItemTrack
    WHERE TaxInvoiceNo IS NOT NULL AND TaxInvoiceDate IS NOT NULL AND YEAR(TaxInvoiceDate) = @Y
    GROUP BY MONTH(TaxInvoiceDate);
    SELECT M = MONTH(ExpenseDate), amt = SUM(Amount)
    FROM dbo.Ac_Expense WHERE IsActive = 1 AND YEAR(ExpenseDate) = @Y
    GROUP BY MONTH(ExpenseDate);
    SELECT BudgetMonth, Income, ExpenseAmt, Note FROM dbo.Ac_Budget WHERE BudgetYear = @Y;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const income = new Map(q.recordsets[0].map(r => [num(r.M), round(r.amt)]));
  const spent = new Map(q.recordsets[1].map(r => [num(r.M), round(r.amt)]));
  const plan = new Map(q.recordsets[2].map(r => [num(r.BudgetMonth), r]));
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const b = plan.get(m);
    months.push({
      month: m,
      income: income.get(m) || 0,
      expense: spent.get(m) || 0,
      budgetIncome: b ? round(b.Income) : null,
      budgetExpense: b ? round(b.ExpenseAmt) : null,
      note: b ? text(b.Note) : null,
    });
  }
  res.json({ year, months });
}));

router.post('/budget', wrap(async (req, res) => {
  const b = req.body || {};
  const year = reqNum(b.year, 'ปี', 2000, 2100);
  const month = reqNum(b.month, 'เดือน', 1, 12);
  if (year == null || month == null) bad('กรุณาระบุปีและเดือน');
  await (await pool()).request()
    .input('Year', sql.SmallInt, year)
    .input('Month', sql.TinyInt, month)
    .input('Income', sql.Decimal(18, 2), reqNum(b.income, 'งบรายรับ', 0))
    .input('Expense', sql.Decimal(18, 2), reqNum(b.expense, 'งบรายจ่าย', 0))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SaveBudget');
  res.json({ ok: true });
}));

/* เจ้าหนี้ผู้ขาย : ใบรับของจากจัดซื้อ ครบกำหนด = วันรับ + เครดิตผู้ขาย  บันทึกเลขใบแจ้งหนี้และการจ่าย */
const proc = require('../procurement/data');
router.get('/payable', wrap(async (req, res) => { res.json({ ok: true, rows: await proc.payables() }); }));
router.post('/payable', wrap(async (req, res) => { await proc.payReceipt(req); res.json({ ok: true }); }));

module.exports = router;
