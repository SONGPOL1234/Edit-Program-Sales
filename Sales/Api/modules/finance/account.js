/* API ส่วนบัญชี : ลูกหนี้จากใบแจ้งหนี้ที่ซิงก์แล้ว
   สอบเทียบอ่านจาก St_ItemTrack (IV / RV) ยอดใบใช้หัว IV จริงใน CalLAB (v_CL_Invoice) หักใบลดหนี้ ถ้ามี (Account_Bridge.sql)
   ภาษี เจ้าหนี้เดิม (AP) ค่าใช้จ่ายเดิม (EI / EE) และเงินออก อ่านจากวิวใน Account_Bridge.sql  สินค้าอ่านจาก Pd_SaleLine เมื่อมีการขาย
   อบรมอ่านจาก Tr_Registration ที่วางบิลแล้ว (รับเงินก่อนมีระบบวางบิลและไม่มีวันที่ใบ ไม่นับเป็นใบแจ้งหนี้) (เลขใบ วันที่ใบ วันรับเงิน เลขใบเสร็จ บันทึกที่หน้าอบรม sp_Tr_SetBilling)
   การรับชำระมาจากโปรแกรมเดิมตอนซิงก์  วงเงินเครดิตบันทึกผ่าน sp_Cus_SetCreditLimit     */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, num: reqNum, bad, wrap, inTran } = require('../../routes/util');
const auth = require('../../routes/auth');

const router = express.Router();

const INV_FIELDS = ['InvoiceNo', 'InvoiceDate', 'CustomerID', 'CustomerName', 'SaleName', 'Biz', 'Items', 'Amount',
  'TaxInvoiceNo', 'TaxInvoiceDate', 'Days', 'Status', 'Over', 'Due'];
const LINE_FIELDS = ['InvoiceNo', 'Ref', 'Description', 'Amount', 'Biz'];

const num = v => v == null ? 0 : Number(v);
const isMgr = req => auth.has(req.user, ...auth.MANAGERS);
/* เหตุผลที่แก้ / ยกเลิก (proc ตรวจซ้ำ) */
const why = v => str(v, 300) || bad('กรุณาใส่เหตุผล');
const text = v => v == null ? null : String(v).trim() || null;

router.get('/data', wrap(async (req, res) => {
  const openOnly = req.query.open === '1';
  const withLines = req.query.lines !== '0';
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23),
           PayFollowDays = (SELECT PayFollowDays FROM dbo.St_Setting);

    /* ใบค้างที่โอนหนี้ไปรหัสใหม่ (เปลี่ยนนิติบุคคล) : ลูกหนี้ = รหัสใหม่ตาม v_Ac_OpenInvoice */
    SELECT x.InvoiceNo, InvoiceDate = CONVERT(CHAR(10), x.InvoiceDate, 23), CustomerID = COALESCE(o.CustomerID, x.CustomerID), x.CustomerName, x.SaleName,
           x.Biz, x.Items, a.Amount, x.TaxInvoiceNo, TaxInvoiceDate = CONVERT(CHAR(10), x.TaxInvoiceDate, 23), x.Days,
           Status = CASE
             WHEN wo.WriteOffId IS NOT NULL THEN 'WO'
             WHEN x.Biz = 'PRD' AND ISNULL(cash.Settle, 0) <= 0 THEN 'OPEN'
             WHEN x.Biz = 'PRD' AND cash.Settle + 0.009 < a.Amount THEN 'PARTIAL'
             WHEN x.Biz = 'PRD' THEN 'PAID'
             WHEN ISNULL(cash.Settle, 0) > 0 AND x.PaidItems < x.Items AND cash.Settle + 0.009 < a.Amount THEN 'PARTIAL'
             WHEN x.PaidItems = 0 THEN 'OPEN'
             WHEN x.PaidItems < x.Items THEN 'PARTIAL'
             ELSE 'PAID' END,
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
    /* สอบเทียบ : ยอดก่อน VAT ของหัว IV จริง หักใบลดหนี้ที่อ้าง IV  ไม่มีหัวใบใช้ผลรวมราคาเครื่อง */
    OUTER APPLY (SELECT TOP (1) v.Net FROM dbo.v_CL_Invoice v WHERE x.Biz = 'CAL' AND v.InvoiceNo = x.InvoiceNo) hv
    OUTER APPLY (SELECT Diff = SUM(c.Diff) FROM dbo.v_CL_CreditNote c WHERE x.Biz = 'CAL' AND c.RefKind = 'INV' AND c.RefNo = x.InvoiceNo) hc
    CROSS APPLY (SELECT Amount = CASE WHEN hv.Net IS NOT NULL THEN hv.Net - ISNULL(hc.Diff, 0) ELSE x.Amount END) a
    LEFT JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = x.InvoiceNo AND o.Biz = x.Biz
    LEFT JOIN (
      SELECT InvoiceNo, Biz, Settle = SUM(Amount + Discount)
      FROM dbo.Ac_CashIn WHERE IsActive = 1 GROUP BY InvoiceNo, Biz
    ) cash ON cash.InvoiceNo = x.InvoiceNo AND cash.Biz = x.Biz
    LEFT JOIN dbo.St_WriteOff wo ON wo.InvoiceNo = x.InvoiceNo AND wo.Status = 'A'
    WHERE ${openOnly ? 1 : 0} = 0
       OR (wo.WriteOffId IS NULL AND (
            (x.Biz = 'PRD' AND ISNULL(cash.Settle, 0) + 0.009 < a.Amount)
            OR (x.Biz <> 'PRD' AND x.PaidItems < x.Items)))
    ORDER BY x.InvoiceDate DESC, x.InvoiceNo;

    SELECT InvoiceNo, Ref = CalID, Description, Amount = ISNULL(UnitPrice, 0), Biz = 'CAL'
    FROM dbo.St_ItemTrack
    WHERE ${withLines ? '1=1' : '1=0'} AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT s.InvoiceNo, p.Sku, p.ProductName, s.Qty * s.UnitPrice, 'PRD'
    FROM dbo.Pd_SaleLine s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    WHERE ${withLines ? '1=1' : '1=0'} AND NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t2 WHERE t2.InvoiceNo = s.InvoiceNo)
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId))), g.ClassNo,
           ISNULL(co.CourseCode + N' ', N'') + ISNULL(co.CourseName, N'อบรม') + N' · ' + CONVERT(NVARCHAR(10), c.StartDate, 23), ISNULL(g.Amount, 0), 'TRN'
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE ${withLines ? '1=1' : '1=0'} AND (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL';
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

/* Phase 3 · กำไรประมาณการเทียบกำไรจริง (ซ่อมมีต้นทุนจริง · อื่น ๆ ใช้ต้นทุนในใบ) */
router.get('/profit', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (200) q.QNNo, q.QuotationType, q.CustomerID, q.CustomerName, q.ControlBy, q.QStatus,
           EstSales = q.QuoPrice, EstCost = m.TotalCost, EstGP = m.GP, EstGPPct = m.GPPct,
           ActCost = j.ActualCost, ActGP = j.ActualGP, HasActual = ISNULL(j.HasActual, 0),
           PODate = CONVERT(CHAR(10), q.PODate, 23)
    FROM dbo.v_Qt_MarginPct m
    JOIN dbo.Qt_Quotation q ON q.QNNo = m.QNNo
    LEFT JOIN dbo.v_Qt_RepairJob j ON j.QNNo = q.QNNo
    WHERE q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
    ORDER BY ISNULL(q.PODate, q.SubmitDate) DESC, q.QNNo DESC;

    SELECT Sales = ISNULL(SUM(Qty * UnitPrice), 0), Cost = ISNULL(SUM(Qty * UnitCostAtSale), 0),
           n = COUNT(*)
    FROM dbo.Pd_SaleLine;

    SELECT n = COUNT(*), Sales = ISNULL(SUM(QuoPrice), 0),
           EstCost = ISNULL(SUM(CASE WHEN HasActual = 1 THEN ActualCost END), 0),
           ActCost = ISNULL(SUM(CASE WHEN HasActual = 1 THEN ActualCost END), 0),
           Missing = SUM(CASE WHEN Approved = 1 AND HasActual = 0 THEN 1 ELSE 0 END)
    FROM dbo.v_Qt_RepairJob
    WHERE Approved = 1;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const rows = q.recordsets[0].map(r => {
    const estSales = round(r.EstSales);
    const estCost = round(r.EstCost);
    const estGP = round(r.EstGP);
    const hasActual = !!r.HasActual;
    const actCost = hasActual ? round(r.ActCost) : null;
    const actGP = hasActual ? round(r.ActGP) : null;
    const varGP = hasActual && actGP != null ? round(actGP - estGP) : null;
    return {
      no: text(r.QNNo), type: text(r.QuotationType), cid: text(r.CustomerID), cust: text(r.CustomerName),
      sale: text(r.ControlBy), st: text(r.QStatus), poDate: text(r.PODate),
      estSales, estCost, estGP, estGPPct: r.EstGPPct == null ? null : Number(r.EstGPPct),
      actCost, actGP, hasActual,
      varGP, varPct: hasActual && estSales ? round((actGP - estGP) / estSales * 100) : null,
    };
  });
  const prod = q.recordsets[1][0] || {};
  const rep = q.recordsets[2][0] || {};
  const withAct = rows.filter(x => x.hasActual);
  function groupBy(key, nameKey) {
    const map = new Map();
    for (const x of rows) {
      const k = x[key] || '(ไม่ระบุ)';
      if (!map.has(k)) map.set(k, { key: k, name: nameKey ? (x[nameKey] || null) : null, n: 0, estSales: 0, estGP: 0, actN: 0, actGP: 0, varGP: 0 });
      const g = map.get(k);
      g.n += 1;
      if (nameKey && !g.name && x[nameKey]) g.name = x[nameKey];
      g.estSales = round(g.estSales + (x.estSales || 0));
      g.estGP = round(g.estGP + (x.estGP || 0));
      if (x.hasActual) {
        g.actN += 1;
        g.actGP = round(g.actGP + (x.actGP || 0));
        g.varGP = round(g.varGP + (x.varGP || 0));
      }
    }
    return [...map.values()].map(g => Object.assign(g, {
      estGPPct: g.estSales ? round(g.estGP / g.estSales * 100) : null,
    })).sort((a, b) => b.estGP - a.estGP);
  }
  res.json({
    rows,
    byCustomer: groupBy('cid', 'cust'),
    byType: groupBy('type'),
    bySale: groupBy('sale'),
    summary: {
      jobs: rows.length,
      withActual: withAct.length,
      estGP: round(rows.reduce((s, x) => s + (x.estGP || 0), 0)),
      actGP: round(withAct.reduce((s, x) => s + (x.actGP || 0), 0)),
      varGP: round(withAct.reduce((s, x) => s + (x.varGP || 0), 0)),
      product: { n: num(prod.n), sales: round(prod.Sales), cost: round(prod.Cost), gp: round(num(prod.Sales) - num(prod.Cost)) },
      repair: { n: num(rep.n), sales: round(rep.Sales), cost: round(rep.ActCost), missing: num(rep.Missing) },
    },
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
    SELECT n = COUNT(*), OpenAmt = ISNULL(SUM(Amount), 0), OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
           OverN = ISNULL(SUM(IsOver), 0),
           Due7 = ISNULL(SUM(CASE WHEN IsOver = 0 AND DueDate <= DATEADD(DAY, 7, CAST(GETDATE() AS DATE)) THEN Amount ELSE 0 END), 0)
    FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0;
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
    /* เจ้าหนี้ผู้ขายที่ยังไม่จ่าย (ใบรับของ + AP เดิม) */
    payable: (r => ({ n: num(r.n), open: round(r.OpenAmt), over: round(r.OverAmt), overN: num(r.OverN), due7: round(r.Due7) }))(q.recordsets[5][0] || {}),
  });
}));

