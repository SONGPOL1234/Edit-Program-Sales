/* เส้นทางอ่านที่ /api/sales (ชื่อเดิม /api/sales-quotation ยังใช้ได้)
   การบันทึกยังอยู่ที่ /api/quotation  ไม่มี seed / แก้ / ลบ / ส่งอีเมล */
const { sql, pool } = require('../../db');
const { wrap } = require('../../routes/util');

const t = v => v == null ? '' : String(v).trim();
const n = v => v == null || v === '' ? 0 : Number(v);
const day = v => { const s = t(v); return s ? s.slice(0, 10) : ''; };
const money = v => Math.round(n(v) * 100) / 100;
const WON = ['PO_RECEIVED', 'PARTIAL_PO', 'JOB_RECEIVED', 'INVOICED'];
function miss(res) { res.status(404).json({ ok: false, error: 'ไม่พบรายการ' }); }
function keyOf(req, name) {
  const id = req.params[name || 'id'];
  const raw = Array.isArray(id) ? id.join('/') : String(id == null ? '' : id);
  try { return decodeURIComponent(raw); } catch (e) { return raw; }
}
function pageOf(row) {
  const qn = encodeURIComponent(row.no);
  return row.type === 'Calibration' ? '/quotation-calibration/#qn=' + qn : '/quotation/#qn=' + qn;
}
function isOrder(row) { return !!row.po || WON.includes(row.st); }
function isInvoice(row) { return !!row.invoice || row.st === 'INVOICED'; }

async function quotes() {
  const q = await (await pool()).request().query(`
    SELECT TOP (400) q.QNNo, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
           D = CONVERT(CHAR(10), q.InquiryDate, 23), q.QuoPrice, q.PONo, q.InvoiceNo, q.ControlBy, q.Subject
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    ORDER BY q.InquiryDate DESC, q.QNNo DESC`);
  return q.recordset.map(r => ({
    no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), type: t(r.QuotationType),
    st: t(r.QStatus), stText: t(r.StatusText), date: day(r.D), amount: money(r.QuoPrice),
    po: t(r.PONo), invoice: t(r.InvoiceNo), sale: t(r.ControlBy), subject: t(r.Subject),
  }));
}

async function one(no) {
  const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.Revision, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
           D = CONVERT(CHAR(10), q.InquiryDate, 23), q.QuoPrice, q.PONo, q.InvoiceNo, q.ControlBy, q.Subject,
           q.ContactName, q.ContactTel
    FROM dbo.Qt_Quotation q JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus WHERE q.QNNo = @No;
    SELECT i.LineNum, i.Description, i.Model, i.SerialNo, i.Qty, i.LineTotal
    FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;`);
  const h = q.recordsets[0][0];
  if (!h) return null;
  const row = {
    no: t(h.QNNo), rev: n(h.Revision), cid: t(h.CustomerID), cust: t(h.CustomerName), type: t(h.QuotationType),
    st: t(h.QStatus), stText: t(h.StatusText), date: day(h.D), amount: money(h.QuoPrice), po: t(h.PONo),
    invoice: t(h.InvoiceNo), sale: t(h.ControlBy), subject: t(h.Subject),
    contact: [t(h.ContactName), t(h.ContactTel)].filter(Boolean).join(' '),
    lines: q.recordsets[1].map(i => ({
      ln: n(i.LineNum), desc: t(i.Description), model: t(i.Model), sn: t(i.SerialNo), qty: n(i.Qty), amount: money(i.LineTotal),
    })),
  };
  row.href = pageOf(row);
  return row;
}

async function job(no) {
  const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.QuotationType, q.CustomerName, q.ControlBy, q.PONo FROM dbo.Qt_Quotation q WHERE q.QNNo = @No;
    SELECT i.LineNum, i.CalID, i.Description, i.Model, i.SerialNo, i.Qty
    FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;`);
  const h = q.recordsets[0][0];
  if (!h) return null;
  return {
    no: t(h.QNNo), type: t(h.QuotationType), cust: t(h.CustomerName), sale: t(h.ControlBy), po: t(h.PONo),
    href: '/quotation/jobcard.html#qn=' + encodeURIComponent(t(h.QNNo)),
    lines: q.recordsets[1].map(i => ({
      ln: n(i.LineNum), calid: t(i.CalID), desc: t(i.Description), model: t(i.Model), sn: t(i.SerialNo), qty: n(i.Qty),
    })),
  };
}

