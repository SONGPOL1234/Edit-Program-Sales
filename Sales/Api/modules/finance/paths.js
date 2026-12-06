/* เส้นทางอ่านให้ตรงกับ /api/finance ของระบบการเงิน
   การบันทึกยังอยู่ที่ /api/account  ไม่มี seed / แก้ / ลบ */
const { sql, pool } = require('../../db');
const { wrap } = require('../../routes/util');

const NONE = 'ระบบขายไม่มีทะเบียนนี้';
const t = v => v == null ? '' : String(v).trim();
const n = v => v == null || v === '' ? 0 : Number(v);
const day = v => { const s = t(v); return s ? s.slice(0, 10) : ''; };
const money = v => Math.round(n(v) * 100) / 100;
function miss(res) { res.status(404).json({ ok: false, error: 'ไม่พบรายการ' }); }
function blank(note) { return wrap(async (req, res) => { res.json({ ok: true, rows: [], note: note || NONE }); }); }
function keyOf(req) {
  const id = req.params.id;
  const raw = Array.isArray(id) ? id.join('/') : String(id == null ? '' : id);
  try { return decodeURIComponent(raw); } catch (e) { return raw; }
}
function same(a, b) { return String(a) === String(b); }

async function invoices() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (400) InvoiceNo, CustomerID, CustomerName, SaleName, Biz,
           D = CONVERT(CHAR(10), InvoiceDate, 23), Items, Amount, TaxInvoiceNo,
           TaxD = CONVERT(CHAR(10), TaxInvoiceDate, 23),
           OpenAmt = CASE WHEN TaxInvoiceNo IS NULL THEN Amount ELSE 0 END
    FROM (
      SELECT t.InvoiceNo, CustomerID = MIN(t.CustomerID), CustomerName = MIN(t.CustomerName),
             SaleName = MIN(t.ControlBy), Biz = 'CAL', InvoiceDate = MIN(t.InvoiceDate),
             Items = COUNT(*), Amount = SUM(ISNULL(t.UnitPrice, 0)),
             TaxInvoiceNo = MAX(t.TaxInvoiceNo), TaxInvoiceDate = MAX(t.TaxInvoiceDate)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
      UNION ALL
      SELECT s.InvoiceNo, MIN(s.CustomerId), MIN(COALESCE(p.AccountName, s.CustomerId)), MIN(s.SaleName), 'PRD',
             MIN(s.InvoiceDate), COUNT(*), SUM(s.Qty * s.UnitPrice), NULL, NULL
      FROM dbo.Pd_SaleLine s
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
      GROUP BY s.InvoiceNo
    ) x
    ORDER BY InvoiceDate DESC, InvoiceNo`);
  return q.recordset.map(r => ({
    no: t(r.InvoiceNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.SaleName), biz: t(r.Biz),
    date: day(r.D), items: n(r.Items), amount: money(r.Amount), taxNo: t(r.TaxInvoiceNo), taxDate: day(r.TaxD),
    open: money(r.OpenAmt), status: n(r.OpenAmt) <= 0 ? 'PAID' : (t(r.TaxInvoiceNo) ? 'PARTIAL' : 'OPEN'),
  }));
}

async function receipts() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (400) TaxInvoiceNo, TaxD = CONVERT(CHAR(10), MIN(TaxInvoiceDate), 23),
           CustomerID = MIN(CustomerID), CustomerName = MIN(CustomerName),
           Invoices = COUNT(DISTINCT InvoiceNo), Amount = SUM(ISNULL(UnitPrice, 0))
    FROM dbo.St_ItemTrack
    WHERE NULLIF(LTRIM(RTRIM(TaxInvoiceNo)), N'') IS NOT NULL
    GROUP BY TaxInvoiceNo
    ORDER BY MIN(TaxInvoiceDate) DESC, TaxInvoiceNo`);
  return q.recordset.map(r => ({
    no: t(r.TaxInvoiceNo), date: day(r.TaxD), cid: t(r.CustomerID), cust: t(r.CustomerName),
    invoices: n(r.Invoices), amount: money(r.Amount),
  }));
}