/* ภาษีอ่านอย่างเดียวจากเอกสารจริง (v_Ac_VatMonth / v_Ac_WhtMonth ใน Account_Bridge.sql)
   ภาษีขาย = RV ที่ไม่ยกเลิก หักใบลดหนี้ที่อ้าง RV  ภาษีซื้อ = AP / EI เดิม + สมุดรายจ่าย + ใบรับของจัดซื้อ
   หัก ณ ที่จ่าย = หนังสือรับรองที่บริษัทหักผู้อื่น แยก ภ.ง.ด.3 / 53 */
router.get('/tax', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT VatRate = ISNULL((SELECT TOP (1) VatRate FROM dbo.Qt_FormSetting), 7);
    SELECT Month, Side, Src, Biz, n, Base, Vat FROM dbo.v_Ac_VatMonth ORDER BY Month DESC;
    SELECT Month, FormNo, FormName, n, Base, Tax FROM dbo.v_Ac_WhtMonth ORDER BY Month DESC, FormNo;`);
  const rate = num(q.recordsets[0][0] && q.recordsets[0][0].VatRate) || 7;
  const round = v => Math.round(num(v) * 100) / 100;
  const out = new Map(), inp = new Map();
  for (const r of q.recordsets[1]) {
    const month = text(r.Month);
    if (r.Side === 'OUT') {
      const row = out.get(month) || { month, n: 0, amount: 0, vat: 0, cal: 0, prd: 0, trn: 0, cn: 0 };
      if (r.Src === 'RV') row.n += num(r.n);
      else row.cn = round(row.cn + num(r.Base));
      row.amount = round(row.amount + num(r.Base));
      row.vat = round(row.vat + num(r.Vat));
      const k = r.Biz === 'PRD' ? 'prd' : r.Biz === 'TRN' ? 'trn' : 'cal';
      row[k] = round(row[k] + num(r.Base));
      out.set(month, row);
    } else {
      const row = inp.get(month) || { month, n: 0, base: 0, vat: 0, ap: 0, ei: 0, exp: 0, po: 0 };
      const k = String(r.Src || '').toLowerCase();
      row.n += num(r.n);
      row.base = round(row.base + num(r.Base));
      row.vat = round(row.vat + num(r.Vat));
      if (k in row) row[k] = round(row[k] + num(r.Vat));
      inp.set(month, row);
    }
  }
  res.json({
    vatRate: rate,
    rows: [...out.values()],
    input: [...inp.values()],
    wht: q.recordsets[2].map(r => ({
      month: text(r.Month), form: r.FormNo == null ? null : num(r.FormNo), formName: text(r.FormName),
      n: num(r.n), base: round(r.Base), tax: round(r.Tax),
    })),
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

    /* เงินออกรายเดือน = สมุดรายจ่าย + จ่ายเจ้าหนี้ผู้ขาย + PM / EI / EE เดิม (v_Ac_CashOut) */
    SELECT Month = CONVERT(CHAR(7), PaidDate, 23), n = COUNT(*), amt = SUM(Amount)
    FROM dbo.v_Ac_CashOut WHERE PaidDate IS NOT NULL
    GROUP BY CONVERT(CHAR(7), PaidDate, 23);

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

/* พยากรณ์เงินสดล่วงหน้า 30 / 60 / 90 วัน : ยอดเปิดบัญชีจากเดินบัญชี + รายรับคาด (Expect ของลูกหนี้) + รายจ่ายคาด (Due เจ้าหนี้ที่ยังไม่จ่าย)
   ยังไม่รวมรายจ่ายที่ยังไม่ลงใบ (เช่นเงินเดือน) — ใช้อ่านสภาพคล่องคร่าว ๆ */
router.get('/cashflow', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    /* ยอดเปิดบัญชี = ผลรวมเดินบัญชีที่ใช้อยู่ (บวกเข้า ลบออก) ไม่แน่ใจยอดธนาคารจริงให้แก้ที่หน้ากระทบยอด */
    SELECT AsOf = CONVERT(CHAR(10), @today, 23),
           Opening = ISNULL((SELECT SUM(Amount) FROM dbo.Ac_BankLine WHERE IsActive = 1), 0),
           OverdueIn  = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_OpenInvoice WHERE ExpectDate < @today), 0),
           OverdueOut = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0 AND DueDate < @today), 0);

    SELECT Horizon = H.Days,
           Inflow  = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_OpenInvoice  WHERE ExpectDate BETWEEN @today AND DATEADD(DAY, H.Days, @today)), 0),
           Outflow = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0 AND DueDate BETWEEN @today AND DATEADD(DAY, H.Days, @today)), 0)
    FROM (VALUES (30),(60),(90)) H(Days);
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const meta = q.recordsets[0][0] || {};
  const opening = round(meta.Opening);
  let carry = opening;
  const horizons = q.recordsets[1].map(r => {
    const inflow = round(r.Inflow), outflow = round(r.Outflow);
    const net = round(inflow - outflow);
    carry = round(carry + net);
    return { days: num(r.Horizon), label: num(r.Horizon) + ' วัน', inflow, outflow, net, closing: carry };
  });
  res.json({
    asof: text(meta.AsOf),
    opening,
    overdueIn: round(meta.OverdueIn),
    overdueOut: round(meta.OverdueOut),
    horizons,
  });
}));

/* ลูกค้าที่ถูกระงับวงเงินเครดิตอยู่ (v_Cus_CreditHold จาก Credit_Control.sql) */
router.get('/credit-hold', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Ready = CASE WHEN OBJECT_ID('dbo.v_Cus_CreditHold') IS NULL THEN 0 ELSE 1 END;
    SELECT p.CustomerNo, p.AccountName, p.CreditLimit, p.CreditHoldReason,
           OpenAmt = ROUND(ISNULL(p.OpenAmt, 0), 2), OverAmt = ROUND(ISNULL(p.OverAmt, 0), 2)
    FROM dbo.v_Cus_CreditHold p
    ORDER BY p.OverAmt DESC, p.OpenAmt DESC;`);
  const ready = !!(q.recordsets[0][0] || {}).Ready;
  res.json({
    ok: true, ready,
    rows: ready ? q.recordsets[1].map(r => ({
      cid: text(r.CustomerNo), name: text(r.AccountName),
      limit: r.CreditLimit == null ? null : Math.round(num(r.CreditLimit) * 100) / 100,
      reason: text(r.CreditHoldReason),
      open: Math.round(num(r.OpenAmt) * 100) / 100, over: Math.round(num(r.OverAmt) * 100) / 100,
    })) : [],
  });
}));

