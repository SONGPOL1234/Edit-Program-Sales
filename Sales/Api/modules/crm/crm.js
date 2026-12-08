/* CRM ขาย : ภาพรวม, งานของฉัน, ลูกค้า, ไปป์ไลน์ KPI
   อ่านจากใบเสนอราคา ทะเบียนลูกค้า และวิว KPI  งานซ่อมอยู่ที่โมดูล repair */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad, wrap } = require('../../routes/util');
const { scopeOf, saleKey, SK, mine, assertMine } = require('./scope');

const router = express.Router();
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);

/* ใบของ @Me : Control By หรือผู้แนะนำ */
const MYQ = a => `(@Me IS NULL OR ${SK(a + 'ControlBy')} = @Me OR ${SK(a + 'ReferSaleName')} = @Me)`;

router.get('/overview', wrap(async (req, res) => {
  const sc = scopeOf(req);
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT Type = QuotationType,
           OpenN = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN 1 ELSE 0 END),
           OpenAmt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END),
           WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
           WonAmt = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN ISNULL(OrderReceived, QuoPrice) ELSE 0 END)
    FROM dbo.Qt_Quotation
    WHERE ${MYQ('')}
    GROUP BY QuotationType
    ORDER BY QuotationType;
    SELECT DueRecall = (SELECT COUNT(*) FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
                        WHERE t.RecallStatus IN ('OPEN','OVERDUE') AND ${mine('e.CustomerID')}),
           OpenQuote = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') AND ${MYQ('')});
    SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
    FROM dbo.v_Qt_Forecast
    WHERE @Me IS NULL OR QNNo IN (SELECT QNNo FROM dbo.Qt_Quotation WHERE ${MYQ('')})
    GROUP BY ForecastMonth
    ORDER BY ForecastMonth;
  `);
  res.json({
    asof: t(q.recordsets[0][0].AsOf), seeAll: sc.seeAll, sale: sc.sale,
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
  /* Sale เห็นงานของตัวเองเท่านั้น ผู้จัดการ / บัญชี / อื่น ๆ เห็นทั้งหมด หรือ ?user= เลือกดูของ Sale คนใดก็ได้
     ชื่อ Sale เทียบหลังตัดช่องว่างและจุด (@UK) เพราะข้อมูลเก่าเขียนไม่ตรงกัน */
  const sc = scopeOf(req);
  const user = sc.seeAll ? str(req.query.user, 100) : (sc.sale || '-');
  const q = await (await pool()).request().input('User', sql.NVarChar(100), user).input('UK', sql.NVarChar(100), user ? saleKey(user) : null).query(`
    SET NOCOUNT ON;
    SELECT TOP (200) q.QNNo, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
           q.ControlBy, q.ReferSaleName, Due = CONVERT(CHAR(10), q.DueDate, 23), q.QuoPrice,
           NextFollow = CONVERT(CHAR(10), f.NextFollowDate, 23),
           ValidTo = CONVERT(CHAR(10), CASE WHEN q.QStatus IN ('WAIT_PO','PARTIAL_PO') THEN COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate)) END, 23),
           ValidEst = CASE WHEN q.DueDate IS NULL THEN 1 ELSE 0 END,
           Mine = CASE WHEN @User IS NOT NULL AND ${SK('q.ReferSaleName')} = @UK AND ${SK("ISNULL(q.ControlBy, N'')")} <> @UK THEN 'REFER' ELSE 'OWN' END
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    OUTER APPLY (SELECT MIN(NextFollowDate) NextFollowDate FROM dbo.Qt_FollowUpLog
                 WHERE QNNo = q.QNNo AND NextFollowDate >= CAST(GETDATE() AS DATE)) f
    WHERE q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')
      AND (@User IS NULL OR ${SK('q.ControlBy')} = @UK OR ${SK('q.ReferSaleName')} = @UK)
    ORDER BY ISNULL(f.NextFollowDate, q.DueDate), q.QNNo;
    SELECT TOP (50) g.ClassNo, co.CourseName, g.CustomerId, g.Amount,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23)
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    WHERE @User IS NOT NULL AND ${SK('g.ReferSaleName')} = @UK AND c.Status <> 'CANCEL'
    ORDER BY c.StartDate DESC;

    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT Kind, WhenDate = CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      SELECT TOP (80) Kind = 'QUOTE', WhenDate = x.WhenDate, Title = x.QNNo, Who = x.CustomerName, Ref = x.Why, Sale = x.ControlBy
      FROM (
        SELECT q.QNNo, q.CustomerName, q.ControlBy, q.SubmitDate,
               Lv = CASE WHEN DATEDIFF(DAY, q.SubmitDate, @today) >= 30 THEN 30
                         WHEN DATEDIFF(DAY, q.SubmitDate, @today) >= 14 THEN 14
                         WHEN DATEDIFF(DAY, q.SubmitDate, @today) >= 7 THEN 7 ELSE 0 END,
               LastContact = (SELECT MAX(ContactDate) FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = q.QNNo),
               NextDue = (SELECT MIN(NextFollowDate) FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = q.QNNo AND NextFollowDate <= @today)
        FROM dbo.Qt_Quotation q
        WHERE q.QStatus IN ('WAIT_PO','PARTIAL_PO') AND q.SubmitDate IS NOT NULL
          AND (@User IS NULL OR ${SK('q.ControlBy')} = @UK OR ${SK('q.ReferSaleName')} = @UK)
      ) s
      CROSS APPLY (SELECT QNNo = s.QNNo, CustomerName = s.CustomerName, ControlBy = s.ControlBy,
                          WhenDate = COALESCE(s.NextDue, DATEADD(DAY, s.Lv, s.SubmitDate)),
                          Why = CASE WHEN s.NextDue IS NOT NULL THEN N'ถึงวันนัดติดตาม'
                                     WHEN s.Lv > 0 AND (s.LastContact IS NULL OR s.LastContact < DATEADD(DAY, s.Lv, s.SubmitDate))
                                     THEN N'ครบ ' + CONVERT(NVARCHAR(10), s.Lv) + N' วัน ยังไม่ติดตาม' END) x
      WHERE x.Why IS NOT NULL
      ORDER BY x.WhenDate
    ) qdue
    UNION ALL
    /* ราคาใกล้หมดอายุ (7 วัน) หรือหมดอายุไม่เกิน 30 วัน แต่ยังไม่ได้ PO : วันยืนราคา = Due Date หรือวันส่ง + 30 วัน */
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      SELECT TOP (80) Kind = 'QUOTE', WhenDate = v.ValidTo, Title = q.QNNo, Who = q.CustomerName,
             Ref = CASE WHEN v.ValidTo < @today THEN N'ราคาหมดอายุแล้ว ยังไม่ได้ PO'
                        ELSE N'ราคาจะหมดอายุใน ' + CONVERT(NVARCHAR(10), DATEDIFF(DAY, @today, v.ValidTo)) + N' วัน' END,
             Sale = q.ControlBy
      FROM dbo.Qt_Quotation q
      CROSS APPLY (SELECT ValidTo = COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate))) v
      WHERE q.QStatus IN ('WAIT_PO','PARTIAL_PO') AND v.ValidTo BETWEEN DATEADD(DAY, -30, @today) AND DATEADD(DAY, 7, @today)
        AND (@User IS NULL OR ${SK('q.ControlBy')} = @UK OR ${SK('q.ReferSaleName')} = @UK)
      ORDER BY v.ValidTo
    ) vdue
    UNION ALL
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      SELECT TOP (80) Kind = 'RECALL', WhenDate = l.DueDate, Title = l.CalID, Who = l.EndUserName, Ref = N'เลยกำหนดสอบเทียบ', Sale = l.SaleName
      FROM dbo.v_Rc_RecallList l
      WHERE l.RecallStatus IN ('OPEN','OVERDUE') AND l.DueDate < @today
        AND (@User IS NULL OR ${SK('l.SaleName')} = @UK)
      ORDER BY l.DueDate
    ) rdue
    UNION ALL
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      SELECT TOP (40) Kind = 'CONTRACT', WhenDate = s.NextQuote, Title = s.Title, Who = p.AccountName,
             Ref = CASE WHEN s.NextQuote < @today THEN N'เลยรอบออกใบ' ELSE N'ใกล้ถึงรอบออกใบ' END, Sale = sp.SaleName
      FROM dbo.Cus_ServiceContract s
      JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerNo
      LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
      WHERE s.IsActive = 1 AND s.NextQuote IS NOT NULL AND s.NextQuote <= DATEADD(DAY, 30, @today)
        AND (@User IS NULL OR ${SK('sp.SaleName')} = @UK)
      ORDER BY s.NextQuote
    ) cdue
    UNION ALL
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      /* ใบเกินกำหนด (v_Ac_OpenInvoice ตามเครดิตเทอม) : ลูกค้านัดจ่ายแล้วซ่อนไว้จนถึงวันนัด */
      SELECT TOP (80) Kind = 'INVOICE', WhenDate = x.ExpectDate, Title = x.InvoiceNo, Who = x.CustomerName,
             Ref = CASE WHEN x.PromiseDate IS NOT NULL
                        THEN CASE WHEN x.PromiseDate < @today THEN N'เลยวันนัดจ่าย ' + CONVERT(NVARCHAR(10), x.PromiseDate, 103) ELSE N'ถึงวันนัดจ่ายวันนี้' END
                             + N' · เกินกำหนด ' + CONVERT(NVARCHAR(10), x.DaysOver) + N' วัน'
                        ELSE N'เกินกำหนด ' + CONVERT(NVARCHAR(10), x.DaysOver) + N' วัน'
                             + CASE WHEN x.LastContact IS NULL THEN N' · ยังไม่เคยทวง' ELSE N' · ทวงล่าสุด ' + CONVERT(NVARCHAR(10), x.LastContact, 103) END END,
             Sale = x.SaleName
      FROM dbo.v_Ac_OpenInvoice x
      WHERE x.IsOver = 1 AND (x.PromiseDate IS NULL OR x.PromiseDate <= @today)
        AND (@User IS NULL OR ${SK('x.SaleName')} = @UK OR ${SK('x.OwnerSale')} = @UK)
      ORDER BY x.ExpectDate, x.InvoiceNo
    ) idue
    UNION ALL
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      /* งานซ่อมที่ Sale ต้องคุยกับลูกค้า : รออนุมัติราคา หรือซ่อมเสร็จแล้วยังไม่ส่งคืน เกินเกณฑ์ใน Qt_RepairSetting */
      SELECT TOP (40) Kind = 'REPAIR', WhenDate = CAST(j.StageSince AS DATE), Title = j.QNNo, Who = j.CustomerName,
             Ref = CASE j.Stage WHEN 'QUOTE' THEN N'ลูกค้ายังไม่อนุมัติราคาซ่อม ' ELSE N'ซ่อมเสร็จแล้วยังไม่ส่งคืน ' END
                   + CONVERT(NVARCHAR(10), j.StageDays) + N' วัน',
             Sale = j.ControlBy
      FROM dbo.v_Qt_RepairJob j
      WHERE j.Stage IN ('QUOTE','DONE') AND j.IsLate = 1
        AND (@User IS NULL OR ${SK('j.ControlBy')} = @UK OR ${SK('j.ReferSaleName')} = @UK)
      ORDER BY j.StageSince
    ) pdue
    UNION ALL
    SELECT Kind, CONVERT(CHAR(10), WhenDate, 23), Title, Who, Ref, Sale FROM (
      /* ของเข้าแล้วสำหรับลูกค้าที่ส่ง PO รอ (v_Pd_SalesDemand ใน Procurement_Workflow.sql) : รับเข้าภายใน 14 วัน และพร้อมขายพอ */
      SELECT TOP (40) Kind = 'STOCK', WhenDate = g.LastIn, Title = d.QNNo, Who = d.CustomerName,
             Ref = N'สินค้า ' + d.Sku + N' เข้าแล้ว ' + CONVERT(NVARCHAR(10), g.LastIn, 103)
                   + N' · พร้อมขาย ' + CONVERT(NVARCHAR(20), CAST(p.Available AS DECIMAL(12,0))) + N' ลูกค้ารอ '
                   + CONVERT(NVARCHAR(20), CAST(d.Qty AS DECIMAL(12,0))) + N' ส่งของและออก Invoice ได้',
             Sale = d.ControlBy
      FROM dbo.v_Pd_SalesDemand d
      JOIN dbo.Pd_Product p ON p.ProductId = d.ProductId
      CROSS APPLY (SELECT LastIn = MAX(r.ReceiptDate) FROM dbo.Pd_PoReceiptLine rl
                   JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId WHERE rl.ProductId = d.ProductId) g
      WHERE g.LastIn >= DATEADD(DAY, -14, @today) AND p.Available >= d.Qty
        AND (@User IS NULL OR ${SK('d.ControlBy')} = @UK OR ${SK('d.ReferSaleName')} = @UK)
      ORDER BY g.LastIn DESC
    ) sdue;
  `);
  const due = (q.recordsets[2] || []).map(r => ({
    kind: t(r.Kind), when: d(r.WhenDate), title: t(r.Title), who: t(r.Who), why: t(r.Ref), sale: t(r.Sale),
  })).sort((a, b) => String(a.when).localeCompare(String(b.when)));
  res.json({
    user,
    rows: q.recordsets[0].map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), type: t(r.QuotationType),
      st: t(r.QStatus), stText: t(r.StatusText), sale: t(r.ControlBy), refer: t(r.ReferSaleName),
      mine: t(r.Mine), due: d(r.Due), amount: n(r.QuoPrice), next: d(r.NextFollow),
      valid: d(r.ValidTo), validEst: !!r.ValidEst,
    })),
    training: q.recordsets[1].map(r => ({
      classNo: t(r.ClassNo), course: t(r.CourseName), cid: t(r.CustomerId),
      amount: Math.round(n(r.Amount) * 100) / 100, start: d(r.StartDate),
    })),
    due,
  });
}));

/* ลูกค้าพร้อมหนี้ เครื่องเลยกำหนด และคะแนนสุขภาพ (@Me = null คือทุกคน) : ใช้ทั้งหน้าลูกค้า 360 และหน้าแรก crm */
async function custRows(me) {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
    SET NOCOUNT ON;
    SELECT p.CustomerNo, p.AccountName, p.Phone, p.PartyType, p.CreditDays, p.CreditLimit,
           Quotes = ISNULL(g.n, 0), OpenAmt = ISNULL(g.amt, 0), SaleG2 = g2.SaleName, SaleG1 = g1.SaleName,
           OpenAr = ISNULL(ar.OpenAmt, 0), OverAr = ISNULL(ar.OverAmt, 0), LateRecall = ISNULL(rc.Late, 0)
    FROM dbo.Cus_Party p
    LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
    LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
    LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
    LEFT JOIN (
      SELECT CustomerID, n = COUNT(*), amt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END)
      FROM dbo.Qt_Quotation GROUP BY CustomerID
    ) g ON g.CustomerID = p.CustomerNo
    LEFT JOIN (
      SELECT CustomerID, OpenAmt = SUM(Amount), OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END)
      FROM dbo.v_Ac_OpenInvoice GROUP BY CustomerID
    ) ar ON ar.CustomerID = p.CustomerNo
    LEFT JOIN (
      SELECT e.CustomerID, Late = SUM(CASE WHEN t.RecallStatus IN ('OPEN','OVERDUE') AND t.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END)
      FROM dbo.Rc_RecallTask t
      JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
      GROUP BY e.CustomerID
    ) rc ON rc.CustomerID = p.CustomerNo
    WHERE p.IsActive = 1 AND ${mine('p.CustomerNo')}
    ORDER BY p.AccountName;
  `);
  return q.recordset.map(r => {
      const openAr = Math.round(n(r.OpenAr) * 100) / 100;
      const overAr = Math.round(n(r.OverAr) * 100) / 100;
      const late = n(r.LateRecall);
      const limit = r.CreditLimit == null ? null : n(r.CreditLimit);
      const health = scoreOf({ quotes: n(r.Quotes), openAr, overAr, late, limit });
      return {
        cid: t(r.CustomerNo), name: t(r.AccountName), phone: t(r.Phone), type: t(r.PartyType),
        term: r.CreditDays == null ? null : n(r.CreditDays), quotes: n(r.Quotes), openAmt: Math.round(n(r.OpenAmt) * 100) / 100,
        saleG1: t(r.SaleG1), saleG2: t(r.SaleG2), openAr, overAr, late, limit, score: health.score, segment: health.segment,
      };
    });
}