async function expenses() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (400) ExpenseId, D = CONVERT(CHAR(10), ExpenseDate, 23), Payee, Title, Amount, QNNo, ClassNo, Note
    FROM dbo.Ac_Expense WHERE IsActive = 1
    ORDER BY ExpenseDate DESC, ExpenseId DESC`);
  return q.recordset.map(r => ({
    id: n(r.ExpenseId), date: day(r.D), payee: t(r.Payee), title: t(r.Title), amount: money(r.Amount),
    qn: t(r.QNNo), classNo: t(r.ClassNo), note: t(r.Note),
    job: t(r.QNNo) || t(r.ClassNo) || '',
  }));
}

async function credits() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @pay INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    ;WITH openInv AS (
      SELECT CustomerID = t.CustomerID, Amount = SUM(ISNULL(t.UnitPrice, 0)), InvDate = MIN(t.InvoiceDate)
      FROM dbo.St_ItemTrack t
      WHERE t.TaxInvoiceNo IS NULL AND NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.CustomerID, t.InvoiceNo
      UNION ALL
      SELECT s.CustomerId, SUM(s.Qty * s.UnitPrice), MIN(s.InvoiceDate)
      FROM dbo.Pd_SaleLine s
      GROUP BY s.CustomerId, s.InvoiceNo
    )
    SELECT TOP (300) p.CustomerNo, p.AccountName, p.CreditTerm, p.CreditDays, p.CreditLimit,
           OpenAmt = SUM(o.Amount),
           OverAmt = SUM(CASE WHEN DATEADD(DAY, ISNULL(p.CreditDays, @pay), o.InvDate) < @today THEN o.Amount ELSE 0 END)
    FROM dbo.Cus_Party p
    LEFT JOIN openInv o ON o.CustomerID = p.CustomerNo
    WHERE p.IsActive = 1
    GROUP BY p.CustomerNo, p.AccountName, p.CreditTerm, p.CreditDays, p.CreditLimit
    HAVING p.CreditLimit IS NOT NULL OR SUM(o.Amount) > 0
    ORDER BY SUM(o.Amount) DESC, p.CustomerNo`);
  return q.recordset.map(r => ({
    cid: t(r.CustomerNo), name: t(r.AccountName), term: t(r.CreditTerm),
    days: r.CreditDays == null ? null : n(r.CreditDays),
    limit: r.CreditLimit == null ? null : money(r.CreditLimit),
    open: money(r.OpenAmt), over: money(r.OverAmt),
  }));
}