/* ประเมินระงับ / ปลดวงเงินใหม่ทันที preview = 1 ดูอย่างเดียว */
router.post('/credit-hold/refresh', wrap(async (req, res) => {
  const preview = !!(req.body && req.body.preview);
  const r = await (await pool()).request()
    .input('PreviewOnly', sql.Bit, preview ? 1 : 0)
    .execute('dbo.sp_Cus_RefreshCreditHold');
  if (preview) {
    res.json({
      ok: true, preview: true,
      rows: (r.recordset[0] || []).map(x => ({
        cid: text(x.CustomerNo), name: text(x.CustomerName),
        holdNow: !!x.HoldNow, reasonNow: text(x.ReasonNow),
        holdNext: !!x.HoldNext, reasonNext: text(x.ReasonNext),
      })),
    });
  } else {
    res.json({ ok: true, ...(r.recordset[0] || {}) });
  }
}));

/* วงเงินในทะเบียนลูกค้า ว่างคือยังไม่กำหนด */
router.post('/credit', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const limit = reqNum(req.body.limit, 'วงเงิน', 0);
  await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cid)
    .input('CreditLimit', sql.Decimal(18, 2), limit)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('AllowRaise', sql.Bit, auth.has(req.user, 'ADMIN', ...auth.MANAGERS) ? 1 : 0)
    .execute('dbo.sp_Cus_SetCreditLimit');
  res.json({ ok: true, cid, limit });
}));

