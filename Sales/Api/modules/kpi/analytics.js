/* Analytics : A1–A5 ตัวเลขผู้บริหารที่ดึงจากข้อมูลแล้วมา aggregate ฝั่ง JS
   A1 อายุลูกหนี้/DSO · A2 Pipeline funnel/win-rate · A3 ยอดขายรายเดือน vs เป้า
   A4 Repair SLA · A5 ลูกค้าซื้อซ้ำ/churn
   ทุก endpoint อ่านอย่างเดียว หน้า /kpi/analytics.html */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const num = v => Math.round((Number(v) || 0) * 100) / 100;
const pad = n => String(n).padStart(2, '0');
const monthKey = (y, m) => y + '-' + pad(m);

/* A1 : อายุลูกหนี้ (สด) + DSO + แนวโน้มจาก snapshot */
router.get('/ar-trend', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    SET NOCOUNT ON;
    SELECT Biz, InvoiceNo, CustomerID, CustomerName,
           OwnerSale = ISNULL(NULLIF(LTRIM(RTRIM(OwnerSale)), N''), ISNULL(NULLIF(LTRIM(RTRIM(SaleName)), N''), N'')),
           Amount = ISNULL(Amount, 0), InvoiceDate, Due,
           DaysOver = ISNULL(DaysOver, 0), IsOver = ISNULL(IsOver, 0)
    FROM dbo.v_Ac_OpenInvoice;
    SELECT AsOf = CONVERT(CHAR(10), AsOf, 23), OpenN, OpenAmt = 1.0*OpenAmt, OverN, OverAmt = 1.0*OverAmt
    FROM dbo.Ac_ArDay ORDER BY AsOf;
    DECLARE @D90 DATE = DATEADD(DAY, -90, CAST(GETDATE() AS DATE));
    SELECT Sales90 =
      ISNULL((SELECT SUM(ISNULL(t.UnitPrice, 0)) FROM dbo.St_ItemTrack t WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL AND t.InvoiceDate >= @D90), 0)
    + ISNULL((SELECT SUM(ISNULL(s.Qty, 0) * ISNULL(s.UnitPrice, 0)) FROM dbo.Pd_SaleLine s
              WHERE s.InvoiceDate >= @D90 AND NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)), 0)
    + ISNULL((SELECT SUM(ISNULL(g.Amount, 0)) FROM dbo.Tr_Registration g
              JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.InvoiceDate >= @D90 AND c.Status <> 'CANCEL'), 0);`);
  const rows = q.recordsets[0] || [];
  const open = { n: rows.length, amount: num(rows.reduce((s, r) => s + r.Amount, 0)) };
  const over = { n: rows.filter(r => r.IsOver === 1).length, amount: num(rows.filter(r => r.IsOver === 1).reduce((s, r) => s + r.Amount, 0)) };
  const buckets = [
    { label: 'ยังไม่ถึงกำหนด', test: d => d <= 0 },
    { label: '1–30 วัน', test: d => d >= 1 && d <= 30 },
    { label: '31–60 วัน', test: d => d >= 31 && d <= 60 },
    { label: '61–90 วัน', test: d => d >= 61 && d <= 90 },
    { label: 'เกิน 90 วัน', test: d => d > 90 },
  ].map(b => {
    const a = rows.filter(r => b.test(r.DaysOver));
    return { label: b.label, n: a.length, amount: num(a.reduce((s, r) => s + r.Amount, 0)) };
  });
  const byBiz = [...new Set(rows.map(r => r.Biz))].map(b => {
    const a = rows.filter(r => r.Biz === b);
    return { biz: b, n: a.length, amount: num(a.reduce((s, r) => s + r.Amount, 0)), over: a.filter(r => r.IsOver === 1).length };
  }).sort((x, y) => y.amount - x.amount);
  const sales90 = Number(q.recordsets[2][0] && q.recordsets[2][0].Sales90) || 0;
  const dso = sales90 ? num(open.amount / (sales90 / 90)) : null;
  res.json({
    ok: true, asof: new Date().toISOString().slice(0, 10),
    open, over, buckets, byBiz, dso,
    trend: (q.recordsets[1] || []).map(r => ({ asof: r.AsOf, open: num(r.OpenAmt), over: num(r.OverAmt), n: r.OpenN })),
  });
}));

/* A2 : Pipeline funnel + win-rate */
router.get('/pipeline-funnel', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    SELECT o.Stage, s.StageText, s.SortNo, s.IsClosed, s.DefaultProb,
           n = COUNT(*),
           amount = ISNULL(SUM(o.ExpectedValue), 0),
           weighted = ISNULL(SUM(o.ExpectedValue * ISNULL(o.Probability, s.DefaultProb) / 100.0), 0)
    FROM dbo.Crm_Opportunity o
    JOIN dbo.Crm_OppStage s ON s.Stage = o.Stage
    GROUP BY o.Stage, s.StageText, s.SortNo, s.IsClosed, s.DefaultProb
    ORDER BY s.SortNo;`);
  const stages = q.recordset.map(r => ({ stage: r.Stage, text: r.StageText, prob: r.DefaultProb, closed: !!r.IsClosed, n: r.n, amount: num(r.amount), weighted: num(r.weighted) }));
  const won = stages.find(s => s.stage === 'WON') || { n: 0, amount: 0 };
  const lost = stages.find(s => s.stage === 'LOST') || { n: 0, amount: 0 };
  const closed = won.n + lost.n;
  const winRate = closed ? num(won.n / closed * 100) : null;
  res.json({ ok: true, stages, won: { n: won.n, amount: won.amount }, lost: { n: lost.n, amount: lost.amount }, winRate });
}));