router.get('/customers', wrap(async (req, res) => {
  const sc = scopeOf(req);
  res.json({ seeAll: sc.seeAll, sale: sc.sale, rows: await custRows(sc.me) });
}));

/* ---------------------------------------------------------------------
   GET /api/crm/board?sale=   หน้าแรกโมดูล crm : ลูกค้า ไปป์ไลน์ งานค้าง และสรุปราย Sale
   Sale เห็นเฉพาะของตัวเอง ผู้จัดการ / บัญชี / ผู้ดูแล เลือก Sale ได้ (ไม่เลือก = ทุกคน)
   --------------------------------------------------------------------- */
const STALE_DAYS = 30;
router.get('/board', wrap(async (req, res) => {
  const sc = scopeOf(req);
  const pick = sc.seeAll ? str(req.query.sale, 100) : null;
  const me = sc.seeAll ? (pick ? saleKey(pick) : null) : sc.me;
  const [cust, q] = await Promise.all([custRows(me), (await pool()).request()
    .input('Me', sql.NVarChar(100), me).input('Stale', sql.Int, STALE_DAYS).query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT AsOf = CONVERT(CHAR(10), @today, 23);
    SELECT K = ${SK('Owner')}, n = COUNT(*), Val = SUM(ISNULL(ExpectedValue, 0)), W = SUM(ISNULL(Weighted, 0)),
           Stale = SUM(CASE WHEN ISNULL(UpdatedAt, CreatedAt) < DATEADD(DAY, -@Stale, @today) THEN 1 ELSE 0 END)
    FROM dbo.v_Crm_Pipeline
    WHERE IsClosed = 0 AND (@Me IS NULL OR ${SK('Owner')} = @Me)
    GROUP BY ${SK('Owner')};
    SELECT K = ${SK('ControlBy')}, n = COUNT(*), Amt = SUM(ISNULL(QuoPrice, 0))
    FROM dbo.Qt_Quotation
    WHERE QStatus IN ('WAIT_PO','PARTIAL_PO') AND ${MYQ('')}
    GROUP BY ${SK('ControlBy')};
    SELECT Late = ISNULL(SUM(CASE WHEN t.DueDate < @today THEN 1 ELSE 0 END), 0),
           Soon = ISNULL(SUM(CASE WHEN t.DueDate >= @today AND t.DueDate < DATEADD(DAY, 30, @today) THEN 1 ELSE 0 END), 0)
    FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    WHERE t.RecallStatus IN ('OPEN','OVERDUE') AND ${mine('e.CustomerID')};
    SELECT n = COUNT(*) FROM dbo.Kpi_Complaint WHERE Status IN ('OPEN','INVEST') AND ${mine('CustomerID')};
    SELECT Late = ISNULL(SUM(CASE WHEN NextQuote < @today THEN 1 ELSE 0 END), 0), Soon = ISNULL(SUM(CASE WHEN NextQuote >= @today THEN 1 ELSE 0 END), 0)
    FROM dbo.Cus_ServiceContract WHERE IsActive = 1 AND NextQuote <= DATEADD(DAY, 30, @today) AND ${mine('CustomerNo')};
    SELECT n = COUNT(*), Amt = ISNULL(SUM(CommAmount), 0) FROM dbo.Cus_Commission c JOIN dbo.Cus_Party u ON u.PartyID = c.EndUserID
    WHERE c.Status IN ('PENDING','APPROVED') AND ${mine('u.CustomerNo')};
    SELECT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 AND NULLIF(SaleName, N'') IS NOT NULL ORDER BY SaleName;
  `)]);
  const [[h], deals, waits, [rc], [cmp], [ctr], [comm], sales] = q.recordsets;
  const r2 = v => Math.round(n(v) * 100) / 100;
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  /* ราย Sale : ลูกค้าที่ดูแล = เป็นผู้ดูแลกลุ่ม 1 หรือกลุ่ม 2 */
  const by = new Map();
  const row = k => by.get(k) || by.set(k, { sale: '', key: k, cust: 0, care: 0, overAr: 0, deals: 0, weighted: 0, stale: 0, wait: 0, waitAmt: 0 }).get(k);
  for (const s of sales) { const o = row(saleKey(s.SaleName)); o.sale = o.sale || t(s.SaleName); }
  for (const c of cust) {
    for (const k of new Set([saleKey(c.saleG1), saleKey(c.saleG2)].filter(Boolean))) {
      const o = row(k); o.cust++; if (c.segment === 'ต้องดูแล') o.care++; o.overAr += c.overAr;
    }
  }
  for (const d of deals) { const o = row(t(d.K) || ''); o.deals += n(d.n); o.weighted += n(d.W); o.stale += n(d.Stale); }
  for (const w of waits) { const o = row(t(w.K) || ''); o.wait += n(w.n); o.waitAmt += n(w.Amt); }
  const bySale = [...by.values()]
    .filter(o => (me ? o.key === me : true) && (o.cust || o.deals || o.wait))
    .map(o => ({ ...o, sale: o.sale || (o.key ? o.key : '(ไม่ระบุ)'), overAr: r2(o.overAr), weighted: r2(o.weighted), waitAmt: r2(o.waitAmt) }));
  const care = cust.filter(c => c.segment === 'ต้องดูแล' || c.overAr > 0)
    .sort((a, b) => a.score - b.score || b.overAr - a.overAr).slice(0, 10);
  res.json({
    asof: h.AsOf, seeAll: sc.seeAll, sale: sc.seeAll ? (pick || '') : sc.sale, staleDays: STALE_DAYS,
    sales: sc.seeAll ? sales.map(s => t(s.SaleName)) : [],
    customers: {
      n: cust.length, care: cust.filter(c => c.segment === 'ต้องดูแล').length,
      openAr: r2(sum(cust, c => c.openAr)), overAr: r2(sum(cust, c => c.overAr)), overArN: cust.filter(c => c.overAr > 0).length,
    },
    pipeline: { n: sum(deals, d => n(d.n)), value: r2(sum(deals, d => n(d.Val))), weighted: r2(sum(deals, d => n(d.W))), stale: sum(deals, d => n(d.Stale)) },
    wait: { n: sum(waits, w => n(w.n)), amount: r2(sum(waits, w => n(w.Amt))) },
    recall: { late: n(rc.Late), soon: n(rc.Soon) },
    complaints: n(cmp.n),
    contracts: { late: n(ctr.Late), soon: n(ctr.Soon) },
    commission: sc.seeAll ? { n: n(comm.n), amount: r2(comm.Amt) } : null,
    bySale,
    care: care.map(c => ({ cid: c.cid, name: c.name, score: c.score, segment: c.segment, overAr: c.overAr, openAr: c.openAr, late: c.late, sale: c.saleG1 || c.saleG2 || '' })),
  });
}));

function scoreOf(x) {
  let score = 100;
  if (x.overAr > 0) score -= 30;
  if (x.limit != null && x.openAr > x.limit) score -= 25;
  if (x.late > 0) score -= Math.min(20, x.late);
  if (x.quotes > 5) score -= 10;
  score = Math.max(0, score);
  const segment = x.quotes === 0 && x.openAr === 0 && x.late === 0 ? 'ยังเงียบ'
    : score < 60 ? 'ต้องดูแล' : x.quotes > 0 ? 'มีงานเปิด' : 'ใช้งาน';
  return { score, segment };
}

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

/* โอนผู้ดูแลที่มีอยู่แล้ว กลุ่ม 1 ย้ายงาน recall ที่เปิดอยู่ด้วย กลุ่ม 2 ย้ายในตารางกลุ่ม */
router.post('/transfer', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const saleId = num(req.body.saleId, 'ผู้ดูแล', 1);
  if (saleId == null) bad('กรุณาเลือกผู้ดูแล');
  const group = str(req.body.group, 2) || 'G2';
  if (group !== 'G1' && group !== 'G2') bad('กลุ่มไม่ถูกต้อง');
  const db = await pool();
  const party = (await db.request().input('C', sql.VarChar(20), cid).input('G', sql.Char(2), group)
    .query(`SELECT p.PartyID, SaleID = CASE WHEN @G = 'G1' THEN p.SaleID ELSE g.SaleID END
            FROM dbo.Cus_Party p
            LEFT JOIN dbo.Cus_GroupSale g ON g.PartyID = p.PartyID AND g.GroupCode = 'G2'
            WHERE p.CustomerNo = @C`)).recordset[0];
  if (!party) bad('ไม่พบลูกค้า');
  if (party.SaleID == null) bad(group === 'G1' ? 'ลูกค้านี้ยังไม่มีผู้ดูแลกลุ่ม 1' : 'ลูกค้านี้ยังไม่มีผู้ดูแลกลุ่ม 2');
  if (n(party.SaleID) === saleId) bad('เลือกผู้ดูแลคนใหม่');
  const dest = (await db.request().input('Id', sql.Int, saleId).input('G', sql.Char(2), group).query(`
    SELECT p.SaleID FROM dbo.Kpi_SalesPerson p
    JOIN dbo.Kpi_SalesPersonGroup g ON g.SaleName = p.SaleName AND g.GroupCode = @G AND g.ValidTo IS NULL
    WHERE p.IsActive = 1 AND p.SaleID = @Id`)).recordset[0];
  if (!dest) bad(group === 'G1' ? 'ไม่ใช่ผู้ดูแลกลุ่ม 1' : 'ไม่ใช่ผู้ดูแลกลุ่ม 2');
  const moved = await db.request()
    .input('GroupCode', sql.Char(2), group)
    .input('FromSaleID', sql.Int, party.SaleID)
    .input('ToSaleID', sql.Int, saleId)
    .input('PartyIDs', sql.NVarChar(sql.MAX), String(party.PartyID))
    .input('ReasonCode', sql.VarChar(10), 'REQUEST')
    .input('Note', sql.NVarChar(300), str(req.body.note, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_TransferSaleGroup');
  const id = moved.recordset && moved.recordset[0] ? n(moved.recordset[0].TransferID) : null;
  res.json({ ok: true, id });
}));

const CUST_STATUS = ['PROSPECT', 'ACTIVE', 'LOST'];
router.post('/customer-status', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const status = str(req.body.status, 10);
  if (!CUST_STATUS.includes(status)) bad('สถานะไม่ถูกต้อง');
  const reason = str(req.body.reason, 20);
  if (status === 'LOST' && !reason) bad('ตั้งเสียลูกค้าต้องระบุเหตุผล');
  await assertMine(req, cid);
  const party = (await (await pool()).request().input('C', sql.VarChar(20), cid)
    .query('SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
  if (!party) bad('ไม่พบลูกค้า');
  await (await pool()).request()
    .input('PartyID', sql.Int, party.PartyID)
    .input('Status', sql.VarChar(10), status)
    .input('ReasonCode', sql.VarChar(20), reason)
    .input('Competitor', sql.NVarChar(150), str(req.body.competitor, 150))
    .input('Note', sql.NVarChar(300), str(req.body.note, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SetStatus');
  res.json({ ok: true });
}));

router.get('/customer', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20);
  if (!cid) { res.status(400).json({ ok: false, error: 'ไม่ระบุลูกค้า' }); return; }
  await assertMine(req, cid);
  const q = await (await pool()).request().input('Cid', sql.VarChar(20), cid).query(`
    SET NOCOUNT ON;
    SELECT p.CustomerNo, p.AccountName, p.Phone, p.Email, p.PartyType, p.CreditTerm, p.CreditDays, p.CreditLimit,
           SaleG1 = g1.SaleName, SaleG1Id = p.SaleID, SaleG2 = g2.SaleName, SaleG2Id = gs.SaleID,
           p.CustomerStatus, p.StatusReasonCode,
           OpenAr = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE CustomerID = @Cid),
           OverAr = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE CustomerID = @Cid AND IsOver = 1),
           LateRecall = (SELECT COUNT(*) FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
                         WHERE e.CustomerID = @Cid AND t.RecallStatus IN ('OPEN','OVERDUE') AND t.DueDate < CAST(GETDATE() AS DATE)),
           /* หนี้ของรหัสเดิมที่ "คงไว้" ตอนเปลี่ยนนิติบุคคล (ทวงในชื่อเดิม แต่นับความเสี่ยงของรหัสนี้) */
           PrevAr = (SELECT ISNULL(SUM(o.Amount), 0) FROM dbo.v_Ac_OpenInvoice o
                     WHERE o.CustomerID IN (SELECT FromNo FROM dbo.Cus_Succession WHERE IntoNo = @Cid AND DebtMode = 'KEEP')),
           SucceededBy = (SELECT IntoNo FROM dbo.Cus_Succession WHERE FromNo = @Cid)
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
    SELECT TOP (40) x.FullName, x.Position, co.CourseName, c.ClassNo,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23), x.Score, x.CertNo,
           Expire = CONVERT(CHAR(10), x.CertExpireDate, 23), st.CertStatus
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.v_Tr_CertStatus st ON st.AttendeeId = x.AttendeeId
    WHERE g.CustomerId = @Cid AND c.Status <> 'CANCEL'
    ORDER BY c.StartDate DESC, x.AttendeeId;
    SELECT i.Section, i.LabelTH, r.Note
    FROM dbo.Cus_Request r
    JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID
    JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
    WHERE p.CustomerNo = @Cid AND r.UnitID IS NULL AND r.Mode = 'Y'
    ORDER BY i.Section, i.SortNo;
    SELECT TOP (8) l.CalID, Due = CONVERT(CHAR(10), l.DueDate, 23), l.Description, l.RecallStatus
    FROM dbo.v_Rc_RecallList l
    WHERE l.CustomerID = @Cid AND l.RecallStatus IN ('OPEN','OVERDUE') AND l.DueDate < CAST(GETDATE() AS DATE)
    ORDER BY l.DueDate;
    SELECT TOP (1) SurveyDate = CONVERT(CHAR(10), SurveyDate, 23), ScoreOverall, Comment
    FROM dbo.Kpi_CsatSurvey WHERE CustomerID = @Cid ORDER BY SurveyID DESC;
    SELECT TOP (8) c.ComplaintID, c.Status, g.CategoryText, c.Description
    FROM dbo.Kpi_Complaint c
    JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode
    WHERE c.CustomerID = @Cid AND c.Status IN ('OPEN','INVEST')
    ORDER BY c.ComplaintID DESC;
    SELECT a.CustomerNo, a.AccountName, l.NotifyVia
    FROM dbo.Cus_AgentLink l
    JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
    JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
    WHERE u.CustomerNo = @Cid AND l.EndDate IS NULL;
    SELECT TOP (30) j.QNNo, j.Subject, j.Stage, j.Model, j.SerialNo, j.CalID, j.Tech, j.QuoPrice,
           Received = CONVERT(CHAR(10), j.ReceivedDate, 23), Back = CONVERT(CHAR(10), j.BackDate, 23), j.TatDays,
           j.RepeatOf, j.IsLate, j.IsOpen
    FROM dbo.v_Qt_RepairJob j
    WHERE j.CustomerID = @Cid
    ORDER BY j.InquiryDate DESC, j.QNNo DESC;
    SELECT s.FromNo, FromName = f.AccountName, s.IntoNo, IntoName = i.AccountName, Eff = CONVERT(CHAR(10), s.EffectiveDate, 23), s.Reason, s.DebtMode,
           Dir = CASE WHEN s.FromNo = @Cid THEN 'OUT' ELSE 'IN' END
    FROM dbo.Cus_Succession s
    LEFT JOIN dbo.Cus_Party f ON f.CustomerNo = s.FromNo LEFT JOIN dbo.Cus_Party i ON i.CustomerNo = s.IntoNo
    WHERE s.FromNo = @Cid OR s.IntoNo = @Cid ORDER BY s.SuccID;
    SELECT TOP (30) o.InvoiceNo, o.Biz, InvoiceDate = CONVERT(CHAR(10), o.InvoiceDate, 23), o.CustomerID, o.OrigCustomerID, o.CustomerName, o.Amount, o.IsOver
    FROM dbo.v_Ac_OpenInvoice o
    WHERE o.CustomerID IN (SELECT FromNo FROM dbo.Cus_Succession WHERE IntoNo = @Cid AND DebtMode = 'KEEP')
       OR (o.CustomerID = @Cid AND o.OrigCustomerID <> @Cid)
    ORDER BY o.InvoiceDate;
  `);
  const p = q.recordsets[0][0];
  res.json({
    customer: p ? {
      cid: t(p.CustomerNo), name: t(p.AccountName), phone: t(p.Phone), email: t(p.Email), type: t(p.PartyType),
      term: t(p.CreditTerm), days: p.CreditDays == null ? null : n(p.CreditDays), limit: p.CreditLimit == null ? null : n(p.CreditLimit),
      saleG1: t(p.SaleG1), saleG1Id: p.SaleG1Id == null ? null : n(p.SaleG1Id),
      saleG2: t(p.SaleG2), saleG2Id: p.SaleG2Id == null ? null : n(p.SaleG2Id),
      status: t(p.CustomerStatus), reason: t(p.StatusReasonCode),
      openAr: Math.round(n(p.OpenAr) * 100) / 100, overAr: Math.round(n(p.OverAr) * 100) / 100, late: n(p.LateRecall),
      prevAr: Math.round(n(p.PrevAr) * 100) / 100, succeededBy: t(p.SucceededBy),
      ...scoreOf({ quotes: q.recordsets[1].length, openAr: n(p.OpenAr), overAr: n(p.OverAr), late: n(p.LateRecall), limit: p.CreditLimit == null ? null : n(p.CreditLimit) }),
    } : { cid, name: cid },
    quotes: q.recordsets[1].map(r => ({ no: t(r.QNNo), type: t(r.QuotationType), st: t(r.QStatus), amount: n(r.QuoPrice), due: d(r.Due), sale: t(r.ControlBy), refer: t(r.ReferSaleName) })),
    invoices: q.recordsets[2].map(r => ({ no: t(r.InvoiceNo), date: d(r.InvoiceDate), amount: Math.round(n(r.Amount) * 100) / 100, paid: n(r.Paid), items: n(r.Items) })),
    contacts: q.recordsets[3].map(r => ({ name: t(r.ContactName), position: t(r.Position), phone: t(r.Phone), email: t(r.Email) })),
    products: q.recordsets[4].map(r => ({ no: t(r.InvoiceNo), date: d(r.InvoiceDate), sku: t(r.Sku), name: t(r.ProductName), qty: n(r.Qty), amount: Math.round(n(r.Amount) * 100) / 100 })),
    training: q.recordsets[5].map(r => ({
      name: t(r.FullName), position: t(r.Position), course: t(r.CourseName), classNo: t(r.ClassNo), start: d(r.StartDate),
      score: r.Score == null ? null : n(r.Score), cert: t(r.CertNo), expire: d(r.Expire), certStatus: t(r.CertStatus),
    })),
    requests: (q.recordsets[6] || []).map(r => ({ section: t(r.Section), label: t(r.LabelTH), note: t(r.Note) || '' })),
    instruments: (q.recordsets[7] || []).map(r => ({ calid: t(r.CalID), due: d(r.Due), desc: t(r.Description), st: t(r.RecallStatus) })),
    csat: q.recordsets[8][0] ? { date: d(q.recordsets[8][0].SurveyDate), score: n(q.recordsets[8][0].ScoreOverall), comment: t(q.recordsets[8][0].Comment) || '' } : null,
    complaints: (q.recordsets[9] || []).map(r => ({ id: n(r.ComplaintID), status: t(r.Status), category: t(r.CategoryText), text: t(r.Description) })),
    agents: (q.recordsets[10] || []).map(r => ({ no: t(r.CustomerNo), name: t(r.AccountName), via: t(r.NotifyVia) })),
    repairs: (q.recordsets[11] || []).map(r => ({
      no: t(r.QNNo), subject: t(r.Subject), stage: t(r.Stage), model: t(r.Model), serial: t(r.SerialNo), calid: t(r.CalID),
      tech: t(r.Tech), amount: n(r.QuoPrice), received: d(r.Received), back: d(r.Back), tat: r.TatDays == null ? null : n(r.TatDays),
      repeatOf: t(r.RepeatOf), late: !!r.IsLate, open: !!r.IsOpen,
    })),
    succession: (q.recordsets[12] || []).map(r => ({ dir: t(r.Dir), from: t(r.FromNo), fromName: t(r.FromName), into: t(r.IntoNo), intoName: t(r.IntoName),
      eff: d(r.Eff), reason: t(r.Reason), debt: t(r.DebtMode) })),
    /* ใบค้างของรหัสเดิม : คงไว้ที่รหัสเดิม (KEEP) หรือโอนมาที่รหัสนี้ (TRANSFER) */
    prevInvoices: (q.recordsets[13] || []).map(r => ({ no: t(r.InvoiceNo), biz: t(r.Biz), date: d(r.InvoiceDate), cid: t(r.OrigCustomerID),
      name: t(r.CustomerName), amount: Math.round(n(r.Amount) * 100) / 100, over: !!r.IsOver, transferred: t(r.CustomerID) === cid })),
  });
}));

router.get('/kpi', wrap(async (req, res) => {
  const sc = scopeOf(req);
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).query(`
    SET NOCOUNT ON;
    SELECT BizGroup, n = COUNT(*), amt = SUM(OpenValue), currentN = SUM(CASE WHEN IsCurrent = 1 THEN 1 ELSE 0 END)
    FROM dbo.v_Kpi_Pipeline
    WHERE @Me IS NULL OR ${SK('SaleName')} = @Me
    GROUP BY BizGroup;
    SELECT TOP (80) QNNo, SaleName, BizGroup, CustomerID, SubmitDate = CONVERT(CHAR(10), SubmitDate, 23), OpenValue, AgeDays, IsCurrent
    FROM dbo.v_Kpi_Pipeline
    WHERE @Me IS NULL OR ${SK('SaleName')} = @Me
    ORDER BY AgeDays DESC;
  `);
  res.json({
    seeAll: sc.seeAll, sale: sc.sale,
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
    const db = await pool();
    const r = await db.request()
      .input('From', sql.Date, from)
      .input('To', sql.Date, to)
      .execute('dbo.sp_Kpi_Scorecard');
    const def = await db.request().query(`SELECT KpiCode, Formula FROM dbo.Kpi_Definition WHERE IsActive = 1`);
    const sc = scopeOf(req);
    const own = x => sc.seeAll || saleKey(x.SaleName) === sc.me;
    res.json({
      allowed: true, from, to,
      seeAll: sc.seeAll,
      defs: def.recordset.map(x => ({ code: t(x.KpiCode), formula: t(x.Formula) })),
      lines: (r.recordsets[0] || []).filter(own).map(x => ({
        sale: t(x.SaleName), group: t(x.GroupCode), code: t(x.KpiCode), name: t(x.KpiName),
        cat: t(x.Category), unit: t(x.Unit), dir: t(x.Direction), sort: n(x.SortNo),
        target: x.TargetValue == null ? null : n(x.TargetValue), weight: x.Weight == null ? null : n(x.Weight),
        actual: x.ActualValue == null ? null : n(x.ActualValue), score: x.Score == null ? null : n(x.Score),
        num: x.Numerator == null ? null : n(x.Numerator), den: x.Denominator == null ? null : n(x.Denominator),
      })),
      people: (r.recordsets[1] || []).filter(own).map(x => ({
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
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    SELECT c.ContractId, c.CustomerNo, p.AccountName, c.Title,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23), EndDate = CONVERT(CHAR(10), c.EndDate, 23),
           c.Amount, NextQuote = CONVERT(CHAR(10), c.NextQuote, 23), c.Note, c.IsActive
    FROM dbo.Cus_ServiceContract c
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo
    WHERE ${mine('c.CustomerNo')}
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
  await assertMine(req, cid);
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
  const own = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerNo FROM dbo.Cus_ServiceContract WHERE ContractId = @Id')).recordset[0];
  await assertMine(req, own && own.CustomerNo);
  await (await pool()).request()
    .input('ContractId', sql.Int, id)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_EndContract');
  res.json({ ok: true });
}));

router.get('/requests', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  await assertMine(req, cid);
  const q = await (await pool()).request().input('C', sql.VarChar(20), cid).query(`
    SET NOCOUNT ON;
    SELECT i.ReqCode, i.Section, i.LabelTH, i.SortNo, OnFlag = CASE WHEN r.ReqCode IS NULL THEN 0 ELSE 1 END, r.Note
    FROM dbo.Cus_RequestItem i
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = @C
    LEFT JOIN dbo.Cus_Request r ON r.PartyID = p.PartyID AND r.UnitID IS NULL AND r.ReqCode = i.ReqCode AND r.Mode = 'Y'
    ORDER BY i.Section, i.SortNo, i.ReqCode`);
  res.json({
    cid,
    rows: q.recordset.map(r => ({ code: t(r.ReqCode), section: t(r.Section), label: t(r.LabelTH), on: n(r.OnFlag) === 1, note: t(r.Note) || '' })),
  });
}));
router.post('/requests', wrap(async (req, res) => {
  const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
  const items = Array.isArray(req.body.items) ? req.body.items : bad('รายการคำขอไม่ถูกต้อง');
  if (items.length > 200) bad('รายการคำขอมากเกินไป');
  await assertMine(req, cid);
  const clean = items.filter(x => x && x.on !== false && x.code).map(x => ({ code: String(x.code).slice(0, 30), note: x.note ? String(x.note).slice(0, 500) : '' }));
  await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cid)
    .input('Items', sql.NVarChar(sql.MAX), JSON.stringify(clean))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveRequests');
  res.json({ ok: true, n: clean.length });
}));

router.get('/commission', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) c.CommID, AgentNo = a.CustomerNo, AgentName = a.AccountName, a.PartyType,
           EndUserNo = u.CustomerNo, EndUserName = u.AccountName, c.DocNo,
           DocDate = CONVERT(CHAR(10), c.DocDate, 23), c.BaseAmount, c.CommPct, c.CommAmount, c.WHTAmount, c.Status,
           PaidDate = CONVERT(CHAR(10), c.PaidDate, 23)
    FROM dbo.Cus_Commission c
    JOIN dbo.Cus_Party a ON a.PartyID = c.AgentID
    JOIN dbo.Cus_Party u ON u.PartyID = c.EndUserID
    ORDER BY c.CommID DESC`);
  const round = v => Math.round(n(v) * 100) / 100;
  res.json({
    rows: q.recordset.map(r => ({
      id: n(r.CommID), agentNo: t(r.AgentNo), agent: t(r.AgentName), agentType: t(r.PartyType),
      userNo: t(r.EndUserNo), user: t(r.EndUserName), doc: t(r.DocNo), date: d(r.DocDate),
      base: round(r.BaseAmount), pct: n(r.CommPct), amount: round(r.CommAmount), wht: r.WHTAmount == null ? null : round(r.WHTAmount),
      status: t(r.Status), paid: d(r.PaidDate),
    })),
  });
}));
router.post('/commission', wrap(async (req, res) => {
  const b = req.body || {};
  await (await pool()).request()
    .input('AgentNo', sql.VarChar(20), str(b.agentNo, 20) || bad('กรุณาระบุตัวแทน'))
    .input('EndUserNo', sql.VarChar(20), str(b.userNo, 20) || bad('กรุณาระบุลูกค้าปลายทาง'))
    .input('DocNo', sql.NVarChar(30), str(b.doc, 30) || bad('กรุณาระบุเลขที่เอกสาร'))
    .input('DocDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
    .input('BaseAmount', sql.Decimal(14, 2), num(b.base, 'ฐานคำนวณ', 0))
    .input('CommPct', sql.Decimal(5, 2), num(b.pct, 'เปอร์เซ็นต์', 0, 100))
    .input('WHTAmount', sql.Decimal(14, 2), b.wht === '' || b.wht == null ? null : num(b.wht, 'หัก ณ ที่จ่าย', 0))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveCommission');
  res.json({ ok: true });
}));
router.post('/commission-status', wrap(async (req, res) => {
  const status = str(req.body && req.body.status, 10);
  if (!['APPROVED', 'PAID', 'CANCELLED'].includes(status)) bad('สถานะค่าคอมไม่ถูกต้อง');
  const id = num(req.body.id, 'รายการ', 1);
  if (id == null) bad('กรุณาระบุรายการ');
  await (await pool()).request()
    .input('CommID', sql.Int, id)
    .input('Status', sql.VarChar(10), status)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SetCommissionStatus');
  res.json({ ok: true });
}));

const CSAT_CH = ['EMAIL', 'PHONE', 'PAPER', 'QR', 'VISIT'];
/* ---------------------------------------------------------------------
   GET /api/crm/timeline?cid=&kind=&top=   ประวัติการติดต่อและเหตุการณ์ของลูกค้ารวมเส้นเดียว (ใหม่ไปเก่า)
   อ่านจากตารางที่มีอยู่ : ติดตามใบเสนอราคา สถานะใบ ทบทวนสัญญา อนุมัติ ความไม่ตรงกับสัญญา ติดตาม Recall
   ส่งใบรับรอง ความพึงพอใจ ข้อร้องเรียน โอกาสขาย และการทวงหนี้
   --------------------------------------------------------------------- */
const TL_KINDS = ['FOLLOWUP', 'QUOTE', 'REVIEW', 'APPROVAL', 'DISCREPANCY', 'RECALL', 'CERT', 'CSAT', 'COMPLAINT', 'DEAL', 'COLLECT', 'PROFILE'];
router.get('/timeline', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
  await assertMine(req, cid);
  const kind = str(req.query.kind, 12);
  if (kind && !TL_KINDS.includes(kind)) bad('ชนิดเหตุการณ์ไม่ถูกต้อง');
  const top = Math.min(1000, Math.max(1, num(req.query.top, 'จำนวน', 1, 1000) || 200));
  const q = await (await pool()).request().input('Cid', sql.NVarChar(20), cid).input('Kind', sql.VarChar(12), kind).input('Top', sql.Int, top).query(`
    SELECT TOP (@Top) At = CONVERT(CHAR(16), x.At, 120), x.Kind, x.Ref, x.Title, x.Detail, x.ByName
    FROM (
      SELECT At = CAST(g.ContactDate AS DATETIME2(0)), Kind = 'FOLLOWUP', Ref = g.QNNo,
             Title = N'ติดตามใบเสนอราคา ' + g.Channel + N' · ' + g.ResultCode, Detail = g.Note, ByName = g.CreatedBy
      FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT h.ChangedAt, 'QUOTE', h.QNNo,
             N'สถานะใบ ' + CASE WHEN h.FromStatus IS NULL OR h.FromStatus = h.ToStatus THEN h.ToStatus ELSE h.FromStatus + N' → ' + h.ToStatus END,
             h.Note, h.ChangedBy
      FROM dbo.Qt_StatusHist h JOIN dbo.Qt_Quotation q ON q.QNNo = h.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT r.CreatedAt, 'REVIEW', r.QNNo, N'ทบทวนสัญญาครั้งที่ ' + CONVERT(NVARCHAR(5), r.Attempt) + N' · ' + r.Result, r.Note, r.ReviewedBy
      FROM dbo.Qt_ContractReview r JOIN dbo.Qt_Quotation q ON q.QNNo = r.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT s.DecidedAt, 'APPROVAL', a.QNNo, N'อนุมัติระดับ ' + CONVERT(NVARCHAR(3), s.LevelNo) + N' · ' + s.Decision, s.Note, s.DecidedBy
      FROM dbo.Qt_QuoteApprovalStep s JOIN dbo.Qt_QuoteApproval a ON a.ApprovalId = s.ApprovalId
      JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT CAST(d.FoundDate AS DATETIME2(0)), 'DISCREPANCY', d.QNNo, N'ใบเสนอราคาไม่ตรงกับสัญญา', d.Details, d.CreatedBy
      FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT d.ClosedAt, 'DISCREPANCY', d.QNNo, CASE d.Status WHEN 'RESOLVED' THEN N'ตกลงกับลูกค้าแล้ว' ELSE N'ยกเลิกเรื่องไม่ตรงกับสัญญา' END,
             d.Resolution, d.ClosedBy
      FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo WHERE q.CustomerID = @Cid AND d.ClosedAt IS NOT NULL
      UNION ALL
      SELECT CAST(l.ContactDate AS DATETIME2(0)), 'RECALL', e.CalID, N'ติดตาม Recall ' + l.Channel + N' · ' + l.Result, l.Note, l.ContactBy
      FROM dbo.Rc_ContactLog l JOIN dbo.Rc_RecallTask t ON t.RecallID = l.RecallID
      JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID WHERE e.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.SentDate AS DATETIME2(0)), 'CERT', c.CalID, N'ส่งใบรับรอง ' + c.CertNo + N' ทาง ' + c.Channel,
             CONCAT(c.Recipient, CASE WHEN c.TrackingNo IS NOT NULL THEN N' · ' + c.TrackingNo END,
                    CASE WHEN c.IsVoid = 1 THEN N' · ยกเลิก: ' + c.VoidReason END), c.CreatedBy
      FROM dbo.St_CertDelivery c WHERE c.CustomerID = @Cid
      UNION ALL
      SELECT CAST(s.SurveyDate AS DATETIME2(0)), 'CSAT', s.QNNo, N'ความพึงพอใจ ' + CONVERT(NVARCHAR(2), s.ScoreOverall) + N'/5', s.Comment, s.SaleName
      FROM dbo.Kpi_CsatSurvey s WHERE s.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.ReceivedDate AS DATETIME2(0)), 'COMPLAINT', ISNULL(c.ComplaintNo, c.QNNo), N'ข้อร้องเรียน · ' + g.CategoryText, c.Description, c.SaleName
      FROM dbo.Kpi_Complaint c JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode WHERE c.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.ClosedDate AS DATETIME2(0)), 'COMPLAINT', ISNULL(c.ComplaintNo, c.QNNo), N'ปิดข้อร้องเรียน', c.RootCause, NULL
      FROM dbo.Kpi_Complaint c WHERE c.CustomerID = @Cid AND c.ClosedDate IS NOT NULL
      UNION ALL
      SELECT h.ChangedAt, 'DEAL', o.Title, N'โอกาสขาย ' + ISNULL(h.FromStage + N' → ', N'') + h.ToStage, h.Note, h.ChangedBy
      FROM dbo.Crm_OppHist h JOIN dbo.Crm_Opportunity o ON o.OppID = h.OppID WHERE o.CustomerID = @Cid
      UNION ALL
      SELECT CAST(l.ContactDate AS DATETIME2(0)), 'COLLECT', l.InvoiceNo,
             N'ทวงหนี้ ' + CASE l.Channel WHEN 'PHONE' THEN N'โทรศัพท์' WHEN 'EMAIL' THEN N'อีเมล' WHEN 'LINE' THEN N'LINE' WHEN 'VISIT' THEN N'เข้าพบ' ELSE N'จดหมาย' END
               + N' · ' + CASE l.Result WHEN 'PROMISE' THEN N'นัดจ่าย ' + CONVERT(NVARCHAR(10), l.PromiseDate, 103) WHEN 'NOANSWER' THEN N'ติดต่อไม่ได้'
                               WHEN 'DISPUTE' THEN N'ลูกค้าโต้แย้ง' WHEN 'PAIDCLAIM' THEN N'ลูกค้าแจ้งว่าจ่ายแล้ว' ELSE N'อื่น ๆ' END,
             l.Note, l.CreatedBy
      FROM dbo.Ac_CollectLog l WHERE l.CustomerID = @Cid
      UNION ALL
      /* ชื่อ เลขภาษี ที่อยู่ที่เปลี่ยน และการเปลี่ยนนิติบุคคล (Customer_Change.sql) */
      SELECT h.ChangedAt, 'PROFILE', CASE WHEN h.Kind IN ('SUCCEED','SUCCESSOR') THEN h.NewValue END,
             CASE h.Kind WHEN 'NAME' THEN N'เปลี่ยนชื่อออกบิล' WHEN 'CERTNAME' THEN N'เปลี่ยนชื่อบนใบรับรอง' WHEN 'NAMETH' THEN N'เปลี่ยนชื่อภาษาไทย'
                         WHEN 'TAX' THEN N'เปลี่ยนเลขผู้เสียภาษี' WHEN 'BRANCH' THEN N'เปลี่ยนสาขา' WHEN 'ADDRESS' THEN N'เปลี่ยนที่อยู่ ' + ISNULL(h.Field, N'')
                         WHEN 'SUCCEED' THEN N'เปลี่ยนเป็นนิติบุคคลใหม่' ELSE N'รับช่วงจากนิติบุคคลเดิม' END,
             CONCAT(N'เดิม: ', h.OldValue, N' → ใหม่: ', ISNULL(h.NewValue, N'(ลบ)'), CASE WHEN h.Reason IS NOT NULL THEN N' · ' + h.Reason END,
                    CASE WHEN h.EffectiveDate IS NOT NULL THEN N' · มีผล ' + CONVERT(NVARCHAR(10), h.EffectiveDate, 103) END),
             h.ChangedBy
      FROM dbo.Cus_PartyHist h JOIN dbo.Cus_Party p ON p.PartyID = h.PartyID WHERE p.CustomerNo = @Cid
    ) x
    WHERE @Kind IS NULL OR x.Kind = @Kind
    ORDER BY x.At DESC`);
  res.json({ cid, rows: q.recordset.map(r => ({ at: t(r.At), kind: r.Kind, ref: t(r.Ref) || '', title: t(r.Title) || '', detail: t(r.Detail) || '', by: t(r.ByName) || '' })) });
}));