router.get('/writeoff', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT WriteOffId, InvoiceNo, CustomerID, CustomerName, Amount, Reason, Status,
           RequestedAt = CONVERT(CHAR(10), RequestedAt, 23), RequestedBy,
           ApprovedAt = CONVERT(CHAR(10), ApprovedAt, 23), ApprovedBy,
           CancelledAt = CONVERT(CHAR(10), CancelledAt, 23), CancelledBy, CancelReason
    FROM dbo.St_WriteOff
    ORDER BY CASE Status WHEN 'P' THEN 0 WHEN 'A' THEN 1 ELSE 2 END, WriteOffId DESC;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      id: num(r.WriteOffId), invoice: text(r.InvoiceNo), cid: text(r.CustomerID), name: text(r.CustomerName),
      amount: Math.round(num(r.Amount) * 100) / 100, reason: text(r.Reason), status: text(r.Status),
      date: text(r.RequestedAt), by: text(r.RequestedBy),
      approved: text(r.ApprovedAt), approvedBy: text(r.ApprovedBy),
      cancelled: text(r.CancelledAt), cancelledBy: text(r.CancelledBy), cancelReason: text(r.CancelReason),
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
    SELECT Month = CONVERT(CHAR(7), PaidDate, 23), Kind, n = COUNT(*), rv = COUNT(DISTINCT ReceiptNo), amt = SUM(Amount)
    FROM dbo.v_Ac_Receipt
    GROUP BY CONVERT(CHAR(7), PaidDate, 23), Kind;
  `);
  const asof = text(q.recordsets[0][0].AsOf);
  const round = v => Math.round(num(v) * 100) / 100;
  const byMonth = new Map();
  for (const r of q.recordsets[1]) {
    const month = text(r.Month);
    const row = byMonth.get(month) || { month, inLab: 0, onSite: 0, repair: 0, training: 0, product: 0, n: 0, rv: 0, amount: 0 };
    const amt = round(r.amt);
    if (r.Kind === 'training') row.training = round(row.training + amt);
    else if (r.Kind === 'product') row.product = round(row.product + amt);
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

/* ยกเลิกคำขอ { id, reason } : ถอนการอนุมัติ (สถานะ A) ต้องเป็นผู้จัดการ */
router.post('/writeoff-cancel', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'คำขอ', 1);
  if (id == null) bad('กรุณาระบุคำขอ');
  await (await pool()).request().input('WriteOffId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req))
    .input('Reason', sql.NVarChar(300), why(req.body.reason)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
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
    SELECT LineId, TxnDate = CONVERT(CHAR(10), TxnDate, 23), Detail, Amount, RefNo, Note, MatchKind, MatchRef
    FROM dbo.Ac_BankLine
    WHERE IsActive = 1 AND TxnDate BETWEEN @from AND @to
    ORDER BY TxnDate DESC, LineId DESC;
    SELECT InAmt = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_Receipt WHERE PaidDate BETWEEN @from AND @to);
    SELECT OutAmt = ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_CashOut WHERE PaidDate BETWEEN @from AND @to;
  `);
  const round = v => Math.round(num(v) * 100) / 100;
  const rows = q.recordsets[0].map(r => ({
    id: num(r.LineId), date: text(r.TxnDate), detail: text(r.Detail),
    amount: round(r.Amount), ref: text(r.RefNo), note: text(r.Note),
    match: text(r.MatchKind), matchRef: text(r.MatchRef),
  }));
  const bankIn = round(rows.filter(x => x.amount > 0).reduce((s, x) => s + x.amount, 0));
  const bankOut = round(rows.filter(x => x.amount < 0).reduce((s, x) => s + -x.amount, 0));
  const systemIn = round((q.recordsets[1][0] || {}).InAmt);
  const systemOut = round((q.recordsets[2][0] || {}).OutAmt);
  res.json({ ok: true, year, rows, bankIn, bankOut, systemIn, systemOut });
}));

/* { id? , date, detail, amount, ref, note, reason }  id = แก้รายการเดิม (ต้องมีเหตุผล ค่าเดิมเก็บใน Ac_EditHist) */
router.post('/bank', wrap(async (req, res) => {
  const when = date(req.body && req.body.date, 'วันที่') || bad('กรุณาระบุวันที่');
  const detail = str(req.body.detail, 200) || bad('กรุณาระบุรายการ');
  const amount = reqNum(req.body.amount, 'ยอด');
  if (amount == null || amount === 0) bad('ยอดต้องไม่เป็นศูนย์ เงินเข้าเป็นบวก เงินออกเป็นลบ');
  if (req.body.id != null && req.body.id !== '') {
    const id = reqNum(req.body.id, 'รายการ', 1);
    await (await pool()).request().input('LineId', sql.Int, id).input('TxnDate', sql.Date, when).input('Detail', sql.NVarChar(200), detail)
      .input('Amount', sql.Decimal(18, 2), amount).input('RefNo', sql.NVarChar(60), str(req.body.ref, 60)).input('Note', sql.NVarChar(400), str(req.body.note, 400))
      .input('Reason', sql.NVarChar(300), why(req.body.reason)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Ac_EditBankLine');
    return res.json({ ok: true, id });
  }
  await (await pool()).request()
    .input('TxnDate', sql.Date, when)
    .input('Detail', sql.NVarChar(200), detail)
    .input('Amount', sql.Decimal(18, 2), amount)
    .input('RefNo', sql.NVarChar(60), str(req.body.ref, 60))
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('MatchKind', sql.VarChar(10), str(req.body.match, 10))
    .input('MatchRef', sql.NVarChar(60), str(req.body.matchRef, 60))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SaveBankLine');
  res.json({ ok: true });
}));

router.post('/bank-void', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายการ', 1);
  if (id == null) bad('กรุณาระบุรายการ');
  await (await pool()).request().input('LineId', sql.Int, id).input('Reason', sql.NVarChar(300), why(req.body.reason))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Ac_VoidBankLine');
  res.json({ ok: true });
}));

/* รายจ่าย : สมุดรายจ่ายของระบบนี้ (แก้ / อนุมัติได้) + ค่าใช้จ่ายเดิมใน CalLAB EI / EE (อ่านอย่างเดียว ย้อนหลัง ?days= วัน ค่าเริ่มต้น 400) */
router.get('/expenses', wrap(async (req, res) => {
  const days = reqNum(req.query.days, 'จำนวนวัน', 1, 3660) || 400;
  const q = await (await pool()).request().input('Days', sql.Int, days).query(`
    SET NOCOUNT ON;
    SELECT ExpenseId, ExpenseDate = CONVERT(CHAR(10), ExpenseDate, 23), Payee, Title, Amount, QNNo, ClassNo, Note, Category, VatAmt, Status, UpdatedBy,
           DocNo, ExpCode, SupInvoiceNo, ApprovedBy, Closed = CASE WHEN EXISTS (SELECT 1 FROM dbo.Ac_KpiClose k WHERE k.KpiYear = YEAR(ExpenseDate) AND k.KpiMonth = MONTH(ExpenseDate)) THEN 1 ELSE 0 END
    FROM dbo.Ac_Expense WHERE IsActive = 1
    ORDER BY ExpenseDate DESC, ExpenseId DESC;
    SELECT Src, ExpNo, ExpDate = CONVERT(CHAR(10), ExpDate, 23), DocNo, Payee, ExpCode, ExpName, Title, Net, Vat, Amount, ByName, Remarks
    FROM dbo.v_CL_Expense
    WHERE ExpDate >= DATEADD(DAY, -@Days, CAST(GETDATE() AS DATE))
    ORDER BY ExpDate DESC, ExpNo DESC;
  `);
  const own = q.recordsets[0].map(r => ({
    id: num(r.ExpenseId), src: 'BOOK', date: text(r.ExpenseDate), payee: text(r.Payee), title: text(r.Title),
    amount: Math.round(num(r.Amount) * 100) / 100, qn: text(r.QNNo), classNo: text(r.ClassNo), note: text(r.Note),
    category: text(r.Category), vat: Math.round(num(r.VatAmt) * 100) / 100, status: text(r.Status), by: text(r.UpdatedBy),
    no: text(r.DocNo), expCode: text(r.ExpCode), doc: text(r.SupInvoiceNo), approvedBy: text(r.ApprovedBy),
    /* แก้ได้ : ยังไม่ออกเลข เดือนยังไม่ปิด  ยกเลิก : อนุมัติแล้ว (ยอดถึงเกณฑ์) / ออกเลขแล้ว ต้องผู้จัดการ */
    canEdit: !r.DocNo && !r.Closed,
    canVoid: !r.Closed && (isMgr(req) || !(r.DocNo || r.ApprovedBy || (r.Status === 'A' && num(r.Amount) >= 20000))),
  }));
  const legacy = q.recordsets[1].map(r => ({
    id: null, src: text(r.Src), no: text(r.ExpNo), doc: text(r.DocNo), date: text(r.ExpDate), payee: text(r.Payee), title: text(r.Title),
    amount: Math.round(num(r.Amount) * 100) / 100, qn: null, classNo: null, note: text(r.Remarks),
    category: [text(r.ExpCode), text(r.ExpName)].filter(Boolean).join(' ') || null, expCode: text(r.ExpCode),
    vat: Math.round(num(r.Vat) * 100) / 100, status: 'A', by: text(r.ByName),
  }));
  const rows = own.concat(legacy);
  const jobs = new Map();
  for (const x of own.filter(r => r.status === 'A')) {
    const key = x.qn || x.classNo || '';
    const row = jobs.get(key) || { qn: x.qn, classNo: x.classNo, n: 0, amount: 0 };
    row.n += 1;
    row.amount = Math.round((row.amount + x.amount) * 100) / 100;
    jobs.set(key, row);
  }
  res.json({ days, rows, jobs: [...jobs.values()].sort((a, b) => b.amount - a.amount) });
}));