/* A3 : ยอดขายรายเดือน booking vs invoice vs target */
router.get('/sales-timeseries', wrap(async (req, res) => {
  const db = await pool();
  const today = new Date();
  const months = [];
  for (let i = 23; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push({ key: monthKey(d.getFullYear(), d.getMonth() + 1), target: 0, booking: 0, invoice: 0 });
  }
  const map = Object.fromEntries(months.map(m => [m.key, m]));
  const y0 = Math.min(...months.map(m => +m.key.slice(0, 4)));
  const from = months[0].key + '-01';
  const q = await db.request().input('Y0', sql.Int, y0).input('From', sql.Date, from).query(`
    SET NOCOUNT ON;
    SELECT KpiYear, KpiMonth, Target = SUM(ISNULL(TargetAmount, 0))
    FROM dbo.Kpi_SalesTarget WHERE KpiYear >= @Y0 GROUP BY KpiYear, KpiMonth;
    SELECT ym = CONVERT(CHAR(7), PODate, 23), Booking = SUM(ISNULL(OrderReceived, QuoPrice))
    FROM dbo.Qt_Quotation
    WHERE PODate >= @From AND QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
    GROUP BY CONVERT(CHAR(7), PODate, 23);
    SELECT ym = CONVERT(CHAR(7), InvoiceDate, 23), Invoice = SUM(ISNULL(QuoPrice, 0))
    FROM dbo.Qt_Quotation
    WHERE InvoiceDate >= @From AND QStatus = 'INVOICED'
    GROUP BY CONVERT(CHAR(7), InvoiceDate, 23);`);
  q.recordsets[0].forEach(r => { const k = monthKey(r.KpiYear, r.KpiMonth); if (map[k]) map[k].target = num(r.Target); });
  q.recordsets[1].forEach(r => { if (map[r.ym]) map[r.ym].booking = num(r.Booking); });
  q.recordsets[2].forEach(r => { if (map[r.ym]) map[r.ym].invoice = num(r.Invoice); });
  const sum = k => num(months.reduce((s, m) => s + m[k], 0));
  res.json({ ok: true, months, totals: { target: sum('target'), booking: sum('booking'), invoice: sum('invoice') } });
}));