module.exports = function mount(router) {
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT st = QStatus, n = COUNT(*) FROM dbo.Qt_Quotation GROUP BY QStatus;
      SELECT orders = SUM(CASE WHEN NULLIF(LTRIM(RTRIM(PONo)), N'') IS NOT NULL OR QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
             invoices = SUM(CASE WHEN NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL OR QStatus = 'INVOICED' THEN 1 ELSE 0 END)
      FROM dbo.Qt_Quotation;`);
    const by = q.recordsets[0].map(r => ({ st: t(r.st), n: n(r.n) }));
    const tot = q.recordsets[1][0] || {};
    res.json({
      ok: true,
      quotes: by.reduce((a, x) => a + x.n, 0),
      by,
      orders: n(tot.orders),
      invoices: n(tot.invoices),
    });
  }));

  router.get(['/create', '/quotations/create'], wrap(async (req, res) => {
    res.json({ ok: true, href: '/quotation/' });
  }));

  router.get('/quotations', wrap(async (req, res) => { res.json({ ok: true, rows: await quotes() }); }));
  router.get('/quotations/job-card', wrap(async (req, res) => {
    const rows = await quotes();
    res.json({ ok: true, rows: rows.map(x => ({ no: x.no, cust: x.cust, type: x.type, href: '/quotation/jobcard.html#qn=' + encodeURIComponent(x.no) })) });
  }));
  router.get('/quotations/job-card/api/{*ref}/print.pdf', wrap(async (req, res) => {
    const row = await job(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: row.href });
  }));
  router.get(['/quotations/job-card/api/{*ref}', '/quotations/job-card/{*ref}'], wrap(async (req, res) => {
    const row = await job(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/quotations/wizard/api/{*ref}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/quotations/api/{*id}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'id'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/quotations/{*ref}/export.pdf', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: row.href });
  }));
  router.get('/quotations/{*id}/edit', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'id'));
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, href: row.href });
  }));
  router.get('/quotations/{*id}/convert', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'id'));
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, st: row.st, po: row.po, href: row.href });
  }));
  router.get('/quotations/{*ref}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/orders', wrap(async (req, res) => { res.json({ ok: true, rows: (await quotes()).filter(isOrder) }); }));
  router.get('/orders/api/{*ref}/po-file', wrap(async (req, res) => {
    const no = keyOf(req, 'ref');
    const head = await one(no);
    if (!head) return miss(res);
    const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
      SELECT FileID, FileName FROM dbo.Qt_QuotationFile WHERE QNNo = @No AND Kind = 'PO' ORDER BY FileID DESC`);
    if (!q.recordset.length) return miss(res);
    res.json({
      ok: true, no,
      files: q.recordset.map(f => ({ id: n(f.FileID), name: t(f.FileName), href: '/api/quotation/file?id=' + n(f.FileID) })),
    });
  }));
  router.get('/orders/api/{*ref}/print.pdf', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row || !isOrder(row)) return miss(res);
    res.json({ ok: true, no: row.no, print: row.href });
  }));
  router.get('/orders/api/{*ref}/delivery-note.pdf', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row || !isOrder(row)) return miss(res);
    res.json({ ok: true, no: row.no, note: 'ระบบขายไม่มีใบส่งของแยกจาก Job Card', print: '/quotation/jobcard.html#qn=' + encodeURIComponent(row.no) });
  }));
  router.get('/orders/api/{*ref}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row || !isOrder(row)) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/invoices/create', wrap(async (req, res) => {
    const rows = (await quotes()).filter(x => isOrder(x) && !isInvoice(x)).slice(0, 40);
    res.json({ ok: true, rows, href: '/account/' });
  }));
  router.get('/invoices', wrap(async (req, res) => { res.json({ ok: true, rows: (await quotes()).filter(isInvoice) }); }));
  router.get('/invoices/api/{*ref}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row || !isInvoice(row)) return miss(res);
    res.json({ ok: true, ...row, print: '/account/#inv=' + encodeURIComponent(row.invoice || row.no) });
  }));

  router.get('/status/api/link-options', wrap(async (req, res) => {
    const rows = (await quotes()).filter(x => ['DRAFT', 'WAIT_PO', 'PARTIAL_PO'].includes(x.st)).slice(0, 40);
    res.json({ ok: true, rows: rows.map(x => ({ no: x.no, cust: x.cust, st: x.st })) });
  }));
  router.get(['/status', '/status/pipeline', '/pipeline', '/sales-status'], wrap(async (req, res) => {
    const rows = await quotes();
    const stages = {};
    rows.forEach(x => {
      const s = stages[x.st] || { st: x.st, text: x.stText, n: 0, amount: 0 };
      s.n += 1;
      s.amount = money(s.amount + x.amount);
      stages[x.st] = s;
    });
    res.json({ ok: true, rows, stages: Object.values(stages) });
  }));
  router.get('/status/api/{*ref}', wrap(async (req, res) => {
    const row = await one(keyOf(req, 'ref'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/price-quote-comparison', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (80) QNNo, CustomerName, Model, Description, NetPrice, Result FROM dbo.v_Qt_PriceHistory ORDER BY QuoDate DESC, QNNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), model: t(r.Model), desc: t(r.Description), price: n(r.NetPrice), result: t(r.Result) })) });
  }));
};