/* { id?, date, payee, title, amount, qn, classNo, note, category, vat, reason }  id = แก้ (ยังไม่ออกเลข ต้องมีเหตุผล) */
router.post('/expense', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.id != null && b.id !== '') {
    const id = reqNum(b.id, 'รายจ่าย', 1);
    await (await pool()).request().input('ExpenseId', sql.Int, id)
      .input('ExpenseDate', sql.Date, date(b.date, 'วันที่จ่าย')).input('Payee', sql.NVarChar(200), str(b.payee, 200))
      .input('Title', sql.NVarChar(200), str(b.title, 200)).input('Amount', sql.Decimal(18, 2), reqNum(b.amount, 'ยอด', 0))
      .input('QNNo', sql.NVarChar(30), str(b.qn, 30)).input('ClassNo', sql.VarChar(20), str(b.classNo, 20)).input('Note', sql.NVarChar(400), str(b.note, 400))
      .input('Category', sql.NVarChar(40), str(b.category, 40)).input('VatAmt', sql.Decimal(18, 2), reqNum(b.vat, 'ภาษีซื้อ', 0) || 0)
      .input('Reason', sql.NVarChar(300), why(b.reason)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Ac_EditExpense');
    return res.json({ ok: true, id });
  }
  const r = await (await pool()).request()
    .input('ExpenseDate', sql.Date, date(b.date, 'วันที่จ่าย'))
    .input('Payee', sql.NVarChar(200), str(b.payee, 200))
    .input('Title', sql.NVarChar(200), str(b.title, 200))
    .input('Amount', sql.Decimal(18, 2), reqNum(b.amount, 'ยอด', 0))
    .input('QNNo', sql.NVarChar(30), str(b.qn, 30))
    .input('ClassNo', sql.VarChar(20), str(b.classNo, 20))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Category', sql.NVarChar(40), str(b.category, 40))
    .input('VatAmt', sql.Decimal(18, 2), reqNum(b.vat, 'ภาษีซื้อ', 0) || 0)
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
    .input('Reason', sql.NVarChar(300), why(req.body.reason))
    .input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
    .execute('dbo.sp_Ac_VoidExpense');
  res.json({ ok: true });
}));

router.get('/budget', wrap(async (req, res) => {
  const year = reqNum(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SET NOCOUNT ON;
    SELECT M = MONTH(PaidDate), amt = SUM(Amount)
    FROM dbo.v_Ac_Receipt
    WHERE YEAR(PaidDate) = @Y
    GROUP BY MONTH(PaidDate);
    /* จ่ายจริงทุกแหล่ง : สมุดรายจ่าย จ่ายผู้ขาย และ PM / EI / EE เดิม (v_Ac_CashOut) */
    SELECT M = MONTH(PaidDate), amt = SUM(Amount)
    FROM dbo.v_Ac_CashOut WHERE YEAR(PaidDate) = @Y
    GROUP BY MONTH(PaidDate);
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

/* เจ้าหนี้ผู้ขาย : ใบรับของจากจัดซื้อ ครบกำหนด = วันรับ + เครดิตผู้ขาย  บันทึกเลขใบแจ้งหนี้และการจ่าย
   + ตั้งหนี้เดิมใน CalLAB (AP) ที่ PO ไม่ซ้ำกับจัดซื้อ : อ่านอย่างเดียว จ่ายแล้วเมื่อมีใบสำคัญจ่าย (PM) อ้างใบกำกับหรือ PO */
const proc = require('../procurement/data');
async function legacyPayables() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Src, VendorPONo, SupplierCode, SupplierName, ReceiptDate = CONVERT(CHAR(10), ReceiptDate, 23), DocNo, SupInvoiceNo, ExpCode,
           Amount, DueDate = CONVERT(CHAR(10), DueDate, 23), PaidDate = CONVERT(CHAR(10), PaidDate, 23), PayRef, IsPaid, IsOver, DaysOver
    FROM dbo.v_Ac_PayableAll WHERE Src IN ('CALLAB', 'BOOK')`);
  return q.recordset.map(r => ({
    id: null, src: text(r.Src), po: text(r.VendorPONo), supplier: text(r.SupplierCode), supplierName: text(r.SupplierName), payDays: null,
    kind: 'AP', date: text(r.ReceiptDate), doc: text(r.DocNo), invoice: text(r.SupInvoiceNo), expCode: text(r.ExpCode),
    amount: Math.round(num(r.Amount) * 100) / 100, importCost: 0,
    due: text(r.DueDate), paid: text(r.PaidDate), ref: text(r.PayRef), paidBy: null,
    isPaid: !!r.IsPaid, over: !!r.IsOver, daysOver: num(r.DaysOver),
  }));
}
router.get('/payable', wrap(async (req, res) => {
  const [mine, legacy] = await Promise.all([proc.payables(), legacyPayables()]);
  res.json({ ok: true, rows: mine.map(x => ({ src: 'PO', ...x })).concat(legacy) });
}));
router.post('/payable', wrap(async (req, res) => { await proc.payReceipt(req); res.json({ ok: true }); }));

/* งานบัญชีวันนี้ : ไม่ส่งใบทั้งก้อน */
router.get('/today', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT
      AsOf = CONVERT(CHAR(10), @today, 23),
      OpenN = (SELECT COUNT(*) FROM dbo.v_Ac_OpenInvoice),
      OpenAmt = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice),
      OverN = (SELECT COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1),
      OverAmt = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1),
      PromiseN = (SELECT COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE PromiseDate IS NOT NULL AND PromiseDate <= @today),
      WriteOffN = (SELECT COUNT(*) FROM dbo.St_WriteOff WHERE Status = 'P'),
      PayableN = (SELECT COUNT(*) FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0 AND DueDate <= DATEADD(DAY, 7, @today)),
      BankN = (SELECT COUNT(*) FROM dbo.Ac_BankLine WHERE IsActive = 1 AND MatchKind IS NULL),
      WhtN = (SELECT COUNT(*) FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Wht > 0 AND NULLIF(LTRIM(WhtCertNo), N'') IS NULL);
  `);
  const r = q.recordset[0] || {};
  const n = k => num(r[k]);
  res.json({
    asof: text(r.AsOf),
    openN: n('OpenN'), openAmt: Math.round(n('OpenAmt') * 100) / 100,
    overN: n('OverN'), overAmt: Math.round(n('OverAmt') * 100) / 100,
    promiseN: n('PromiseN'), writeOffN: n('WriteOffN'), payableN: n('PayableN'),
    bankN: n('BankN'), whtN: n('WhtN'),
  });
}));