/* A4 : Repair SLA — turnaround, งานค้าง, ช่าง */
router.get('/repair-sla', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    SELECT Stage, IsOpen, IsLate, Tech = ISNULL(NULLIF(LTRIM(RTRIM(Tech)), N''), N'(ไม่ระบุ)'),
           ReceivedDate, BackDate, TatDays = ISNULL(TatDays, 0), LaborHours = ISNULL(LaborHours, 0)
    FROM dbo.v_Qt_RepairJob
    WHERE ReceivedDate IS NOT NULL;`);
  const rows = q.recordset || [];
  const open = rows.filter(r => r.IsOpen === 1);
  const done = rows.filter(r => r.IsOpen === 0 && r.BackDate);
  const late = open.filter(r => r.IsLate === 1);
  const avgTat = done.length ? num(done.reduce((s, r) => s + r.TatDays, 0) / done.length) : null;
  const STAGE_TXT = { RECV: 'รับเครื่อง', CHECK: 'ตรวจเช็ค', QUOTE: 'รออนุมัติราคา', FIX: 'กำลังซ่อม', PART: 'รออะไหล่/ผู้รับเหมา', DONE: 'ซ่อมเสร็จ', BACK: 'ส่งคืนแล้ว', BILL: 'วางบิล', CANCEL: 'ยกเลิก' };
  const byStage = [...new Set(rows.map(r => r.Stage))].map(s => {
    const a = open.filter(r => r.Stage === s);
    return { stage: s, text: STAGE_TXT[s] || s, open: a.length, late: a.filter(r => r.IsLate === 1).length };
  }).filter(x => x.open > 0).sort((a, b) => b.open - a.open);
  const byTech = [...new Set(rows.map(r => r.Tech))].map(t => {
    const d = done.filter(r => r.Tech === t), o = open.filter(r => r.Tech === t);
    return {
      tech: t, done: d.length, open: o.length, late: o.filter(r => r.IsLate === 1).length,
      hours: num(rows.filter(r => r.Tech === t).reduce((s, r) => s + r.LaborHours, 0)),
      avgTat: d.length ? num(d.reduce((s, r) => s + r.TatDays, 0) / d.length) : null,
    };
  }).sort((a, b) => b.done - a.done);
  res.json({ ok: true, total: rows.length, open: open.length, done: done.length, late: late.length, avgTat, byStage, byTech });
}));

/* A5 : ลูกค้าซื้อซ้ำ / churn */
router.get('/repeat-churn', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    SELECT CustomerID, Name = MIN(CustomerName),
           n = COUNT(*),
           LastD = MAX(COALESCE(InvoiceDate, PODate, SubmitDate)),
           Total = ISNULL(SUM(ISNULL(OrderReceived, QuoPrice)), 0)
    FROM dbo.Qt_Quotation
    WHERE QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
      AND COALESCE(InvoiceDate, PODate, SubmitDate) IS NOT NULL
    GROUP BY CustomerID;`);
  const today = new Date();
  const iso = d => d.toISOString().slice(0, 10);
  const monthsAgo = n => { const d = new Date(today.getFullYear(), today.getMonth() - n, today.getDate()); return iso(d); };
  const cutoff24 = monthsAgo(24), cutoff12 = monthsAgo(12);
  const rows = (q.recordset || [])
    .map(r => { const last = String(r.LastD).slice(0, 10); return { cid: r.CustomerID, name: r.Name, n: r.n, last, total: num(r.Total) }; })
    .filter(r => r.last >= cutoff24);
  const repeat = rows.filter(r => r.n >= 2);
  const churn = rows.filter(r => r.last < cutoff12).sort((a, b) => a.last.localeCompare(b.last));
  const repeatRate = rows.length ? num(repeat.length / rows.length * 100) : null;
  res.json({
    ok: true, cutoff12, cutoff24,
    active: rows.length, repeat: repeat.length, repeatRate, churn: churn.length,
    topRepeat: repeat.slice().sort((a, b) => b.n - a.n).slice(0, 15),
    churnList: churn.slice(0, 30),
  });
}));

module.exports = router;