async function writeoffs() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) WriteOffId, InvoiceNo, CustomerID, CustomerName, Amount, Reason, Status,
           D = CONVERT(CHAR(10), RequestedAt, 23), RequestedBy
    FROM dbo.St_WriteOff ORDER BY WriteOffId DESC`);
  return q.recordset.map(r => ({
    id: n(r.WriteOffId), invoice: t(r.InvoiceNo), cid: t(r.CustomerID), name: t(r.CustomerName),
    amount: money(r.Amount), reason: t(r.Reason), status: t(r.Status), date: day(r.D), by: t(r.RequestedBy),
  }));
}

async function budgets() {
  const year = new Date().getFullYear();
  const q = await (await pool()).request().input('Y', sql.SmallInt, year).query(`
    SELECT BudgetMonth, Income, ExpenseAmt, Note FROM dbo.Ac_Budget WHERE BudgetYear = @Y ORDER BY BudgetMonth`);
  return q.recordset.map(r => ({
    id: year + '-' + String(n(r.BudgetMonth)).padStart(2, '0'),
    year, month: n(r.BudgetMonth), income: money(r.Income), expense: money(r.ExpenseAmt), note: t(r.Note),
  }));
}

async function incomeMonths() {
  const q = await (await pool()).request().query(`
    SELECT TOP (36) Month = CONVERT(CHAR(7), TaxInvoiceDate, 23),
           Kind = CASE WHEN qn.QuotationType = N'Repair' THEN 'repair'
                       WHEN c.OnSiteDate IS NOT NULL THEN 'onSite' ELSE 'inLab' END,
           n = COUNT(*), amt = SUM(ISNULL(t.UnitPrice, 0))
    FROM dbo.St_ItemTrack t
    LEFT JOIN dbo.Qt_Quotation qn ON qn.QNNo = t.QNNo
    LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = t.QNNo
    WHERE t.TaxInvoiceNo IS NOT NULL AND t.TaxInvoiceDate IS NOT NULL
    GROUP BY CONVERT(CHAR(7), t.TaxInvoiceDate, 23),
             CASE WHEN qn.QuotationType = N'Repair' THEN 'repair'
                  WHEN c.OnSiteDate IS NOT NULL THEN 'onSite' ELSE 'inLab' END
    ORDER BY CONVERT(CHAR(7), t.TaxInvoiceDate, 23) DESC`);
  const by = new Map();
  for (const r of q.recordset) {
    const id = t(r.Month);
    const row = by.get(id) || { id, month: id, inLab: 0, onSite: 0, repair: 0, n: 0, amount: 0 };
    const amt = money(r.amt);
    if (r.Kind === 'repair') row.repair = money(row.repair + amt);
    else if (r.Kind === 'onSite') row.onSite = money(row.onSite + amt);
    else row.inLab = money(row.inLab + amt);
    row.n += n(r.n);
    row.amount = money(row.amount + amt);
    by.set(id, row);
  }
  return [...by.values()];
}

async function serviceTotals() {
  const months = await incomeMonths();
  const rows = [
    { id: 'inLab', name: 'ในแล็บ', amount: 0 },
    { id: 'onSite', name: 'นอกสถานที่', amount: 0 },
    { id: 'repair', name: 'ซ่อม', amount: 0 },
  ];
  for (const m of months) {
    rows[0].amount = money(rows[0].amount + m.inLab);
    rows[1].amount = money(rows[1].amount + m.onSite);
    rows[2].amount = money(rows[2].amount + m.repair);
  }
  return rows;
}

async function jobs() {
  const q = await (await pool()).request().query(`
    SELECT TOP (80) q.QNNo, q.QuotationType, q.CustomerName, q.QuoPrice, m.TotalCost, m.GP, m.GPPct
    FROM dbo.v_Qt_MarginPct m
    JOIN dbo.Qt_Quotation q ON q.QNNo = m.QNNo
    WHERE q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
    ORDER BY q.PODate DESC, q.QNNo DESC`);
  return q.recordset.map(r => ({
    no: t(r.QNNo), type: t(r.QuotationType), cust: t(r.CustomerName),
    sales: money(r.QuoPrice), cost: money(r.TotalCost), gp: money(r.GP),
    gpPct: r.GPPct == null ? null : Number(r.GPPct),
  }));
}

async function cashMonths() {
  const inn = await incomeMonths();
  const q = await (await pool()).request().query(`
    SELECT Month = CONVERT(CHAR(7), ExpenseDate, 23), amt = SUM(Amount)
    FROM dbo.Ac_Expense WHERE IsActive = 1
    GROUP BY CONVERT(CHAR(7), ExpenseDate, 23)`);
  const out = new Map(q.recordset.map(r => [t(r.Month), money(r.amt)]));
  const ids = new Set([...inn.map(x => x.id), ...out.keys()]);
  return [...ids].filter(Boolean).sort().reverse().map(id => {
    const got = inn.find(x => x.id === id);
    const inflow = got ? got.amount : 0;
    const outflow = out.get(id) || 0;
    return { id, month: id, inflow, outflow, net: money(inflow - outflow) };
  });
}

async function forecast() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @pay INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT InvoiceNo, CustomerID, CustomerName, Amount, Due = CONVERT(CHAR(10), Due, 23),
           Bucket = CASE WHEN Due < @today THEN 'OVER'
                         WHEN Due <= DATEADD(DAY, 30, @today) THEN 'D30'
                         WHEN Due <= DATEADD(DAY, 60, @today) THEN 'D60' ELSE 'LATER' END
    FROM (
      SELECT t.InvoiceNo, CustomerID = MIN(t.CustomerID), CustomerName = MIN(t.CustomerName),
             Amount = SUM(ISNULL(t.UnitPrice, 0)),
             Due = DATEADD(DAY, ISNULL(MAX(p.CreditDays), @pay), MIN(t.InvoiceDate))
      FROM dbo.St_ItemTrack t
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = t.CustomerID
      WHERE t.TaxInvoiceNo IS NULL AND NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
      UNION ALL
      SELECT s.InvoiceNo, MIN(s.CustomerId), MIN(COALESCE(p.AccountName, s.CustomerId)), SUM(s.Qty * s.UnitPrice),
             DATEADD(DAY, ISNULL(MAX(p.CreditDays), @pay), MIN(s.InvoiceDate))
      FROM dbo.Pd_SaleLine s
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
      GROUP BY s.InvoiceNo
    ) o`);
  const rows = q.recordset.map(r => ({
    no: t(r.InvoiceNo), cid: t(r.CustomerID), cust: t(r.CustomerName), amount: money(r.Amount), due: day(r.Due), bucket: t(r.Bucket),
  }));
  const names = { OVER: 'เกินกำหนด', D30: 'ภายใน 30 วัน', D60: 'ภายใน 60 วัน', LATER: 'หลังจากนั้น' };
  const groups = ['OVER', 'D30', 'D60', 'LATER'].map(id => {
    const mine = rows.filter(x => x.bucket === id);
    return { id, name: names[id], n: mine.length, amount: money(mine.reduce((a, x) => a + x.amount, 0)), rows: mine };
  });
  return groups;
}