router.get('/lines', wrap(async (req, res) => {
  const invoice = str(req.query.invoice, 30) || bad('กรุณาระบุใบแจ้งหนี้');
  const q = await (await pool()).request().input('I', sql.NVarChar(30), invoice).query(`
    SELECT InvoiceNo, Ref = CalID, Description, Amount = ISNULL(UnitPrice, 0), Biz = 'CAL'
    FROM dbo.St_ItemTrack WHERE InvoiceNo = @I AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT s.InvoiceNo, p.Sku, p.ProductName, s.Qty * s.UnitPrice, 'PRD'
    FROM dbo.Pd_SaleLine s JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId WHERE s.InvoiceNo = @I
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId))), g.ClassNo,
           ISNULL(co.CourseName, N'อบรม'), ISNULL(g.Amount, 0), 'TRN'
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    LEFT JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)) = @I;
  `);
  res.json({
    rows: q.recordset.map(r => ({
      invoice: text(r.InvoiceNo), ref: text(r.Ref), desc: text(r.Description),
      amount: Math.round(num(r.Amount) * 100) / 100, biz: text(r.Biz),
    })),
  });
}));

/* GET /cash?invoice=   รับเงินที่บันทึกในระบบนี้ของใบหนึ่ง (แก้ / ยกเลิกได้เมื่อเดือนยังไม่ปิด) */
router.get('/cash', wrap(async (req, res) => {
  const invoice = str(req.query.invoice, 30) || bad('กรุณาระบุใบแจ้งหนี้');
  const q = await (await pool()).request().input('I', sql.NVarChar(30), invoice).query(`
    SELECT CashId, Biz, PaidDate = CONVERT(CHAR(10), PaidDate, 23), Amount, Discount, Fee, Wht, ReceiptNo, WhtCertNo,
           WhtCertDate = CONVERT(CHAR(10), WhtCertDate, 23), Note, UpdatedBy,
           Closed = CASE WHEN EXISTS (SELECT 1 FROM dbo.Ac_KpiClose k WHERE k.KpiYear = YEAR(PaidDate) AND k.KpiMonth = MONTH(PaidDate)) THEN 1 ELSE 0 END
    FROM dbo.Ac_CashIn WHERE InvoiceNo = @I AND IsActive = 1 ORDER BY PaidDate, CashId`);
  const m = v => Math.round(num(v) * 100) / 100;
  res.json({
    rows: q.recordset.map(r => ({
      id: r.CashId, biz: text(r.Biz), date: text(r.PaidDate), amount: m(r.Amount), discount: m(r.Discount), fee: m(r.Fee), wht: m(r.Wht),
      receipt: text(r.ReceiptNo), cert: text(r.WhtCertNo), certDate: text(r.WhtCertDate), note: text(r.Note), by: text(r.UpdatedBy), canEdit: !r.Closed,
    })),
  });
}));

/* { id?, biz, invoice, date, amount, discount, fee, wht, receipt, cert, certDate, note, reason }  id = แก้รับเงินเดิม (ใบเดิม ต้องมีเหตุผล) */
router.post('/cash', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.id != null && b.id !== '') {
    const id = reqNum(b.id, 'รายการรับเงิน', 1);
    await (await pool()).request().input('CashId', sql.Int, id)
      .input('PaidDate', sql.Date, date(b.date, 'วันรับเงิน'))
      .input('Amount', sql.Decimal(18, 2), reqNum(b.amount, 'ยอดรับ', 0) || 0)
      .input('Discount', sql.Decimal(18, 2), reqNum(b.discount, 'ส่วนลด', 0) || 0)
      .input('Fee', sql.Decimal(18, 2), reqNum(b.fee, 'ค่าธรรมเนียม', 0) || 0)
      .input('Wht', sql.Decimal(18, 2), reqNum(b.wht, 'หัก ณ ที่จ่าย', 0) || 0)
      .input('ReceiptNo', sql.NVarChar(30), str(b.receipt, 30)).input('WhtCertNo', sql.NVarChar(40), str(b.cert, 40))
      .input('WhtCertDate', sql.Date, date(b.certDate, 'วันที่หนังสือ')).input('Note', sql.NVarChar(400), str(b.note, 400))
      .input('Reason', sql.NVarChar(300), why(b.reason)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Ac_EditCashIn');
    return res.json({ ok: true, id });
  }
  const r = await (await pool()).request()
    .input('Biz', sql.Char(3), str(b.biz, 3))
    .input('InvoiceNo', sql.NVarChar(30), str(b.invoice, 30))
    .input('PaidDate', sql.Date, date(b.date, 'วันรับเงิน'))
    .input('Amount', sql.Decimal(18, 2), reqNum(b.amount, 'ยอดรับ', 0) || 0)
    .input('Discount', sql.Decimal(18, 2), reqNum(b.discount, 'ส่วนลด', 0) || 0)
    .input('Fee', sql.Decimal(18, 2), reqNum(b.fee, 'ค่าธรรมเนียม', 0) || 0)
    .input('Wht', sql.Decimal(18, 2), reqNum(b.wht, 'หัก ณ ที่จ่าย', 0) || 0)
    .input('ReceiptNo', sql.NVarChar(30), str(b.receipt, 30))
    .input('WhtCertNo', sql.NVarChar(40), str(b.cert, 40))
    .input('WhtCertDate', sql.Date, date(b.certDate, 'วันที่หนังสือ'))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('CashId', sql.Int)
    .execute('dbo.sp_Ac_SaveCashIn');
  res.json({ ok: true, id: r.output.CashId });
}));

/* { id, reason }  ยกเลิกรับเงินที่บันทึกผิด : ยอดกลับไปเป็นหนี้ค้าง */
router.post('/cash-void', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายการรับเงิน', 1);
  if (id == null) bad('กรุณาระบุรายการรับเงิน');
  await (await pool()).request().input('CashId', sql.Int, id).input('Reason', sql.NVarChar(300), why(req.body.reason))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Ac_VoidCashIn');
  res.json({ ok: true });
}));

router.post('/expense-approve', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายจ่าย', 1);
  if (id == null) bad('กรุณาระบุรายจ่าย');
  await require('./assist').needAttach(null, 'EXP', [id], 'รายจ่าย');
  await (await pool()).request().input('ExpenseId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_ApproveExpense');
  res.json({ ok: true });
}));

/* นำเข้า statement : { csv } (วันที่,ยอด,รายการ,เลขอ้างอิง) หรือ { rows: [{ date, amount, detail, ref }] } ที่หน้าเว็บจับคอลัมน์จากไฟล์ธนาคารแล้ว
   + fileName profile (บันทึกใน Ac_BankImport)  autoMatch = จับคู่อัตโนมัติ (sp_Ac_AutoMatchBank) ปีที่นำเข้าต่อทันที */
