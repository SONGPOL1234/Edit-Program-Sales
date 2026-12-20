/* Phase 5 · ระบบช่วยตัดสินใจ
   GET /api/crm/insights           รวม Assistant + สรุป
   GET /api/crm/insights/health    Customer Health Score
   GET /api/crm/insights/forecast  Sales Forecast
   GET /api/crm/insights/recall    Predictive Recall
   ไม่ใช้โมเดลภายนอก — แนะนำจากกฎและประวัติในฐาน */
const { sql, pool } = require('../../db');
const { scoreOf } = require('./crmHealth');
const { pace } = require('./crmGrowth');

const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);
const money = v => Math.round(n(v) * 100) / 100;

function mount(router, ctx) {
  const { wrap, scopeOf, SK, MY_CUST, mine } = ctx;

  async function healthRows(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, p.AccountName, p.PartyType, p.CreditLimit,
             Quotes = ISNULL(g.n, 0), OpenAmt = ISNULL(g.amt, 0),
             WonN = ISNULL(w.WonN, 0), LostN = ISNULL(w.LostN, 0), SubN = ISNULL(w.SubN, 0),
             OpenAr = ISNULL(ar.OpenAmt, 0), OverAr = ISNULL(ar.OverAmt, 0),
             LateRecall = ISNULL(rc.Late, 0),
             SaleG1 = g1.SaleName, SaleG2 = g2.SaleName
      FROM dbo.Cus_Party p
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
      LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
      LEFT JOIN (
        SELECT CustomerID, n = COUNT(*),
               amt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) g ON g.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT CustomerID,
               WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
               LostN = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END),
               SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) w ON w.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT CustomerID, OpenAmt = SUM(Amount), OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END)
        FROM dbo.v_Ac_OpenInvoice GROUP BY CustomerID
      ) ar ON ar.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT e.CustomerID, Late = SUM(CASE WHEN t.RecallStatus IN ('OPEN','OVERDUE') AND t.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END)
        FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
        GROUP BY e.CustomerID
      ) rc ON rc.CustomerID = p.CustomerNo
      WHERE p.IsActive = 1 AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST})
      ORDER BY p.AccountName`);
    return q.recordset.map(r => {
      const openAr = money(r.OpenAr), overAr = money(r.OverAr), late = n(r.LateRecall);
      const limit = r.CreditLimit == null ? null : n(r.CreditLimit);
      const quotes = n(r.Quotes), won = n(r.WonN), lost = n(r.LostN), sub = n(r.SubN);
      const h = scoreOf({ quotes, openAr, overAr, late, limit });
      const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : null;
      return {
        cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType),
        sale: t(r.SaleG2) || t(r.SaleG1), quotes, openAmt: money(r.OpenAmt),
        openAr, overAr, late, limit, won, lost, winRate,
        score: h.score, segment: h.segment, reasons: h.reasons,
        href: '../customers/#cid=' + encodeURIComponent(t(r.CustomerNo) || ''),
      };
    }).sort((a, b) => a.score - b.score || b.openAr - a.openAr);
  }

  async function forecastPack(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
      FROM dbo.v_Qt_Forecast
      WHERE @Me IS NULL OR QNNo IN (SELECT QNNo FROM dbo.Qt_Quotation q
            WHERE ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me OR q.CustomerID IN ${MY_CUST})
      GROUP BY ForecastMonth ORDER BY ForecastMonth;

      SELECT Sale = ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)'),
             n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
      FROM dbo.v_Qt_Forecast
      WHERE @Me IS NULL OR QNNo IN (SELECT QNNo FROM dbo.Qt_Quotation q
            WHERE ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me OR q.CustomerID IN ${MY_CUST})
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)')
      ORDER BY amt DESC;

      SELECT OpenN = COUNT(*), OpenAmt = SUM(ISNULL(QuoPrice, 0))
      FROM dbo.Qt_Quotation
      WHERE QStatus IN ('WAIT_PO','PARTIAL_PO')
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});

      SELECT WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
             LostN = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END),
             SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
      FROM dbo.Qt_Quotation
      WHERE COALESCE(SubmitDate, InquiryDate, CAST(CreatedAt AS DATE)) >= DATEADD(MONTH, -12, CAST(GETDATE() AS DATE))
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});

      /* ได้งานเดือนนี้ (เทียบเป้า) */
      SELECT WonAmt = ISNULL(SUM(ISNULL(OrderReceived, QuoPrice)), 0)
      FROM dbo.Qt_Quotation
      WHERE QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
        AND PODate >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});`);
    const months = q.recordsets[0].map(r => ({ month: t(r.ForecastMonth), n: n(r.n), amount: money(r.amt) }));
    const bySale = q.recordsets[1].map(r => ({ sale: t(r.Sale), n: n(r.n), amount: money(r.amt) }));
    const open = q.recordsets[2][0] || {};
    const hist = q.recordsets[3][0] || {};
    const wonMonth = money((q.recordsets[4][0] || {}).WonAmt);
    const sub = n(hist.SubN), won = n(hist.WonN);
    const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : null;
    const pipeAmt = money(open.OpenAmt);
    const expected = winRate == null ? null : money(pipeAmt * winRate / 100);

    let targetMonth;
    try {
      const y = new Date().getFullYear(), m = new Date().getMonth() + 1;
      const tg = await (await pool()).request()
        .input('Y', sql.Int, y).input('M', sql.Int, m).input('Me', sql.NVarChar(100), me)
        .query(`
          SELECT Target = SUM(ISNULL(TargetAmount, 0))
          FROM dbo.Kpi_SalesTarget
          WHERE KpiYear = @Y AND KpiMonth = @M
            AND (@Me IS NULL OR SaleName = @Me OR ${SK('SaleName')} = @Me)`);
      targetMonth = tg.recordset[0] && tg.recordset[0].Target != null ? money(tg.recordset[0].Target) : null;
    } catch (_) { targetMonth = null; }

    const projected = money((wonMonth || 0) + (expected || 0));
    const targetGap = targetMonth == null ? null : money(targetMonth - projected);
    const monthsWithTarget = months.map(x => {
      const key = String(x.month || '').slice(0, 7);
      return Object.assign({}, x, { key });
    });
    return {
      months: monthsWithTarget, bySale,
      openN: n(open.OpenN), openAmt: pipeAmt,
      winRate, won12: won, lost12: n(hist.LostN), sub12: sub,
      expected, wonMonth, targetMonth, projected, targetGap,
      totalForecast: money(months.reduce((a, x) => a + x.amount, 0)),
    };
  }

  async function recallPredict(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT TOP (200) l.RecallID, Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus,
             l.CustomerID, l.EndUserName, l.SaleName, l.CalID, l.Description, l.Model,
             l.ItemPrice, l.NewQNNo, Notified = CONVERT(CHAR(10), l.LastNotifyDate, 23),
             OpenQ = CASE WHEN EXISTS (
               SELECT 1 FROM dbo.Qt_Quotation q
               WHERE q.CustomerID = l.CustomerID AND q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')
             ) THEN 1 ELSE 0 END,
             WonN = ISNULL(w.WonN, 0), SubN = ISNULL(w.SubN, 0),
             OverAr = ISNULL(ar.OverAmt, 0)
      FROM dbo.v_Rc_RecallList l
      LEFT JOIN (
        SELECT CustomerID,
               WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
               SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) w ON w.CustomerID = l.CustomerID
      LEFT JOIN (
        SELECT CustomerID, OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END)
        FROM dbo.v_Ac_OpenInvoice GROUP BY CustomerID
      ) ar ON ar.CustomerID = l.CustomerID
      WHERE l.RecallStatus IN ('OPEN','OVERDUE','NOTIFIED')
        AND (@Me IS NULL OR l.CustomerID IN ${MY_CUST} OR ${SK('l.SaleName')} = @Me)
      ORDER BY l.DueDate, l.RecallID`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return q.recordset.map(r => {
      const due = d(r.Due);
      const dueDt = due ? new Date(due + 'T00:00:00') : null;
      const age = dueDt ? Math.round((today - dueDt) / 86400000) : 0;
      const sub = n(r.SubN), won = n(r.WonN);
      const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : 50;
      const quoted = !!r.NewQNNo || !!r.OpenQ;
      const overAr = money(r.OverAr);
      /* คะแนนโอกาส: อัตราได้งานลูกค้า − ถ้ามีใบเปิดแล้วลด − ถ้าหนี้เกินลด − อายุเลยกำหนดเพิ่มความเร่ง */
      let chance = winRate;
      if (quoted) chance -= 25;
      if (overAr > 0) chance -= 15;
      if (age > 0) chance += Math.min(20, Math.floor(age / 7));
      if (age < -14) chance -= 10; /* ยังไม่ถึงกำหนดอีกนาน */
      chance = Math.max(5, Math.min(95, Math.round(chance)));
      const urgency = age >= 30 ? 'สูง' : age >= 0 ? 'ปานกลาง' : age >= -30 ? 'ใกล้ถึง' : 'ยังไม่ถึง';
      const tips = [];
      if (age >= 14 && !r.Notified) tips.push('เลยกำหนดแล้วยังไม่แจ้ง');
      if (quoted) tips.push('มีใบเปิดอยู่แล้ว');
      if (overAr > 0) tips.push('ลูกค้ามีหนี้เกิน');
      if (winRate >= 60) tips.push('ลูกค้าปิดงานบ่อย');
      if (winRate < 30 && sub >= 3) tips.push('อัตราได้งานต่ำ');
      return {
        id: n(r.RecallID), due, age, st: t(r.RecallStatus), urgency,
        cid: t(r.CustomerID), cust: t(r.EndUserName), sale: t(r.SaleName),
        calid: t(r.CalID), desc: t(r.Description), model: t(r.Model),
        price: money(r.ItemPrice), newQn: t(r.NewQNNo), notified: d(r.Notified),
        winRate: sub > 0 ? winRate : null, chance, tips, quoted,
        href: '../recall/#id=' + n(r.RecallID),
      };
    }).sort((a, b) => b.chance - a.chance || a.age - b.age);
  }

  async function followTips(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT TOP (40) f.QNNo, f.CustomerID, f.CustomerName, f.QStatus, f.QuoPrice, f.ControlBy,
             Submit = CONVERT(CHAR(10), f.SubmitDate, 23), f.Age, f.Lv, f.IsDue, f.Why,
             LastFu = CONVERT(CHAR(10), f.LastContact, 23)
      FROM dbo.v_Qt_FollowState f
      WHERE (@Me IS NULL OR ${SK('f.ControlBy')} = @Me OR ${SK('f.ReferSaleName')} = @Me OR f.CustomerID IN ${MY_CUST})
      ORDER BY f.IsDue DESC, f.SubmitDate`);
    return q.recordset.map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), st: t(r.QStatus),
      amount: money(r.QuoPrice), sale: t(r.ControlBy), submit: d(r.Submit), age: n(r.Age),
      lastFu: d(r.LastFu), lv: n(r.Lv), due: !!r.IsDue, why: t(r.Why),
      href: '../quotation/#qn=' + encodeURIComponent(t(r.QNNo) || ''),
    }));
  }

  /* พยากรณ์ตามฤดูกาล : ยอดออกใบแจ้งหนี้รายเดือน 36 เดือน → ค่าเฉลี่ยรายเดือน + ดัชนีฤดูกาล
     อ่านภาพรวมทั้งบริษัท (ไม่กรองขอบเขต sale) เพราะฤดูกาลเป็นจังหวะของธุรกิจรวม */
  async function seasonalRevenue() {
    const q = await (await pool()).request().query(`
      SET NOCOUNT ON;
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      DECLARE @start DATE = DATEADD(MONTH, -35, DATEFROMPARTS(YEAR(@today), MONTH(@today), 1));
      SELECT Month = CONVERT(CHAR(7), InvoiceDate, 23), Amt = SUM(Grand)
      FROM dbo.v_CL_Invoice
      WHERE InvoiceDate >= @start AND InvoiceDate < DATEADD(MONTH, 1, DATEFROMPARTS(YEAR(@today), MONTH(@today), 1))
      GROUP BY CONVERT(CHAR(7), InvoiceDate, 23);`);
    const map = new Map();
    for (const r of q.recordset) map.set(String(r.Month), money(r.Amt));
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth() + 1;
    const keys = [];
    for (let i = 35; i >= 0; i--) {
      let yy = y, mm = m - i;
      while (mm <= 0) { mm += 12; yy -= 1; }
      keys.push(`${yy}-${String(mm).padStart(2, '0')}`);
    }
    const series = keys.map(k => ({ month: k, amt: map.get(k) || 0 }));
    const labels = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const byMonth = Array.from({ length: 12 }, () => ({ sum: 0, n: 0 }));
    for (const s of series) {
      const mi = Number(s.month.slice(5, 7)) - 1;
      byMonth[mi].sum += s.amt;
      byMonth[mi].n += 1;
    }
    const overall = series.reduce((a, x) => a + x.amt, 0) / (series.length || 1);
    const seasonal = byMonth.map((b, i) => ({
      m: i + 1, label: labels[i],
      avg: b.n ? Math.round(b.sum / b.n) : 0,
      index: overall > 0 ? Math.round((b.n ? (b.sum / b.n) / overall : 0) * 100) : 100,
    }));
    const nextCal = m === 12 ? 1 : m + 1;
    const nextSeason = seasonal.find(s => s.m === nextCal);
    const peak = [...seasonal].sort((a, b) => b.avg - a.avg)[0];
    const trough = [...seasonal].sort((a, b) => a.avg - b.avg)[0];
    return {
      asof: keys[keys.length - 1], series, seasonal,
      nextMonth: nextSeason ? nextSeason.avg : null,
      nextLabel: nextSeason ? nextSeason.label : null,
      peak, trough,
    };
  }

  /* Churn / win-back : เทียบรายได้ 12 เดือนล่าสุดกับ 12 เดือนก่อนหน้า แบ่ง หลุดหาย/ลดลง/โตขึ้น/คงเดิม
     win-back = ยังเงียบแต่มีสัญญาณร้อน (ใบเปิด / recall ค้าง) → คุ้มที่จะตามกลับ */
  async function churnRows(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      WITH act AS (
        SELECT CustomerID = t.CustomerID, D = COALESCE(t.InvoiceDate, t.TaxInvoiceDate), Amt = t.UnitPrice
        FROM dbo.St_ItemTrack t
        WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
        UNION ALL
        SELECT CustomerID = CONVERT(NVARCHAR(20), s.CustomerId), D = s.InvoiceDate, Amt = s.Qty * s.UnitPrice
        FROM dbo.Pd_SaleLine s
        WHERE NULLIF(LTRIM(RTRIM(s.InvoiceNo)), N'') IS NOT NULL
        UNION ALL
        SELECT CustomerID = CONVERT(NVARCHAR(20), g.CustomerId),
               D = COALESCE(g.PaidDate, g.InvoiceDate, c.EndDate, c.StartDate), Amt = g.Amount
        FROM dbo.Tr_Registration g LEFT JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        WHERE c.Status <> 'CANCEL'
      ), agg AS (
        SELECT a.CustomerID, LastDate = MAX(a.D),
               Amt12 = SUM(CASE WHEN a.D >= DATEADD(MONTH, -12, @today) THEN a.Amt ELSE 0 END),
               PrevAmt = SUM(CASE WHEN a.D >= DATEADD(MONTH, -24, @today) AND a.D < DATEADD(MONTH, -12, @today) THEN a.Amt ELSE 0 END)
        FROM act a GROUP BY a.CustomerID
      )
      SELECT p.CustomerNo, p.AccountName, p.PartyType,
             Sale = COALESCE(g2.SaleName, g1.SaleName),
             LastDate = CONVERT(CHAR(10), a.LastDate, 23), a.Amt12, a.PrevAmt,
             OpenDoc = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_Quotation qz
                   WHERE qz.CustomerID = p.CustomerNo AND qz.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')) THEN 1 ELSE 0 END,
             RecallOpen = CASE WHEN EXISTS (
                   SELECT 1 FROM dbo.Rc_RecallTask rt JOIN dbo.Rc_Equipment e ON e.EquipmentID = rt.EquipmentID
                   WHERE e.CustomerID = p.CustomerNo AND rt.RecallStatus IN ('OPEN','OVERDUE','NOTIFIED')) THEN 1 ELSE 0 END
      FROM dbo.Cus_Party p
      JOIN agg a ON a.CustomerID = p.CustomerNo
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
      LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
      WHERE p.IsActive = 1 AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST})
      ORDER BY a.LastDate DESC`);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const STATUS = { churn: ['หลุดหาย', 'danger'], decline: ['ลดลง', 'warning'], grow: ['โตขึ้น', 'success'], stable: ['คงเดิม', 'neutral'] };
    return q.recordset.map(r => {
      const amt12 = money(r.Amt12), prev = money(r.PrevAmt);
      let status = 'stable';
      if (prev > 0 && amt12 === 0) status = 'churn';
      else if (prev > 0 && amt12 < prev * 0.5) status = 'decline';
      else if (prev > 0 && amt12 > prev * 1.5) status = 'grow';
      const signal = !!(+r.OpenDoc || +r.RecallOpen);
      const last = d(r.LastDate);
      const days = last ? Math.round((today - new Date(last + 'T00:00:00')) / 86400000) : null;
      return {
        cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType), sale: t(r.Sale),
        last, days, amt12, prevAmt: prev, status, statusLbl: STATUS[status][0], tone: STATUS[status][1],
        signal, winback: (status === 'churn' || status === 'decline') && signal,
        href: '../customers/#cid=' + encodeURIComponent(t(r.CustomerNo) || ''),
      };
    }).sort((a, b) => (b.winback - a.winback) || (b.prevAmt - a.prevAmt) || ((a.days ?? 0) - (b.days ?? 0)));
  }

  /* Cross-sell : ลูกค้าที่ใช้บริการบางสายแต่ยังไม่เคยใช้สายอื่น (CAL/PRD/TRN) */
  async function crossSellRows(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      SELECT p.CustomerNo, p.AccountName, p.PartyType,
             Sale = COALESCE(g2.SaleName, g1.SaleName),
             CalAmt = ISNULL(cal.Amt, 0), PrdAmt = ISNULL(prd.Amt, 0), TrnAmt = ISNULL(trn.Amt, 0)
      FROM dbo.Cus_Party p
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
      LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
      LEFT JOIN (
        SELECT t.CustomerID, Amt = SUM(t.UnitPrice) FROM dbo.St_ItemTrack t
        WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL AND t.InvoiceDate >= DATEADD(MONTH, -12, @today)
        GROUP BY t.CustomerID) cal ON cal.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT s.CustomerId, Amt = SUM(s.Qty * s.UnitPrice) FROM dbo.Pd_SaleLine s
        WHERE NULLIF(LTRIM(RTRIM(s.InvoiceNo)), N'') IS NOT NULL AND s.InvoiceDate >= DATEADD(MONTH, -12, @today)
        GROUP BY s.CustomerId) prd ON prd.CustomerId = p.CustomerNo
      LEFT JOIN (
        SELECT g.CustomerId, Amt = SUM(g.Amount) FROM dbo.Tr_Registration g
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        WHERE c.Status <> 'CANCEL'
          AND COALESCE(g.PaidDate, g.InvoiceDate, c.EndDate, c.StartDate) >= DATEADD(MONTH, -12, @today)
        GROUP BY g.CustomerId) trn ON trn.CustomerId = p.CustomerNo
      WHERE p.IsActive = 1 AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST})
        AND (cal.CustomerID IS NOT NULL OR prd.CustomerId IS NOT NULL OR trn.CustomerId IS NOT NULL)`);
    const PITCH = {
      CAL: 'มีกิจกรรมอื่นแล้วยังไม่เคยสอบเทียบ — เสนอบริการสอบเทียบเครื่องมือ',
      PRD: 'ทำงานกับเราแล้วแต่ยังไม่เคยซื้อสินค้า — เสนอเครื่องมือ/อุปกรณ์',
      TRN: 'ใช้บริการแล้วยังไม่เคยอบรม — เสนอหลักสูตรอบรม',
    };
    const LABEL = { CAL: 'สอบเทียบ', PRD: 'ขายสินค้า', TRN: 'อบรม' };
    return q.recordset.map(r => {
      const amt = { CAL: money(r.CalAmt), PRD: money(r.PrdAmt), TRN: money(r.TrnAmt) };
      const missing = ['CAL', 'PRD', 'TRN'].filter(k => amt[k] <= 0);
      return {
        cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType), sale: t(r.Sale),
        amounts: amt, total: money(amt.CAL + amt.PRD + amt.TRN),
        recs: missing.map(k => ({ code: k, label: LABEL[k], tip: PITCH[k] })),
        href: '../customers/#cid=' + encodeURIComponent(t(r.CustomerNo) || ''),
      };
    }).filter(x => x.recs.length).sort((a, b) => b.total - a.total);
  }

  function buildAssistant({ health, forecast, recall, follow }) {
    const tips = [];
    health.filter(x => x.score < 60).slice(0, 5).forEach(x => tips.push({
      kind: 'HEALTH', tone: 'danger', title: 'ลูกค้าต้องดูแล · ' + (x.name || x.cid),
      detail: (x.reasons || []).join(' · ') || ('คะแนน ' + x.score),
      href: x.href, score: x.score, cid: x.cid, cust: x.name,
      actions: [
        { id: 'open', label: 'เปิดลูกค้า', href: x.href },
        { id: 'follow', label: 'ออกพบ', href: '../m/#c=' + encodeURIComponent(x.cid || '') },
        { id: 'draft', label: 'ร่างอีเมล', draft: 'health' },
      ],
    }));
    follow.filter(x => x.due).slice(0, 8).forEach(x => {
      const lv = x.lv || 3;
      tips.push({
        kind: 'FOLLOW', tone: x.age >= 14 ? 'warning' : 'info',
        title: 'ติดตาม PO · ' + x.no,
        detail: 'ส่งมาแล้ว ' + x.age + ' วัน (ครบรอบ ' + lv + ') · ' + (x.cust || '') + ' · ' + money(x.amount).toLocaleString('en-US'),
        href: '../quotation-calibration/#qn=' + encodeURIComponent(x.no || ''),
        age: x.age, no: x.no, cid: x.cid, cust: x.cust, amount: x.amount,
        actions: [
          { id: 'open', label: 'เปิดใบ', href: '../quotation-calibration/#qn=' + encodeURIComponent(x.no || '') },
          { id: 'follow', label: 'บันทึกติดตาม', href: '../m/#c=' + encodeURIComponent(x.cid || '') },
          { id: 'draft', label: 'ร่างอีเมล', draft: 'follow' },
          { id: 'portal', label: 'ลิงก์พอร์ทัล', portal: true },
        ],
      });
    });
    recall.filter(x => x.chance >= 55 && x.age >= -30 && !x.quoted).slice(0, 8).forEach(x => {
      tips.push({
        kind: 'RECALL', tone: x.age >= 0 ? 'violet' : 'info',
        title: 'Recall น่าติดตาม · ' + (x.calid || x.cust),
        detail: 'โอกาส ~' + x.chance + '% · ครบกำหนด ' + (x.due || '-') + (x.tips.length ? ' · ' + x.tips.join(' · ') : ''),
        href: x.href, chance: x.chance, cid: x.cid, cust: x.cust, calid: x.calid, id: x.id, due: x.due, price: x.price,
        actions: [
          { id: 'open', label: 'เปิด Recall', href: x.href },
          { id: 'quote', label: 'เขียนใบใหม่', href: '../quotation-calibration/#new' },
          { id: 'draft', label: 'ร่างอีเมล', draft: 'recall' },
        ],
      });
    });
    if (forecast.winRate != null && forecast.openAmt > 0) {
      const gapTxt = forecast.targetGap == null ? ''
        : (forecast.targetGap > 0 ? ' · ขาดเป้าเดือนนี้ ' + forecast.targetGap.toLocaleString('en-US')
          : ' · ถึง/เกินเป้าเดือนนี้แล้ว');
      tips.push({
        kind: 'FORECAST', tone: 'teal',
        title: 'พยากรณ์จากไปป์ไลน์รอ PO',
        detail: 'เปิดอยู่ ' + forecast.openN + ' ใบ · ' + forecast.openAmt.toLocaleString('en-US')
          + ' · อัตราได้งาน 12 เดือน ' + forecast.winRate + '% → คาดได้ประมาณ '
          + (forecast.expected == null ? '-' : forecast.expected.toLocaleString('en-US')) + gapTxt,
        href: '../pipeline/waitpo.html',
        actions: [{ id: 'open', label: 'ดูรอ PO', href: '../pipeline/waitpo.html' }],
      });
    }
    const order = { danger: 0, warning: 1, violet: 2, info: 3, teal: 4 };
    tips.sort((a, b) => (order[a.tone] ?? 9) - (order[b.tone] ?? 9));
    return tips.slice(0, 25);
  }

  function ruleDraft(kind, tip) {
    const name = tip.cust || tip.cid || 'ลูกค้า';
    if (kind === 'follow' || tip.kind === 'FOLLOW') {
      return {
        subject: `ติดตามใบเสนอราคา ${tip.no || ''}`.trim(),
        body: `เรียน ${name}\n\nขออนุญาตติดตามสถานะใบเสนอราคา ${tip.no || ''} `
          + `ที่ยอดประมาณ ${(tip.amount || 0).toLocaleString('en-US')} บาท`
          + (tip.age != null ? ` (ส่งมาแล้ว ${tip.age} วัน)` : '')
          + `\n\nหากต้องการปรับรายการหรือมี PO พร้อมแล้ว แจ้งทีมขายได้เลยครับ/ค่ะ`
          + `\n\nขอบคุณครับ/ค่ะ`,
        source: 'rules',
      };
    }
    if (kind === 'recall' || tip.kind === 'RECALL') {
      return {
        subject: `แจ้งครบกำหนดสอบเทียบ ${tip.calid || ''}`.trim(),
        body: `เรียน ${name}\n\nเครื่อง ${tip.calid || tip.desc || ''} `
          + (tip.due ? `ครบกำหนดสอบเทียบประมาณ ${tip.due}` : 'ใกล้ครบกำหนดสอบเทียบ')
          + `\n\nหากต้องการให้จัดทำใบเสนอราคา แจ้งรายละเอียดเครื่องหรือส่งรายการมาได้เลยครับ/ค่ะ\n\nขอบคุณครับ/ค่ะ`,
        source: 'rules',
      };
    }
    return {
      subject: `ติดตามคุณ ${name}`,
      body: `เรียน ${name}\n\nทีมขายขออนุญาตติดตามความคืบหน้า`
        + (tip.detail ? `\n\nสรุปจากระบบ: ${tip.detail}` : '')
        + `\n\nหากต้องการความช่วยเหลือเพิ่ม แจ้งได้เลยครับ/ค่ะ\n\nขอบคุณครับ/ค่ะ`,
      source: 'rules',
    };
  }

  /* ปรับร่างด้วย LLM ถ้าตั้ง ASSISTANT_LLM_URL (ปลายทางรับ {prompt} ตอบ {subject, body})
     ASSISTANT_LLM_KEY = Bearer token  ASSISTANT_LLM_TIMEOUT_MS = รอได้นานเท่าไร (ค่าเริ่ม 8000)
     ส่งออกไปเฉพาะร่างที่ระบบสร้าง (มีชื่อลูกค้า / เลขใบ) ไม่ส่งข้อมูลอื่น  ไม่สำเร็จใช้ร่างจากกฎตามเดิม */
  const llmTimeout = () => Math.min(Math.max(Number(process.env.ASSISTANT_LLM_TIMEOUT_MS) || 8000, 1000), 60000);
  async function maybeLlmDraft(rule) {
    const url = process.env.ASSISTANT_LLM_URL;
    if (!url) return { ...rule, why: null };
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: Object.assign(
          { 'Content-Type': 'application/json' },
          process.env.ASSISTANT_LLM_KEY ? { Authorization: 'Bearer ' + process.env.ASSISTANT_LLM_KEY } : {},
        ),
        body: JSON.stringify({
          prompt: 'Improve this Thai sales email draft. Keep meaning, keep polite Thai. Return JSON {subject,body}.\n'
            + JSON.stringify({ subject: rule.subject, body: rule.body }),
        }),
        signal: AbortSignal.timeout(llmTimeout()),
      });
      if (!r.ok) return { ...rule, source: 'fallback', why: 'HTTP ' + r.status };
      const j = await r.json();
      if (j && j.subject && j.body) return { subject: String(j.subject), body: String(j.body), source: 'llm', why: null };
      return { ...rule, source: 'fallback', why: 'คำตอบไม่มี subject/body' };
    } catch (e) {
      return { ...rule, source: 'fallback', why: e && e.name === 'TimeoutError' ? 'หมดเวลา ' + llmTimeout() + ' ms' : String(e && e.message || e).slice(0, 200) };
    }
  }
  /* บันทึกการใช้ (ไม่เก็บเนื้อความ) : ตารางยังไม่ติดตั้งก็ไม่ให้การร่างล้ม */
  async function logDraft(req, kind, source, ms, why) {
    try {
      await (await pool()).request()
        .input('U', sql.NVarChar(100), (req.user && req.user.name) || null).input('K', sql.VarChar(20), String(kind).slice(0, 20))
        .input('S', sql.VarChar(10), source).input('Ms', sql.Int, ms).input('E', sql.NVarChar(300), why ? String(why).slice(0, 300) : null)
        .query(`IF OBJECT_ID('dbo.Sys_AssistantLog') IS NOT NULL
                INSERT dbo.Sys_AssistantLog (UserName, Kind, Source, Ms, Error) VALUES (@U, @K, @S, @Ms, @E)`);
    } catch (_) { /* ไม่ให้บันทึกการใช้ทำให้ร่างล้ม */ }
  }

  router.get('/insights', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const [health, forecast, recall, follow] = await Promise.all([
      healthRows(sc.me), forecastPack(sc.me), recallPredict(sc.me), followTips(sc.me),
    ]);
    const tips = buildAssistant({ health, forecast, recall, follow });
    res.json({
      seeAll: sc.seeAll, sale: sc.sale,
      summary: {
        riskCust: health.filter(x => x.score < 60).length,
        followDue: follow.filter(x => x.due).length,
        recallHot: recall.filter(x => x.chance >= 55 && !x.quoted).length,
        forecastAmt: forecast.totalForecast,
        expected: forecast.expected,
        winRate: forecast.winRate,
      },
      tips,
      health: health.slice(0, 40),
      forecast,
      recall: recall.slice(0, 40),
    });
  }));

  router.get('/insights/health', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await healthRows(sc.me);
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        risk: rows.filter(x => x.score < 60).length,
        quiet: rows.filter(x => x.segment === 'ยังเงียบ').length,
        avg: rows.length ? Math.round(rows.reduce((a, x) => a + x.score, 0) / rows.length) : null,
      },
      rows,
    });
  }));

  router.get('/insights/forecast', wrap(async (req, res) => {
    const sc = scopeOf(req);
    res.json({ seeAll: sc.seeAll, ...(await forecastPack(sc.me)) });
  }));

  router.get('/insights/recall', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await recallPredict(sc.me);
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        hot: rows.filter(x => x.chance >= 55 && !x.quoted).length,
        overdue: rows.filter(x => x.age >= 0).length,
        expected: money(rows.filter(x => !x.quoted).reduce((a, x) => a + x.price * x.chance / 100, 0)),
      },
      rows,
    });
  }));

  router.get('/insights/seasonal', wrap(async (req, res) => {
    res.json({ seeAll: scopeOf(req).seeAll, ...(await seasonalRevenue()) });
  }));

  /* GET /api/crm/my-work/suggest   งานแนะนำประจำวันของ Sale (แท็บ "แนะนำ" ในงานของฉัน)
     รวม 4 แหล่งเป็นรายการเดียวต่อลูกค้า เรียงตามมูลค่าที่คาดว่าได้
       WINBACK  ลูกค้าหลุดหาย / ยอดลดลง (เทียบ 12 เดือนก่อนหน้า) : มูลค่า = ยอดที่หายไป
       RECALL   เครื่องครบกำหนดสอบเทียบที่น่าจะได้งานและยังไม่มีใบ : มูลค่า = ราคาครั้งก่อน × โอกาส
       ACCOUNT  ลูกค้าหลักที่ยอดต่ำกว่าแผนตามสัดส่วนเวลา : มูลค่า = ส่วนที่ขาดจากแผน
       CROSS    ลูกค้าที่ใช้บริการบางสาย ยังไม่เคยใช้สายอื่น : มูลค่า = 10% ของยอด 12 เดือน (ประมาณ ใช้เรียงลำดับเท่านั้น)
       OPENED   ลูกค้าเปิดดูใบรอ PO ทางพอร์ทัลใน 7 วัน แต่ยังไม่มีการติดต่อตั้งแต่วันที่เปิด : มูลค่า = ยอดใบ (รายการต่อใบ ข้ามด้วยเลข QN)
     ที่กด "ข้าม" ไว้ (Crm_SuggestDismiss ของผู้ใช้คนนั้น) ไม่แสดงจนถึงวันที่เลือก */
  router.get('/my-work/suggest', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const login = (req.user && req.user.login) || '';
    const year = new Date().getFullYear();
    const [churn, cross, recall, extra] = await Promise.all([
      churnRows(sc.me), crossSellRows(sc.me), recallPredict(sc.me),
      (await pool()).request().input('Me', sql.NVarChar(100), sc.me).input('Y', sql.SmallInt, year).input('L', sql.NVarChar(100), login).query(`
        SET NOCOUNT ON;
        SELECT v.CustomerNo, v.AccountName, v.Sale, v.Target, v.Actual, v.Elapsed, v.OpenQuote, v.RecallDue
        FROM dbo.v_Cus_AccountPlan v WHERE v.PlanYear = @Y AND ${mine('v.CustomerNo')};
        SELECT Kind, RefKey FROM dbo.Crm_SuggestDismiss WHERE LoginName = @L AND Until >= CAST(GETDATE() AS DATE);
        SELECT f.QNNo, f.CustomerID, f.CustomerName, f.ControlBy, f.QuoPrice, f.Opens, f.Age,
               OpenLast = CONVERT(CHAR(16), f.OpenLast, 120), LastC = CONVERT(CHAR(10), f.LastContact, 23)
        FROM dbo.v_Qt_FollowState f
        WHERE f.OpenLast >= DATEADD(DAY, -7, CAST(GETDATE() AS DATE))
          AND (f.LastContact IS NULL OR f.LastContact < CAST(f.OpenLast AS DATE)) AND ${mine('f.CustomerID')};`),
    ]);
    const hidden = new Set(extra.recordsets[1].map(r => r.Kind + '|' + r.RefKey));
    const out = [];
    const push = x => { if (x.cid && !hidden.has(x.kind + '|' + (x.ref || x.cid))) out.push(x); };
    extra.recordsets[2].forEach(r => push({
      kind: 'OPENED', ref: t(r.QNNo), qn: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy) || '',
      value: money(r.QuoPrice), title: 'ลูกค้าเปิดดูใบ ' + t(r.QNNo) + ' ' + r.Opens + ' ครั้ง',
      why: 'เปิดล่าสุด ' + t(r.OpenLast) + ' · ส่งมาแล้ว ' + r.Age + ' วัน' + (r.LastC ? ' · ติดต่อล่าสุด ' + t(r.LastC) : ' · ยังไม่เคยติดต่อ'),
      action: 'โทรตอนลูกค้ากำลังดูใบ ถามข้อสงสัย / ขอ PO',
    }));
    churn.filter(x => x.status === 'churn' || x.status === 'decline').forEach(x => push({
      kind: 'WINBACK', cid: x.cid, cust: x.name, sale: x.sale || '', value: money(Math.max(0, x.prevAmt - x.amt12)),
      title: (x.status === 'churn' ? 'ลูกค้าหลุดหาย' : 'ยอดลดลงเกินครึ่ง') + (x.winback ? ' · มีงานเปิดอยู่ ดึงกลับได้' : ''),
      why: 'ปีก่อน ' + x.prevAmt.toLocaleString('en-US') + ' → 12 เดือนล่าสุด ' + x.amt12.toLocaleString('en-US')
        + (x.days != null ? ' · ซื้อล่าสุด ' + x.days + ' วันก่อน' : ''),
      action: 'โทรถามเหตุผล / นัดเข้าพบ',
    }));
    const rc = new Map();
    recall.filter(x => !x.quoted && x.chance >= 55 && x.age >= -30).forEach(x => {
      const g = rc.get(x.cid) || { cid: x.cid, cust: x.cust, sale: x.sale, n: 0, value: 0, price: 0, first: x.due };
      g.n++; g.value += x.price * x.chance / 100; g.price += x.price;
      if (x.due && (!g.first || x.due < g.first)) g.first = x.due;
      rc.set(x.cid, g);
    });
    rc.forEach(g => push({
      kind: 'RECALL', cid: g.cid, cust: g.cust, sale: g.sale || '', value: money(g.value),
      title: 'Recall ' + g.n + ' เครื่อง ยังไม่ออกใบ', why: 'ครบกำหนดเร็วสุด ' + (g.first || '-') + ' · ราคาครั้งก่อนรวม ' + money(g.price).toLocaleString('en-US'),
      action: 'เขียนใบเสนอราคาจาก Recall',
    }));
    extra.recordsets[0].forEach(r => {
      const target = money(r.Target), actual = money(r.Actual), [st, expected] = pace(target, actual, Number(r.Elapsed) || 0);
      if (st !== 'BEHIND' && st !== 'FAR') return;
      push({
        kind: 'ACCOUNT', cid: t(r.CustomerNo), cust: t(r.AccountName), sale: t(r.Sale) || '', value: money(expected - actual),
        title: 'ลูกค้าหลักต่ำกว่าแผน ' + Math.round(actual * 100 / (expected || 1)) + '%',
        why: 'เป้าปีนี้ ' + target.toLocaleString('en-US') + ' · ได้แล้ว ' + actual.toLocaleString('en-US')
          + ' · รอ PO ' + money(r.OpenQuote).toLocaleString('en-US') + ' · Recall ' + money(r.RecallDue).toLocaleString('en-US'),
        action: 'ทบทวนแผนกับลูกค้า',
      });
    });
    cross.slice(0, 60).forEach(x => push({
      kind: 'CROSS', cid: x.cid, cust: x.name, sale: x.sale || '', value: money(x.total * 0.1),
      title: 'ขายเพิ่ม : ' + x.recs.map(r => r.label).join(' / '), why: x.recs.map(r => r.tip).join(' · '),
      action: 'เสนอบริการที่ยังไม่เคยใช้',
    }));
    out.sort((a, b) => b.value - a.value);
    res.json({ ok: true, seeAll: sc.seeAll, rows: out.slice(0, 60), hidden: hidden.size });
  }));

  router.get('/insights/churn', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await churnRows(sc.me);
    const lost = rows.filter(x => x.status === 'churn' || x.status === 'decline');
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        churn: rows.filter(x => x.status === 'churn').length,
        decline: rows.filter(x => x.status === 'decline').length,
        winback: rows.filter(x => x.winback).length,
        atRiskAmt: money(lost.reduce((a, x) => a + x.prevAmt, 0)),
      },
      rows: rows.slice(0, 100),
    });
  }));

  router.get('/insights/crosssell', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await crossSellRows(sc.me);
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        opps: rows.reduce((a, x) => a + x.recs.length, 0),
        oppValue: money(rows.reduce((a, x) => a + x.total, 0)),
      },
      rows: rows.slice(0, 100),
    });
  }));

  /* ร่างอีเมล/โน้ตจากคำแนะนำ — กฎในระบบ + optional ASSISTANT_LLM_URL */
  router.post('/insights/draft', wrap(async (req, res) => {
    const b = req.body || {};
    const tip = b.tip || b;
    const kind = String(b.kind || tip.draft || tip.kind || 'health').toLowerCase();
    const rule = ruleDraft(kind, tip);
    const t0 = Date.now();
    const { why, ...draft } = await maybeLlmDraft(rule);
    await logDraft(req, kind, draft.source, Date.now() - t0, why);
    res.json({ ok: true, ...draft });
  }));

  /* สรุปการใช้ผู้ช่วย 30 วัน : ผู้ดูแลระบบ / ผู้จัดการ  บอกว่าตั้ง LLM ไว้หรือไม่ (เฉพาะชื่อโฮสต์ ไม่แสดง key) */
  router.get('/insights/assistant-usage', wrap(async (req, res) => {
    const roles = (req.user && req.user.roles) || [];
    if (!roles.some(r => ['ADMIN', 'SALES_MGR', 'GM', 'MD'].includes(r))) { res.status(403).json({ ok: false, error: 'เฉพาะผู้ดูแลระบบหรือผู้จัดการ' }); return; }
    let host;
    try { host = process.env.ASSISTANT_LLM_URL ? new URL(process.env.ASSISTANT_LLM_URL).host : null; } catch (_) { host = 'ตั้งค่า URL ไม่ถูกต้อง'; }
    const r = await (await pool()).request().query(`
      SET NOCOUNT ON;
      IF OBJECT_ID('dbo.Sys_AssistantLog') IS NULL BEGIN SELECT ready = 0; RETURN; END
      SELECT ready = 1;
      SELECT Source, n = COUNT(*), avgMs = AVG(Ms), users = COUNT(DISTINCT UserName)
      FROM dbo.Sys_AssistantLog WHERE At >= DATEADD(DAY, -30, SYSDATETIME()) GROUP BY Source;
      SELECT TOP (200) At = CONVERT(CHAR(16), At, 120), UserName, Kind, Source, Ms, Error
      FROM dbo.Sys_AssistantLog ORDER BY LogId DESC;`);
    const ready = !!r.recordsets[0][0].ready;
    res.json({
      ok: true, ready, configured: !!process.env.ASSISTANT_LLM_URL, host, keySet: !!process.env.ASSISTANT_LLM_KEY, timeoutMs: llmTimeout(),
      bySource: ready ? r.recordsets[1].map(x => ({ source: x.Source, n: x.n, avgMs: x.avgMs, users: x.users })) : [],
      rows: ready ? r.recordsets[2].map(x => ({ at: x.At, user: x.UserName || '', kind: x.Kind, source: x.Source, ms: x.Ms, error: x.Error || '' })) : [],
    });
  }));
}

module.exports = { mount };