router.get('/quality', wrap(async (req, res) => {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (100) SurveyID, SurveyDate = CONVERT(CHAR(10), SurveyDate, 23), CustomerID, SaleName, QNNo, Channel, ScoreOverall, ScoreSales, ScoreNPS, Comment
    FROM dbo.Kpi_CsatSurvey WHERE ${mine('CustomerID')} ORDER BY SurveyID DESC;
    SELECT TOP (100) c.ComplaintID, c.ComplaintNo, ReceivedDate = CONVERT(CHAR(10), c.ReceivedDate, 23), c.CustomerID,
           c.CategoryCode, g.CategoryText, c.Status, c.Description, c.RootCause, c.IsSalesCaused
    FROM dbo.Kpi_Complaint c
    JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode
    WHERE ${mine('c.CustomerID')}
    ORDER BY c.ComplaintID DESC;
    SELECT CategoryCode, CategoryText FROM dbo.Kpi_ComplaintCategory ORDER BY CategoryCode`);
  res.json({
    surveys: q.recordsets[0].map(r => ({
      id: n(r.SurveyID), date: d(r.SurveyDate), cid: t(r.CustomerID), sale: t(r.SaleName), no: t(r.QNNo),
      channel: t(r.Channel), overall: n(r.ScoreOverall), sales: r.ScoreSales == null ? null : n(r.ScoreSales),
      nps: r.ScoreNPS == null ? null : n(r.ScoreNPS), comment: t(r.Comment) || '',
    })),
    complaints: q.recordsets[1].map(r => ({
      id: n(r.ComplaintID), no: t(r.ComplaintNo), date: d(r.ReceivedDate), cid: t(r.CustomerID),
      category: t(r.CategoryCode), categoryText: t(r.CategoryText), status: t(r.Status),
      text: t(r.Description), cause: t(r.RootCause) || '', sales: r.IsSalesCaused == null ? null : !!r.IsSalesCaused,
    })),
    categories: q.recordsets[2].map(r => ({ code: t(r.CategoryCode), text: t(r.CategoryText) })),
  });
}));
router.post('/csat', wrap(async (req, res) => {
  const b = req.body || {};
  const overall = num(b.overall, 'คะแนนรวม', 1, 5);
  if (overall == null) bad('กรุณาให้คะแนน 1 ถึง 5');
  const channel = str(b.channel, 10) || 'EMAIL';
  if (!CSAT_CH.includes(channel)) bad('ช่องทางไม่ถูกต้อง');
  await assertMine(req, str(b.cid, 20));
  await (await pool()).request()
    .input('SurveyDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
    .input('CustomerID', sql.NVarChar(20), str(b.cid, 20) || bad('กรุณาระบุลูกค้า'))
    .input('ScoreOverall', sql.TinyInt, overall)
    .input('ScoreSales', sql.TinyInt, b.sales === '' || b.sales == null ? null : num(b.sales, 'คะแนนขาย', 1, 5))
    .input('ScoreNPS', sql.TinyInt, b.nps === '' || b.nps == null ? null : num(b.nps, 'NPS', 0, 10))
    .input('QNNo', sql.NVarChar(30), str(b.no, 30))
    .input('Channel', sql.VarChar(10), channel)
    .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_SaveCsat');
  res.json({ ok: true });
}));
router.post('/complaint', wrap(async (req, res) => {
  const b = req.body || {};
  const status = str(b.status, 10) || 'OPEN';
  if (!['OPEN', 'INVEST', 'CLOSED', 'REJECTED'].includes(status)) bad('สถานะข้อร้องเรียนไม่ถูกต้อง');
  const id = b.id == null || b.id === '' ? null : num(b.id, 'ข้อร้องเรียน', 1);
  let received = date(b.date, 'วันที่');
  let cid = str(b.cid, 20);
  let category = str(b.category, 20);
  let text = str(b.text, 1000);
  let no = str(b.no, 30);
  let qn = str(b.qn, 30);
  const cause = str(b.cause, 1000);
  if (id) {
    const row = (await (await pool()).request().input('Id', sql.Int, id).query(
      'SELECT ComplaintNo, ReceivedDate, CustomerID, CategoryCode, Description, QNNo FROM dbo.Kpi_Complaint WHERE ComplaintID = @Id')).recordset[0];
    if (!row) bad('ไม่พบข้อร้องเรียน');
    received = received || row.ReceivedDate;
    cid = cid || t(row.CustomerID);
    category = category || t(row.CategoryCode);
    text = text || t(row.Description);
    no = no || t(row.ComplaintNo) || null;
    qn = qn || t(row.QNNo) || null;
  }
  if (!received) bad('กรุณาใส่วันที่');
  if (!cid) bad('กรุณาระบุลูกค้า');
  if (!category) bad('กรุณาเลือกหมวด');
  if (!text) bad('กรุณาระบุเรื่อง');
  await assertMine(req, cid);
  if (status === 'CLOSED' && !cause) bad('ปิดข้อร้องเรียนต้องระบุสาเหตุ');
  await (await pool()).request()
    .input('ComplaintID', sql.Int, id)
    .input('ReceivedDate', sql.Date, received)
    .input('CustomerID', sql.NVarChar(20), cid)
    .input('CategoryCode', sql.VarChar(20), category)
    .input('Description', sql.NVarChar(1000), text)
    .input('ComplaintNo', sql.NVarChar(30), no)
    .input('QNNo', sql.NVarChar(30), qn)
    .input('Status', sql.VarChar(10), status)
    .input('RootCause', sql.NVarChar(1000), cause)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_SaveComplaint');
  res.json({ ok: true });
}));

router.get('/agents', wrap(async (req, res) => {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (300) l.LinkID, AgentNo = a.CustomerNo, AgentName = a.AccountName, a.PartyType,
           EndUserNo = u.CustomerNo, EndUserName = u.AccountName, l.NotifyVia,
           StartDate = CONVERT(CHAR(10), l.StartDate, 23), l.Remark
    FROM dbo.Cus_AgentLink l
    JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
    JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
    WHERE l.EndDate IS NULL AND (${mine('u.CustomerNo')} OR ${mine('a.CustomerNo')})
    ORDER BY a.AccountName, u.AccountName`);
  res.json({
    rows: q.recordset.map(r => ({
      id: n(r.LinkID), agentNo: t(r.AgentNo), agent: t(r.AgentName), agentType: t(r.PartyType),
      userNo: t(r.EndUserNo), user: t(r.EndUserName), via: t(r.NotifyVia), start: d(r.StartDate), remark: t(r.Remark) || '',
    })),
  });
}));
router.post('/agents', wrap(async (req, res) => {
  const b = req.body || {};
  const via = str(b.via, 10) || 'AGENT';
  await assertMine(req, str(b.userNo, 20));
  await (await pool()).request()
    .input('AgentNo', sql.VarChar(20), str(b.agentNo, 20) || bad('กรุณาระบุนายหน้า'))
    .input('EndUserNo', sql.VarChar(20), str(b.userNo, 20) || bad('กรุณาระบุลูกค้าปลายทาง'))
    .input('NotifyVia', sql.VarChar(10), via)
    .input('Remark', sql.NVarChar(300), str(b.remark, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveAgentLink');
  res.json({ ok: true });
}));
router.post('/agent-end', wrap(async (req, res) => {
  const id = num(req.body && req.body.id, 'ความสัมพันธ์', 1);
  if (id == null) bad('ไม่พบความสัมพันธ์');
  const own = (await (await pool()).request().input('Id', sql.Int, id).query(
    'SELECT u.CustomerNo FROM dbo.Cus_AgentLink l JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID WHERE l.LinkID = @Id')).recordset[0];
  await assertMine(req, own && own.CustomerNo);
  await (await pool()).request()
    .input('LinkID', sql.Int, id)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_EndAgentLink');
  res.json({ ok: true });
}));

module.exports = router;