router.post('/bank-import', wrap(async (req, res) => {
  const b = req.body || {};
  const rows = [];
  if (Array.isArray(b.rows)) {
    if (b.rows.length > 5000) bad('นำเข้าได้ครั้งละไม่เกิน 5,000 แถว');
    b.rows.forEach((x, i) => {
      const d = String((x && x.date) || '');
      const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00Z') : null;
      if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) bad(`แถว ${i + 1} : วันที่ไม่ถูกต้อง`);
      const amount = Number(x.amount);
      if (!Number.isFinite(amount) || amount === 0) bad(`แถว ${i + 1} : ยอดไม่ถูกต้อง`);
      const detail = String(x.detail || '').trim();
      if (!detail) bad(`แถว ${i + 1} : ไม่มีรายการ`);
      rows.push({ d, amount: Math.round(amount * 100) / 100, detail: detail.slice(0, 200), ref: String(x.ref || '').trim().slice(0, 60) || null });
    });
  } else {
    const lines = String(b.csv || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    for (const line of lines) {
      const c = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c[0])) continue;
      const amount = Number(c[1]);
      if (!Number.isFinite(amount) || amount === 0 || !c[2]) continue;
      rows.push({ d: c[0], amount: Math.round(amount * 100) / 100, detail: c[2].slice(0, 200), ref: (c[3] || '').slice(0, 60) || null });
    }
  }
  if (!rows.length) bad('ไม่พบแถวที่ใช้ได้ รูปแบบคือ วันที่,ยอด,รายการ,เลขอ้างอิง');
  /* กันนำเข้าซ้ำ : แถวที่เหมือนกัน (วันที่ ยอด รายการ เลขอ้างอิง) นำเข้าเฉพาะส่วนที่เกินจำนวนที่มีอยู่แล้ว
     statement จริงมีแถวซ้ำกันได้ (เช่นค่าธรรมเนียม 2 ครั้ง) จึงนับจำนวน ไม่ตัดทิ้งทั้งหมด  ทั้งไฟล์อยู่ในธุรกรรมเดียว */
  const key = x => [x.d, x.amount.toFixed(2), x.detail, x.ref || ''].join('\u0001');
  const want = new Map();
  for (const x of rows) { const k = key(x); want.set(k, (want.get(k) || []).concat([x])); }
  let n = 0, skipped = 0;
  await inTran(async tx => {
    for (const [, list] of want) {
      const x = list[0];
      const have = (await new sql.Request(tx).input('D', sql.Date, x.d).input('A', sql.Decimal(18, 2), x.amount)
        .input('T', sql.NVarChar(200), x.detail).input('R', sql.NVarChar(60), x.ref).query(`
        SELECT n = COUNT(*) FROM dbo.Ac_BankLine WITH (UPDLOCK, HOLDLOCK)
        WHERE IsActive = 1 AND TxnDate = @D AND Amount = @A AND Detail = @T AND ISNULL(RefNo, N'') = ISNULL(@R, N'')`)).recordset[0].n;
      skipped += Math.min(have, list.length);
      for (const y of list.slice(have)) {
        await new sql.Request(tx)
          .input('TxnDate', sql.Date, y.d)
          .input('Detail', sql.NVarChar(200), y.detail)
          .input('Amount', sql.Decimal(18, 2), y.amount)
          .input('RefNo', sql.NVarChar(60), y.ref)
          .input('Note', sql.NVarChar(400), null)
          .input('MatchKind', sql.VarChar(10), null)
          .input('MatchRef', sql.NVarChar(60), null)
          .input('UserName', sql.NVarChar(100), userOf(req))
          .execute('dbo.sp_Ac_SaveBankLine');
        n += 1;
      }
    }
  });
  const dates = rows.map(x => x.d).sort();
  let matched = null;
  if (b.autoMatch && n) {
    matched = 0;
    for (const y of [...new Set(dates.map(x => Number(x.slice(0, 4))))]) {
      const r = await (await pool()).request().input('Year', sql.SmallInt, y).input('DateWindowDays', sql.Int, 3).input('PreviewOnly', sql.Bit, 0).execute('dbo.sp_Ac_AutoMatchBank');
      matched += num((r.recordset[0] || {}).Matched);
    }
  }
  await (await pool()).request().input('F', sql.NVarChar(200), str(b.fileName, 200)).input('P', sql.NVarChar(60), str(b.profile, 60))
    .input('D0', sql.Date, dates[0]).input('D1', sql.Date, dates[dates.length - 1]).input('R', sql.Int, rows.length).input('A', sql.Int, n).input('S', sql.Int, skipped)
    .input('M', sql.Int, matched).input('U', sql.NVarChar(100), userOf(req))
    .query(`IF OBJECT_ID('dbo.Ac_BankImport') IS NOT NULL INSERT dbo.Ac_BankImport (FileName, ProfileName, FromDate, ToDate, Rows, Added, Skipped, Matched, ByName) VALUES (@F, @P, @D0, @D1, @R, @A, @S, @M, @U)`);
  res.json({ ok: true, n, skipped, matched, from: dates[0], to: dates[dates.length - 1] });
}));

router.post('/bank-match', wrap(async (req, res) => {
  const id = reqNum(req.body && req.body.id, 'รายการ', 1);
  if (id == null) bad('กรุณาระบุรายการ');
  const kind = str(req.body.kind, 10);
  await (await pool()).request()
    .input('LineId', sql.Int, id)
    .input('MatchKind', sql.VarChar(10), kind)
    .input('MatchRef', sql.NVarChar(60), str(req.body.ref, 60))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_MatchBank');
  res.json({ ok: true });
}));

/* จับคู่เดินบัญชีอัตโนมัติ (sp_Ac_AutoMatchBank) : จับเฉพาะคู่ 1:1 ที่ยอดเท่าและวันที่ใกล้กัน
   { year, windowDays, preview }  preview = ดูอย่างเดียวไม่บันทึก */