async function taxMonths() {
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
  const rate = n(q.recordsets[0][0] && q.recordsets[0][0].VatRate) || 7;
  return {
    vatRate: rate,
    rows: q.recordsets[1].map(r => {
      const amount = money(r.Amount);
      return { id: t(r.Month), month: t(r.Month), n: n(r.n), amount, vat: money(amount * rate / 100) };
    }),
  };
}

function one(list, id, field) {
  return list.find(x => same(x[field || 'id'], id) || same(x.no, id));
}

module.exports = function mount(router) {
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const [inv, rv, ex] = await Promise.all([invoices(), receipts(), expenses()]);
    const open = inv.filter(x => x.open > 0);
    res.json({
      ok: true,
      invoices: inv.length,
      open: open.length,
      openAmt: money(open.reduce((a, x) => a + x.open, 0)),
      receipts: rv.length,
      expenses: ex.length,
    });
  }));

  router.get('/api/integration/health', wrap(async (req, res) => {
    res.json({ ok: true, finance: true });
  }));
  router.get('/api/invoices/by-ref', wrap(async (req, res) => {
    const ref = t(req.query.ref || req.query.q);
    const rows = await invoices();
    res.json({ ok: true, rows: ref ? rows.filter(x => x.no === ref || x.taxNo === ref) : rows.slice(0, 40) });
  }));
  router.get('/api/invoices', wrap(async (req, res) => { res.json({ ok: true, rows: await invoices() }); }));
  router.get('/api/invoices/{*invoiceNo}', wrap(async (req, res) => {
    const id = keyOf({ params: { id: req.params.invoiceNo } });
    const row = one(await invoices(), id, 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row, print: '/account/#inv=' + encodeURIComponent(row.no) });
  }));
  router.get('/api/receipts', wrap(async (req, res) => { res.json({ ok: true, rows: await receipts() }); }));

  router.get('/cash-flow', wrap(async (req, res) => { res.json({ ok: true, rows: await cashMonths() }); }));
  router.get('/cash-flow/api/:id', wrap(async (req, res) => {
    const row = one(await cashMonths(), req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/expense-by-project', wrap(async (req, res) => {
    const rows = await expenses();
    const jobsOf = new Map();
    for (const x of rows) {
      const id = x.job || 'ทั่วไป';
      const row = jobsOf.get(id) || { id, qn: x.qn, classNo: x.classNo, n: 0, amount: 0 };
      row.n += 1;
      row.amount = money(row.amount + x.amount);
      jobsOf.set(id, row);
    }
    res.json({ ok: true, rows: [...jobsOf.values()] });
  }));
  router.get('/expense-by-project/api/{*id}', wrap(async (req, res) => {
    const id = keyOf(req);
    const rows = (await expenses()).filter(x => same(x.id, id) || x.job === id || x.qn === id || x.classNo === id);
    if (!rows.length) return miss(res);
    res.json({ ok: true, id, rows });
  }));

  router.get('/invoices-receivables', wrap(async (req, res) => { res.json({ ok: true, rows: await invoices() }); }));
  router.get('/invoices-receivables/api/invoices/{*id}', wrap(async (req, res) => {
    const row = one(await invoices(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/invoices-receivables/api/payments/{*id}', wrap(async (req, res) => {
    const row = one(await receipts(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/invoice', wrap(async (req, res) => { res.json({ ok: true, rows: await invoices() }); }));
  router.get('/invoice/api/{*id}', wrap(async (req, res) => {
    const row = one(await invoices(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row, print: '/account/#inv=' + encodeURIComponent(row.no) });
  }));

  router.get('/payment-receive', wrap(async (req, res) => { res.json({ ok: true, rows: await receipts() }); }));
  router.get('/payment-receive/api/{*id}/print.pdf', wrap(async (req, res) => {
    const row = one(await receipts(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: '/finance/collect.html' });
  }));
  router.get('/payment-receive/api/{*id}', wrap(async (req, res) => {
    const row = one(await receipts(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/expense-bills', wrap(async (req, res) => { res.json({ ok: true, rows: await expenses() }); }));
  router.get('/expense-bills/api/:id', wrap(async (req, res) => {
    const row = (await expenses()).find(x => same(x.id, req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get(['/tax', '/tax-report'], wrap(async (req, res) => {
    const tax = await taxMonths();
    res.json({ ok: true, vatRate: tax.vatRate, rows: tax.rows });
  }));
  router.get(['/tax/api/:id', '/tax-report/api/:id'], wrap(async (req, res) => {
    const tax = await taxMonths();
    const row = one(tax.rows, req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, vatRate: tax.vatRate, ...row });
  }));

  router.get('/income-report', wrap(async (req, res) => { res.json({ ok: true, rows: await incomeMonths() }); }));
  router.get('/income-report/api/:id', wrap(async (req, res) => {
    const row = one(await incomeMonths(), req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/expense-report', wrap(async (req, res) => { res.json({ ok: true, rows: await expenses() }); }));
  router.get('/expense-report/api/:id', wrap(async (req, res) => {
    const row = (await expenses()).find(x => same(x.id, req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/customer-credit', wrap(async (req, res) => { res.json({ ok: true, rows: await credits() }); }));
  router.get('/customer-credit/api/{*id}', wrap(async (req, res) => {
    const row = (await credits()).find(x => x.cid === keyOf(req));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/write-off', wrap(async (req, res) => { res.json({ ok: true, rows: await writeoffs() }); }));
  router.get('/write-off/api/:id', wrap(async (req, res) => {
    const row = (await writeoffs()).find(x => same(x.id, req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/budget-management', wrap(async (req, res) => { res.json({ ok: true, rows: await budgets() }); }));
  router.get('/budget-management/api/:id', wrap(async (req, res) => {
    const row = one(await budgets(), req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/revenue-by-service-type', wrap(async (req, res) => { res.json({ ok: true, rows: await serviceTotals() }); }));
  router.get('/revenue-by-service-type/api/:id', wrap(async (req, res) => {
    const row = one(await serviceTotals(), req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/cost-per-job', wrap(async (req, res) => { res.json({ ok: true, rows: await jobs() }); }));
  router.get('/cost-per-job/api/{*id}', wrap(async (req, res) => {
    const row = one(await jobs(), keyOf(req), 'no');
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/forecast', wrap(async (req, res) => {
    const rows = await forecast();
    res.json({ ok: true, rows: rows.map(({ rows: list, ...rest }) => rest) });
  }));
  router.get('/forecast/api/:id', wrap(async (req, res) => {
    const row = (await forecast()).find(x => x.id === req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/bank-reconciliation', blank('ระบบขายไม่มีรายการเดินบัญชี'));
  router.get('/bank-reconciliation/api/:id', wrap(async (req, res) => miss(res)));
  router.get('/accounting-sync', blank('ระบบขายไม่มีรายการส่งออกไปโปรแกรมบัญชี'));
  router.get('/accounting-sync/api/:id', wrap(async (req, res) => miss(res)));
};