router.post('/bank-automatch', wrap(async (req, res) => {
  const year = reqNum(req.body && req.body.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const windowDays = reqNum(req.body && req.body.windowDays, 'ช่วงวัน', 0, 30) || 3;
  const preview = !!(req.body && req.body.preview);
  const r = await (await pool()).request()
    .input('Year', sql.SmallInt, year)
    .input('DateWindowDays', sql.Int, windowDays)
    .input('PreviewOnly', sql.Bit, preview ? 1 : 0)
    .execute('dbo.sp_Ac_AutoMatchBank');
  if (preview) {
    res.json({
      ok: true, preview: true,
      summary: (r.recordsets[1] && r.recordsets[1][0]) || { InMatch: 0, OutMatch: 0, Matched: 0 },
      rows: (r.recordsets[0] || []).map(x => ({
        direction: text(x.RowNo), id: num(x.LineId), date: text(x.TxnDate),
        amount: Math.round(num(x.Amount) * 100) / 100, kind: text(x.Kind), ref: text(x.Ref),
      })),
    });
  } else {
    res.json({ ok: true, ...(r.recordset[0] || {}) });
  }
}));

router.get('/budget-cat', wrap(async (req, res) => {
  const year = reqNum(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SELECT BudgetMonth, Category, Income, ExpenseAmt FROM dbo.Ac_BudgetCat WHERE BudgetYear = @Y ORDER BY BudgetMonth, Category`);
  res.json({
    year,
    rows: q.recordset.map(r => ({
      month: num(r.BudgetMonth), category: text(r.Category),
      income: Math.round(num(r.Income) * 100) / 100, expense: Math.round(num(r.ExpenseAmt) * 100) / 100,
    })),
  });
}));

router.post('/budget-cat', wrap(async (req, res) => {
  const b = req.body || {};
  await (await pool()).request()
    .input('Year', sql.SmallInt, reqNum(b.year, 'ปี', 2000, 2100))
    .input('Month', sql.TinyInt, reqNum(b.month, 'เดือน', 1, 12))
    .input('Category', sql.NVarChar(40), str(b.category, 40))
    .input('Income', sql.Decimal(18, 2), reqNum(b.income, 'งบรับ', 0))
    .input('Expense', sql.Decimal(18, 2), reqNum(b.expense, 'งบจ่าย', 0))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SaveBudgetCat');
  res.json({ ok: true });
}));

router.post('/collect-letter', wrap(async (req, res) => {
  const invoice = str(req.body && req.body.invoice, 30) || bad('กรุณาระบุใบแจ้งหนี้');
  const q = await (await pool()).request().input('I', sql.NVarChar(30), invoice).query(`
    SELECT TOP (1) InvoiceNo, CustomerName, Amount, Due = CONVERT(CHAR(10), Due, 23)
    FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @I`);
  const row = q.recordset[0];
  if (!row) bad('ไม่พบใบที่ยังค้างชำระ');
  const money = Math.round(num(row.Amount) * 100) / 100;
  const textBody = `เรียน ${text(row.CustomerName) || 'ลูกค้า'}\n\nใบแจ้งหนี้ ${text(row.InvoiceNo)} ยอด ${money.toFixed(2)} บาท ครบกำหนด ${text(row.Due)}\nขอความกรุณาชำระ หรือแจ้งวันนัดจ่ายกลับมาที่บริษัท\n`;
  await (await pool()).request()
    .input('InvoiceNo', sql.NVarChar(30), invoice)
    .input('ContactDate', sql.Date, new Date().toISOString().slice(0, 10))
    .input('Channel', sql.VarChar(10), 'LETTER')
    .input('Result', sql.VarChar(10), 'OTHER')
    .input('PromiseDate', sql.Date, null)
    .input('PromiseAmt', sql.Decimal(18, 2), null)
    .input('Note', sql.NVarChar(500), 'พิมพ์จดหมายทวงถาม')
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SaveCollectLog');
  res.json({ ok: true, text: textBody });
}));

router.get('/export', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Kind = 'OPEN', Ref = InvoiceNo, D = CONVERT(CHAR(10), InvoiceDate, 23), Biz, CustomerID, Amount
    FROM dbo.v_Ac_OpenInvoice
    UNION ALL
    SELECT 'RECEIPT', InvoiceNo, CONVERT(CHAR(10), PaidDate, 23), Biz, CustomerID, Amount FROM dbo.v_Ac_Receipt
    UNION ALL
    SELECT 'EXPENSE', CONCAT(Src, ' ', Ref, ' ', Title), CONVERT(CHAR(10), PaidDate, 23), COALESCE(Category, ExpCode), Payee, Amount
    FROM dbo.v_Ac_CashOut;
  `);
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const body = ['ชนิด,อ้างอิง,วันที่,ธุรกิจหรือหมวด,ลูกค้าหรือผู้รับ,ยอด']
    .concat(q.recordset.map(r => [r.Kind, r.Ref, r.D, r.Biz, r.CustomerID, r.Amount].map(cell).join(',')));
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.send('\uFEFF' + body.join('\r\n'));
}));

/* ค่าฝากเครื่องซ่อมรอเรียกเก็บ (v_Qt_StorageToBill, Repair_Edit.sql) : ใบแจ้งหนี้ยังออกที่โปรแกรมเดิม
   บัญชีบันทึกเลขใบแจ้งหนี้ที่ใส่ค่าฝากแล้ว · ล้าง / เปลี่ยนเลขต้องเป็นผู้จัดการ + เหตุผล (proc ตรวจซ้ำ) */
router.get('/storage-bill', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT QNNo, CustomerID, CustomerName, ControlBy, Stage, InvoiceNo, BackDate = CONVERT(CHAR(10), BackDate, 23),
           StorageMonths, StorageCharge, StorageBilledInv, BilledAt = CONVERT(CHAR(10), StorageBilledAt, 23), StorageBilledBy, Due
    FROM dbo.v_Qt_StorageToBill
    ORDER BY CASE WHEN StorageBilledInv IS NULL THEN 0 ELSE 1 END, Due DESC, BackDate, QNNo;
  `);
  res.json({
    ok: true,
    rows: q.recordset.map(r => ({
      qn: text(r.QNNo), cid: text(r.CustomerID), name: text(r.CustomerName), sale: text(r.ControlBy), stage: text(r.Stage),
      jobInvoice: text(r.InvoiceNo), backDate: text(r.BackDate), months: num(r.StorageMonths),
      amount: Math.round(num(r.StorageCharge) * 100) / 100, billedInv: text(r.StorageBilledInv),
      billedAt: text(r.BilledAt), billedBy: text(r.StorageBilledBy),
      status: r.StorageBilledInv ? 'BILLED' : r.Due ? 'DUE' : 'HOLD',
    })),
  });
}));

router.post('/storage-bill', wrap(async (req, res) => {
  const b = req.body || {};
  const qn = str(b.qn, 30) || bad('กรุณาระบุเลขใบงานซ่อม');
  const inv = str(b.invoice, 30);
  await (await pool()).request().input('QNNo', sql.NVarChar(30), qn).input('InvoiceNo', sql.NVarChar(30), inv)
    .input('Reason', sql.NVarChar(400), str(b.reason, 400)).input('UserName', sql.NVarChar(100), userOf(req))
    .input('IsManager', sql.Bit, isMgr(req) ? 1 : 0)
    .execute('dbo.sp_Qt_MarkStorageBilled');
  res.json({ ok: true });
}));

/* เอกสารที่ระบบนี้บันทึก (books.js) แล้วจึงหน้าอ่านของโปรแกรมเดิม (docs.js) */
router.use(require('./books').router);
router.use(require('./docs'));
/* e-Tax Invoice / e-Receipt (XML + ชุดข้อมูลสำหรับผู้ให้บริการกรมสรรพากร) */
router.use(require('./etax'));
/* เครื่องมือบัญชีรอบห้า : ปิดงวด ภาษี รอบจ่าย ใบแจ้งยอด พร้อมเพย์ สมุดรายวัน สินทรัพย์ เงินสดย่อย e-Tax อีเมล (Account_Tools.sql) */
router.use(require('./tools'));
/* ใช้ง่ายขึ้น : ชื่อคู่ค้า สรุปงานวันนี้ ส่งใบแจ้งยอดหลายราย รูปแบบ statement ธนาคาร ไฟล์แนบ (Account_Usability.sql) */
router.use(require('./assist'));
/* Predictive Insights เบา ๆ : พยากรณ์รายได้ / รับเงินเดือนถัดไป + DSO + หนี้เกินกำหนด */
router.use('/insights', require('./insights'));

module.exports = router;
