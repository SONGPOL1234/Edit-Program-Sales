/* Customer Portal · Phase 4
   Staff: POST /api/crm/portal-link · GET /api/crm/portal-links · POST /api/crm/portal-revoke
   Public (whitelist): /api/portal/*  ดูใบ อนุมัติ แนบ PO ติดตามงาน CSAT QR */
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { sql, pool } = require('../../db');
const { wrap, bad, str, num, inTran } = require('../../routes/util');
const { scopeOf, saleKey, assertMine } = require('../../routes/scope');

const publicRouter = express.Router();
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const MAX_FILE = 10 * 1024 * 1024;
const PURPOSES = ['QUOTE', 'TRACK', 'CSAT', 'HUB'];
const t = v => v == null ? null : String(v).trim() || null;
const d = v => v == null ? null : String(v).slice(0, 10);
const n = v => v == null ? 0 : Number(v);
const money = v => Math.round(n(v) * 100) / 100;

async function createLink({ purpose, qn, cid, days = 14, userName }) {
  const r = await (await pool()).request()
    .input('Purpose', sql.VarChar(10), purpose)
    .input('QNNo', sql.NVarChar(30), qn || null)
    .input('CustomerID', sql.NVarChar(20), cid || null)
    .input('Days', sql.Int, days)
    .input('UserName', sql.NVarChar(100), userName || null)
    .output('Token', sql.Char(32))
    .execute('dbo.sp_Cust_PortalLink');
  return t(r.output.Token);
}

/* สร้างลิงก์ QUOTE ถ้ายังไม่มีที่ยังใช้ได้ (ใช้ตอนส่งใบ / workflow) */
async function ensureQuoteLink(qn, userName, days = 14) {
  const existing = (await (await pool()).request().input('No', sql.NVarChar(30), qn).query(`
    SELECT TOP 1 Token FROM dbo.Cust_PortalLink
    WHERE QNNo = @No AND Purpose = 'QUOTE' AND RevokedAt IS NULL
      AND Expires >= CAST(GETDATE() AS DATE)
    ORDER BY LinkId DESC`)).recordset[0];
  if (existing) return t(existing.Token);
  return createLink({ purpose: 'QUOTE', qn, days, userName });
}

function sniff(buf) {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return ['application/pdf', '.pdf'];
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
const cleanName = v => String(v || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);

function portalHref(purpose, token, req) {
  const page = purpose === 'TRACK' ? 'track' : purpose === 'CSAT' ? 'csat' : purpose === 'HUB' ? 'home' : 'quote';
  const base = (req && req.get && req.get('x-forwarded-proto') && req.get('x-forwarded-host'))
    ? `${req.get('x-forwarded-proto')}://${req.get('x-forwarded-host')}`
    : '';
  return `${base}/portal/${page}.html?token=${encodeURIComponent(token)}`;
}

function absoluteHref(href, req) {
  if (href.startsWith('http')) return href;
  return `${req.protocol}://${req.get('host')}${href}`;
}

async function assertPortalQuote(req, no) {
  const sc = scopeOf(req);
  if (sc.seeAll || !no) return;
  const h = (await (await pool()).request().input('No', sql.NVarChar(30), no)
    .query('SELECT CustomerID, ControlBy, ReferSaleName FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
  if (!h || saleKey(h.ControlBy) === sc.me || saleKey(h.ReferSaleName) === sc.me) return;
  await assertMine(req, h.CustomerID);
}

async function loadLink(token) {
  if (!token || token.length < 16) bad('ลิงก์ไม่ถูกต้อง');
  const r = await (await pool()).request().input('T', sql.Char(32), token).query(`
    SELECT LinkId, Token, Purpose, QNNo, CustomerID, Expires = CONVERT(CHAR(10), Expires, 23),
           RevokedAt, CreatedBy
    FROM dbo.Cust_PortalLink
    WHERE Token = @T`);
  const row = r.recordset[0];
  if (!row || row.RevokedAt) bad('ลิงก์ไม่ถูกต้องหรือถูกยกเลิก');
  if (String(row.Expires) < new Date().toISOString().slice(0, 10)) bad('ลิงก์หมดอายุแล้ว');
  await (await pool()).request().input('Id', sql.BigInt, row.LinkId)
    .query('UPDATE dbo.Cust_PortalLink SET LastAccess = SYSUTCDATETIME() WHERE LinkId = @Id');
  return row;
}

/* ลูกค้าเปิดดูใบทางพอร์ทัล (Qt_QuoteOpen ขั้น 61) : ไม่ให้การบันทึกทำให้หน้าลูกค้าล้ม */
async function markOpen(no) {
  try {
    const r = await (await pool()).request().input('QNNo', sql.NVarChar(30), no).execute('dbo.sp_Qt_QuoteOpened');
    if (r.recordset[0] && r.recordset[0].First) {
      const { logEvent } = require('./workflow');
      await logEvent('CUSTOMER_OPEN', no, null, 'PORTAL');
    }
  } catch (_) { /* ยังไม่ได้ลงขั้น 61 */ }
}

async function quoteSummary(no) {
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.Revision, q.QStatus, s.StatusText, q.QuotationType, q.CustomerID, q.CustomerName,
           q.ContactName, q.ContactTel, q.QuoPrice, q.CurrencyCode, q.Project, q.PriceValidity,
           q.DeliveryTime, q.ControlBy, q.PONo,
           QuoDate = CONVERT(CHAR(10), COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)), 23),
           Accepted = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_CustomerAccept a WHERE a.QNNo = q.QNNo) THEN 1 ELSE 0 END,
           HasPo = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationFile f WHERE f.QNNo = q.QNNo AND f.Kind = 'PO') THEN 1 ELSE 0 END
    FROM dbo.Qt_Quotation q
    JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    WHERE q.QNNo = @No;
    SELECT i.LineNum, i.Description, i.Manufacturer, i.Model, i.SerialNo, i.CalID, i.Qty,
           i.UnitPrice, i.DiscountPct, i.LineStatus
    FROM dbo.Qt_QuotationItem i
    WHERE i.QNNo = @No AND ISNULL(i.LineStatus, '') <> 'CANCEL'
    ORDER BY i.LineNum;`);
  const h = r.recordsets[0][0];
  if (!h) bad('ไม่พบใบเสนอราคา');
  return {
    no: t(h.QNNo), rev: n(h.Revision), st: t(h.QStatus), stText: t(h.StatusText), type: t(h.QuotationType),
    cid: t(h.CustomerID), cust: t(h.CustomerName), contact: t(h.ContactName), tel: t(h.ContactTel),
    amount: n(h.QuoPrice), curr: t(h.CurrencyCode) || 'THB', project: t(h.Project),
    validity: t(h.PriceValidity), delivery: t(h.DeliveryTime), sale: t(h.ControlBy), po: t(h.PONo),
    date: d(h.QuoDate), accepted: !!h.Accepted, hasPo: !!h.HasPo,
    lines: r.recordsets[1].map(l => ({
      ln: n(l.LineNum), desc: t(l.Description), manuf: t(l.Manufacturer), model: t(l.Model),
      sn: t(l.SerialNo), calid: t(l.CalID), qty: n(l.Qty), up: n(l.UnitPrice), disc: n(l.DiscountPct),
      st: t(l.LineStatus),
    })),
  };
}

async function trackSummary(no) {
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, s.StatusText, q.PONo, q.QuotationType,
           QuoDate = CONVERT(CHAR(10), COALESCE(q.InquiryDate, q.SubmitDate), 23),
           SubmitDate = CONVERT(CHAR(10), q.SubmitDate, 23)
    FROM dbo.Qt_Quotation q JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus WHERE q.QNNo = @No;
    SELECT CalID, SerialNo, ReceiveNo, Model, Description, StatusCode,
           Received = CONVERT(CHAR(10), ReceivedDate, 23),
           CalDate = CONVERT(CHAR(10), CalDate, 23),
           CertDate = CONVERT(CHAR(10), CertDate, 23),
           Returned = CONVERT(CHAR(10), ReturnedDate, 23),
           InvoiceNo, InvoiceDate = CONVERT(CHAR(10), InvoiceDate, 23)
    FROM dbo.v_St_Status WHERE QNNo = @No ORDER BY ReceivedDate, CalID;`);
  const h = r.recordsets[0][0];
  if (!h) bad('ไม่พบใบเสนอราคา');
  const instruments = r.recordsets[1].map(x => ({
    calid: t(x.CalID), sn: t(x.SerialNo), rn: t(x.ReceiveNo), model: t(x.Model), desc: t(x.Description),
    status: t(x.StatusCode), received: d(x.Received), calDate: d(x.CalDate), certDate: d(x.CertDate),
    returned: d(x.Returned), invoice: t(x.InvoiceNo), invoiceDate: d(x.InvoiceDate),
  }));
  const steps = [
    { t: 'เสนอราคา', done: !!h.QuoDate },
    { t: 'ส่งลูกค้า', done: !!h.SubmitDate },
    { t: 'ได้ PO', done: !!(h.PONo || !['DRAFT', 'WAIT_PO'].includes(h.QStatus)) },
    { t: 'รับเครื่อง', done: instruments.some(x => x.received) },
    { t: 'สอบเทียบ/ซ่อม', done: instruments.some(x => x.calDate) },
    { t: 'ใบรับรอง', done: instruments.some(x => x.certDate) },
    { t: 'ส่งคืน', done: instruments.some(x => x.returned) },
    { t: 'Invoice', done: instruments.some(x => x.invoice) },
  ];
  return {
    no: t(h.QNNo), cid: t(h.CustomerID), cust: t(h.CustomerName), st: t(h.QStatus), stText: t(h.StatusText),
    type: t(h.QuotationType), po: t(h.PONo), steps, instruments,
  };
}

/* ---------- Public APIs ---------- */
publicRouter.get('/view', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  res.json({
    purpose: t(link.Purpose), qn: t(link.QNNo), cid: t(link.CustomerID),
    expires: d(link.Expires),
    href: portalHref(link.Purpose, link.Token, req),
  });
}));

publicRouter.get('/quote', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (!['QUOTE', 'TRACK', 'HUB'].includes(link.Purpose)) bad('ลิงก์นี้ไม่ใช่สำหรับใบเสนอราคา');
  let no = str(req.query.qn, 30) || link.QNNo;
  if (!no) bad('ลิงก์ไม่มีเลขใบ');
  if (link.Purpose === 'HUB' && link.CustomerID) {
    const own = (await (await pool()).request().input('No', sql.NVarChar(30), no).input('C', sql.NVarChar(20), link.CustomerID)
      .query('SELECT 1 AS ok FROM dbo.Qt_Quotation WHERE QNNo = @No AND CustomerID = @C')).recordset[0];
    if (!own) bad('ใบนี้ไม่ใช่ของลูกค้าในลิงก์');
  } else if (link.QNNo && link.QNNo !== no) bad('เลขใบไม่ตรงลิงก์');
  const q = await quoteSummary(no);
  await markOpen(no);
  res.json({ purpose: link.Purpose, expires: d(link.Expires), quote: q });
}));

publicRouter.post('/accept', wrap(async (req, res) => {
  const b = req.body || {};
  const link = await loadLink(str(b.token, 32));
  if (link.Purpose !== 'QUOTE') bad('ลิงก์นี้ไม่อนุมัติใบได้');
  if (!link.QNNo) bad('ลิงก์ไม่มีเลขใบ');
  const q = (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
    .query(`SELECT QStatus,
            Accepted = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_CustomerAccept a WHERE a.QNNo = @No) THEN 1 ELSE 0 END
            FROM dbo.Qt_Quotation WHERE QNNo = @No`)).recordset[0];
  if (!q) bad('ไม่พบใบเสนอราคา');
  if (['LOST', 'CANCELLED'].includes(q.QStatus)) bad('ใบนี้ปิดแล้ว อนุมัติไม่ได้');
  if (q.Accepted) {
    res.json({ ok: true, already: true, quote: await quoteSummary(link.QNNo) });
    return;
  }
  const note = str(b.note, 500);
  await inTran(async tx => {
    await new sql.Request(tx)
      .input('QNNo', sql.NVarChar(30), link.QNNo)
      .input('Note', sql.NVarChar(500), note)
      .input('LinkId', sql.BigInt, link.LinkId)
      .input('Token', sql.Char(32), link.Token)
      .query(`INSERT dbo.Qt_CustomerAccept (QNNo, Note, LinkId, Token) VALUES (@QNNo, @Note, @LinkId, @Token)`);
    await new sql.Request(tx)
      .input('No', sql.NVarChar(30), link.QNNo)
      .input('Note', sql.NVarChar(500), ('ลูกค้าอนุมัติผ่าน Portal' + (note ? ' · ' + note : '')).slice(0, 500))
      .query(`INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
              SELECT QNNo, QStatus, QStatus, @Note, N'PORTAL' FROM dbo.Qt_Quotation WHERE QNNo = @No`);
  });
  try {
    const { logEvent } = require('./workflow');
    await logEvent('CUSTOMER_ACCEPT', link.QNNo, { note }, 'PORTAL');
  } catch (_) { /* ข้ามถ้ายังไม่มี workflow */ }
  res.json({ ok: true, quote: await quoteSummary(link.QNNo) });
}));

publicRouter.post('/po', express.raw({ type: () => true, limit: MAX_FILE }), wrap(async (req, res) => {
  const token = str(req.query.token, 32);
  const link = await loadLink(token);
  if (link.Purpose !== 'QUOTE') bad('ลิงก์นี้แนบ PO ไม่ได้');
  if (!link.QNNo) bad('ลิงก์ไม่มีเลขใบ');
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) bad('ไม่ได้เลือกไฟล์');
  const kind = sniff(buf);
  if (!kind) bad('รับเฉพาะไฟล์ PDF, PNG หรือ JPG');
  const name = cleanName(req.query.name) || `PO${kind[1]}`;
  const rel = `po/${link.QNNo.replace(/[^A-Za-z0-9-]/g, '_')}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${kind[1]}`;
  const abs = path.join(FILES_DIR, rel);
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  await fs.promises.writeFile(abs, buf, { flag: 'wx' });
  try {
    await (await pool()).request()
      .input('QNNo', sql.NVarChar(30), link.QNNo).input('Kind', sql.VarChar(4), 'PO')
      .input('FileName', sql.NVarChar(200), name).input('StoredPath', sql.NVarChar(400), rel)
      .input('ContentType', sql.VarChar(50), kind[0]).input('SizeBytes', sql.Int, buf.length)
      .input('UserName', sql.NVarChar(100), 'PORTAL')
      .execute('dbo.sp_Qt_AddFile');
  } catch (e) {
    await fs.promises.unlink(abs).catch(() => {});
    throw e;
  }
  try {
    const { logEvent } = require('./workflow');
    await logEvent('CUSTOMER_PO', link.QNNo, { name }, 'PORTAL');
  } catch (_) { /* ข้าม */ }
  res.json({ ok: true, name, quote: await quoteSummary(link.QNNo) });
}));

publicRouter.get('/track', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (link.Purpose !== 'TRACK' && link.Purpose !== 'QUOTE') bad('ลิงก์นี้ไม่ใช่สำหรับติดตามงาน');
  if (!link.QNNo) bad('ลิงก์ไม่มีเลขใบ');
  res.json({ purpose: link.Purpose, expires: d(link.Expires), job: await trackSummary(link.QNNo) });
}));

publicRouter.get('/csat', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (link.Purpose !== 'CSAT') bad('ลิงก์นี้ไม่ใช่แบบประเมิน');
  let cust = link.CustomerID, no = link.QNNo, name = null;
  if (link.QNNo) {
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
      .query('SELECT CustomerID, CustomerName FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    if (!q) bad('ไม่พบใบเสนอราคา');
    cust = q.CustomerID; name = q.CustomerName;
  } else if (cust) {
    const q = (await (await pool()).request().input('C', sql.NVarChar(20), cust)
      .query('SELECT AccountName FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
    name = q && q.AccountName;
  }
  res.json({ purpose: 'CSAT', expires: d(link.Expires), cid: t(cust), cust: t(name), no: t(no) });
}));

publicRouter.post('/csat', wrap(async (req, res) => {
  const b = req.body || {};
  const link = await loadLink(str(b.token, 32));
  if (link.Purpose !== 'CSAT') bad('ลิงก์นี้ไม่ใช่แบบประเมิน');
  let cid = link.CustomerID, no = link.QNNo;
  if (link.QNNo && !cid) {
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
      .query('SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    cid = q && q.CustomerID;
  }
  if (!cid) bad('ลิงก์ไม่มีลูกค้า');
  const overall = num(b.overall, 'คะแนนรวม', 1, 5);
  if (overall == null) bad('กรุณาให้คะแนน 1 ถึง 5');
  await (await pool()).request()
    .input('SurveyDate', sql.Date, new Date())
    .input('CustomerID', sql.NVarChar(20), cid)
    .input('ScoreOverall', sql.TinyInt, overall)
    .input('ScoreSales', sql.TinyInt, b.sales === '' || b.sales == null ? null : num(b.sales, 'คะแนนขาย', 1, 5))
    .input('ScoreNPS', sql.TinyInt, b.nps === '' || b.nps == null ? null : num(b.nps, 'NPS', 0, 10))
    .input('QNNo', sql.NVarChar(30), no)
    .input('Channel', sql.VarChar(10), 'QR')
    .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
    .input('UserName', sql.NVarChar(100), 'PORTAL')
    .execute('dbo.sp_Kpi_SaveCsat');
  res.json({ ok: true });
}));

publicRouter.get('/qr', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  const absolute = absoluteHref(portalHref(link.Purpose, link.Token, req), req);
  const svg = await QRCode.toString(absolute, { type: 'svg', margin: 1, width: 256, errorCorrectionLevel: 'M' });
  res.type('image/svg+xml');
  res.send(svg);
}));

/* เอกสารใบสำหรับพิมพ์ / Save as PDF (โครงเดียวกับ /api/quotation/doc แต่ตัดข้อมูลภายใน) */
publicRouter.get('/doc', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (!['QUOTE', 'TRACK', 'HUB'].includes(link.Purpose)) bad('ลิงก์นี้ดูใบไม่ได้');
  const no = str(req.query.qn, 30) || link.QNNo;
  if (!no) bad('ลิงก์ไม่มีเลขใบ');
  if (link.Purpose === 'HUB' && link.CustomerID) {
    const own = (await (await pool()).request().input('No', sql.NVarChar(30), no).input('C', sql.NVarChar(20), link.CustomerID)
      .query('SELECT 1 AS ok FROM dbo.Qt_Quotation WHERE QNNo = @No AND CustomerID = @C')).recordset[0];
    if (!own) bad('ใบนี้ไม่ใช่ของลูกค้าในลิงก์');
  } else if (link.QNNo && link.QNNo !== no) bad('เลขใบไม่ตรงลิงก์');
  await markOpen(no);
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.Revision, q.QStatus, q.QuotationType, q.CustomerID, q.CustomerName, q.ContactName, q.ContactTel,
           q.CustAddress, q.CustTel, q.CustEmail, q.CustomerReqNo, q.Project, q.FeeType, q.Subject,
           q.PriceValidity, q.DeliveryTime, q.DeliverTo, q.ControlBy, q.CurrencyCode, q.QuoPrice,
           q.SpecialDiscount, q.SpecialDiscountPct, q.DiscountPerItem, q.NoteInItem, q.RemarkReport, q.CreditTerm, q.TermOfPayment,
           QuoDate = CONVERT(CHAR(10), COALESCE(q.SubmitDate, q.InquiryDate, CAST(q.CreatedAt AS DATE)), 23)
    FROM dbo.Qt_Quotation q WHERE q.QNNo = @No;
    SELECT LineNum, Description, Manufacturer, Model, SerialNo, CalID, Qty, UnitPrice, DiscountPct,
           LineStatus, ItemType, CertType, TISI, ANAB, ServiceType, FaultDetail
    FROM dbo.Qt_QuotationItem WHERE QNNo = @No ORDER BY LineNum;`);
  const h = r.recordsets[0][0];
  if (!h) bad('ไม่พบใบเสนอราคา');
  const CREDIT = { CASH: 'Cash', CREDIT: 'Credit', '30D': 'Credit 30 Days' };
  res.json({
    no: t(h.QNNo), rev: n(h.Revision), st: t(h.QStatus), type: t(h.QuotationType),
    date: d(h.QuoDate), cn: t(h.CustomerReqNo), quoteBy: t(h.ControlBy),
    fee: t(h.FeeType) || t(h.Subject) || 'Calibration Fee', project: t(h.Project),
    validity: t(h.PriceValidity), delivery: t(h.DeliveryTime), deliverTo: t(h.DeliverTo),
    cust: t(h.CustomerName), cid: t(h.CustomerID),
    contact: h.ContactName ? h.ContactName + (h.ContactTel ? ' (' + h.ContactTel + ')' : '') : '',
    addr: t(h.CustAddress), telC: t(h.CustTel), email: t(h.CustEmail),
    credit: CREDIT[h.CreditTerm] || 'Credit', term: t(h.TermOfPayment),
    discPerItem: !!h.DiscountPerItem, special: n(h.SpecialDiscount),
    specialMode: h.SpecialDiscountPct == null ? 'baht' : 'pct',
    specialPct: h.SpecialDiscountPct == null ? 0 : n(h.SpecialDiscountPct),
    curr: (t(h.CurrencyCode) || 'THB').trim(), amount: n(h.QuoPrice),
    remark: t(h.RemarkReport), noteItem: t(h.NoteInItem),
    lines: r.recordsets[1].map(l => ({
      ln: n(l.LineNum), desc: t(l.Description), manuf: t(l.Manufacturer), model: t(l.Model),
      sn: t(l.SerialNo), calid: t(l.CalID), qty: n(l.Qty), up: n(l.UnitPrice), disc: n(l.DiscountPct),
      st: t(l.LineStatus), type: t(l.ItemType) || '-', cert: t(l.CertType) || 'Not',
      tisi: t(l.TISI) || 'Not', anab: t(l.ANAB) || 'ANAB', svc: t(l.ServiceType), fault: t(l.FaultDetail),
    })),
  });
}));

publicRouter.get('/certs', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (!link.QNNo && !link.CustomerID) bad('ลิงก์ไม่มีงาน');
  const r = await (await pool()).request()
    .input('No', sql.NVarChar(30), link.QNNo)
    .input('C', sql.NVarChar(20), link.CustomerID)
    .query(`
      SELECT TOP (100) s.CalID, s.CertNo, CertDate = CONVERT(CHAR(10), s.CertDate, 23),
             s.SerialNo, s.Model, s.Description, s.QNNo,
             Sent = (SELECT CONVERT(CHAR(10), MAX(d.SentDate), 23) FROM dbo.St_CertDelivery d
                     WHERE d.CalID = s.CalID AND d.IsVoid = 0)
      FROM dbo.v_St_Status s
      WHERE (@No IS NOT NULL AND s.QNNo = @No)
         OR (@No IS NULL AND @C IS NOT NULL AND s.CustomerID = @C AND s.CertNo IS NOT NULL)
      ORDER BY s.CertDate DESC, s.CalID`);
  res.json({
    rows: r.recordset.filter(x => x.CertNo).map(x => ({
      calid: t(x.CalID), cert: t(x.CertNo), date: d(x.CertDate), sent: d(x.Sent),
      sn: t(x.SerialNo), model: t(x.Model), desc: t(x.Description), qn: t(x.QNNo),
    })),
  });
}));

publicRouter.get('/history', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  let cid = link.CustomerID;
  if (!cid && link.QNNo) {
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
      .query('SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    cid = q && q.CustomerID;
  }
  if (!cid) bad('ลิงก์ไม่มีลูกค้า');
  const r = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
    SELECT TOP (80) l.RecallID, l.CalID, l.Description, l.Model, l.SerialNo,
           LastCert = l.LastCertNo, LastCal = CONVERT(CHAR(10), l.LastCalDate, 23),
           Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus,
           Booked = CASE WHEN EXISTS (SELECT 1 FROM dbo.Cust_PortalBookingItem i JOIN dbo.Cust_PortalBooking b ON b.BookingId = i.BookingId
                                      WHERE i.RecallID = l.RecallID AND b.Status IN ('NEW', 'CONFIRMED')) THEN 1 ELSE 0 END
    FROM dbo.v_Rc_RecallList l
    WHERE l.CustomerID = @C
    ORDER BY ISNULL(l.DueDate, l.LastCalDate) DESC, l.CalID`);
  res.json({
    cid: t(cid),
    rows: r.recordset.map(x => ({
      id: x.RecallID, calid: t(x.CalID), desc: t(x.Description), model: t(x.Model), sn: t(x.SerialNo),
      cert: t(x.LastCert), lastCal: d(x.LastCal), due: d(x.Due), st: t(x.RecallStatus), booked: !!x.Booked,
    })),
  });
}));

publicRouter.get('/hub', wrap(async (req, res) => {
  const link = await loadLink(str(req.query.token, 32));
  if (!['HUB', 'QUOTE', 'TRACK'].includes(link.Purpose)) bad('ลิงก์นี้ไม่ใช่ศูนย์ลูกค้า');
  let cid = link.CustomerID;
  if (!cid && link.QNNo) {
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
      .query('SELECT CustomerID, CustomerName FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    cid = q && q.CustomerID;
  }
  if (!cid) bad('ลิงก์ไม่มีลูกค้า');
  const party = (await (await pool()).request().input('C', sql.NVarChar(20), cid)
    .query('SELECT CustomerNo, AccountName FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
  const quotes = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
    SELECT TOP (40) q.QNNo, q.QStatus, s.StatusText, q.QuoPrice, q.QuotationType,
           D = CONVERT(CHAR(10), COALESCE(q.SubmitDate, q.InquiryDate), 23),
           Accepted = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_CustomerAccept a WHERE a.QNNo = q.QNNo) THEN 1 ELSE 0 END
    FROM dbo.Qt_Quotation q JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
    WHERE q.CustomerID = @C AND q.QStatus NOT IN ('CANCELLED')
    ORDER BY COALESCE(q.SubmitDate, q.InquiryDate) DESC`);
  res.json({
    purpose: link.Purpose, cid: t(cid), cust: t(party && party.AccountName), expires: d(link.Expires),
    quotes: quotes.recordset.map(x => ({
      no: t(x.QNNo), st: t(x.QStatus), stText: t(x.StatusText), amount: money(x.QuoPrice),
      type: t(x.QuotationType), date: d(x.D), accepted: !!x.Accepted,
    })),
  });
}));

/* ลูกค้าขอนัดรอบสอบเทียบ (Portal_Booking.sql) : ลิงก์ HUB / QUOTE / TRACK ของลูกค้านั้น */
async function cidOfLink(link) {
  if (!['HUB', 'QUOTE', 'TRACK'].includes(link.Purpose)) bad('ลิงก์นี้ขอนัดไม่ได้');
  if (link.CustomerID) return link.CustomerID;
  const q = link.QNNo && (await (await pool()).request().input('No', sql.NVarChar(30), link.QNNo)
    .query('SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
  if (!q || !q.CustomerID) bad('ลิงก์ไม่มีลูกค้า');
  return q.CustomerID;
}
const BOOK_MODES = ['PICKUP', 'DROPOFF', 'ONSITE'];

publicRouter.get('/bookings', wrap(async (req, res) => {
  const cid = await cidOfLink(await loadLink(str(req.query.token, 32)));
  const r = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
    SELECT TOP (30) BookingId, PreferDate = CONVERT(CHAR(10), PreferDate, 23), Mode, Status, ConfirmDate = CONVERT(CHAR(10), ConfirmDate, 23),
           StaffNote, Items, CalIDs, CreatedAt = CONVERT(CHAR(10), CreatedAt, 23)
    FROM dbo.v_Cust_PortalBooking WHERE CustomerID = @C ORDER BY BookingId DESC`);
  /* ลูกค้าเห็นเหตุผลเฉพาะตอนยกเลิก (บันทึกอื่นของเจ้าหน้าที่เป็นข้อมูลภายใน) */
  res.json({ rows: r.recordset.map(x => ({
    id: x.BookingId, prefer: d(x.PreferDate), mode: t(x.Mode), status: t(x.Status), confirm: d(x.ConfirmDate),
    note: x.Status === 'CANCELLED' ? t(x.StaffNote) : null, items: x.Items, calids: t(x.CalIDs), created: d(x.CreatedAt),
  })) });
}));

publicRouter.post('/booking', wrap(async (req, res) => {
  const b = req.body || {};
  const link = await loadLink(str(b.token, 32));
  const cid = await cidOfLink(link);
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(x => Number.isInteger(x) && x > 0) : [];
  if (!ids.length) bad('เลือกเครื่องที่ต้องการนัดอย่างน้อย 1 เครื่อง');
  const mode = String(b.mode || '').toUpperCase();
  if (!BOOK_MODES.includes(mode)) bad('เลือกวิธีส่งเครื่อง');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) bad('เลือกวันที่สะดวก');
  const r = await (await pool()).request()
    .input('CustomerID', sql.NVarChar(20), cid).input('LinkId', sql.BigInt, link.LinkId)
    .input('RecallIds', sql.NVarChar(sql.MAX), ids.slice(0, 201).join(','))
    .input('PreferDate', sql.Date, b.date).input('Mode', sql.VarChar(10), mode)
    .input('ContactName', sql.NVarChar(100), str(b.contact, 100)).input('Phone', sql.NVarChar(50), str(b.phone, 50))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .output('BookingId', sql.Int)
    .execute('dbo.sp_Cust_PortalBook');
  res.json({ ok: true, id: r.output.BookingId });
}));

/* ลูกค้าทำเอง (Portal_SelfService.sql ขั้น 50) : ตอบราคาซ่อม และสมัครอบรมรุ่นสาธารณะ */
const selfService = async () => (await (await pool()).request()
  .query("SELECT ok = CASE WHEN OBJECT_ID('dbo.sp_Cust_PortalRepairDecide') IS NULL THEN 0 ELSE 1 END")).recordset[0].ok === 1;

/* ใบซ่อมที่รอลูกค้าตอบราคา + ใบที่ตอบแล้วใน 180 วัน */
publicRouter.get('/repairs', wrap(async (req, res) => {
  const cid = await cidOfLink(await loadLink(str(req.query.token, 32)));
  if (!(await selfService())) return res.json({ rows: [] });
  const r = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
    SELECT TOP (30) j.QNNo, j.Subject, j.QuoPrice, j.Model, j.SerialNo, j.CalID, j.Symptom, j.FoundNote, j.Stage,
           Inq = CONVERT(CHAR(10), j.InquiryDate, 23), x.Decision, x.ContactName, x.Note,
           Decided = CONVERT(CHAR(16), x.CreatedAt, 120)
    FROM dbo.v_Qt_RepairJob j
    LEFT JOIN dbo.Cust_PortalRepairDecision x ON x.QNNo = j.QNNo
    WHERE j.CustomerID = @C AND j.QStatus NOT IN ('LOST', 'CANCELLED')
      AND ((j.Stage = 'QUOTE' AND x.DecisionId IS NULL) OR x.CreatedAt >= DATEADD(DAY, -180, SYSDATETIME()))
    ORDER BY CASE WHEN x.DecisionId IS NULL THEN 0 ELSE 1 END, j.InquiryDate DESC`);
  res.json({ rows: r.recordset.map(x => ({
    no: t(x.QNNo), subject: t(x.Subject), amount: money(x.QuoPrice), model: t(x.Model), sn: t(x.SerialNo), calid: t(x.CalID),
    symptom: t(x.Symptom), found: t(x.FoundNote), date: d(x.Inq), wait: !x.Decision && t(x.Stage) === 'QUOTE',
    decision: t(x.Decision), by: t(x.ContactName), note: t(x.Note), decided: t(x.Decided),
  })) });
}));

publicRouter.post('/repair-decision', wrap(async (req, res) => {
  const b = req.body || {};
  const link = await loadLink(str(b.token, 32));
  const cid = await cidOfLink(link);
  const decision = String(b.decision || '').toUpperCase();
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), str(b.no, 30)).input('CustomerID', sql.NVarChar(20), cid)
    .input('Decision', sql.VarChar(8), decision).input('ContactName', sql.NVarChar(100), str(b.contact, 100))
    .input('Note', sql.NVarChar(500), str(b.note, 500)).input('LinkId', sql.BigInt, link.LinkId).input('Token', sql.Char(32), link.Token)
    .execute('dbo.sp_Cust_PortalRepairDecide');
  try {
    const { logEvent } = require('./workflow');
    await logEvent(decision === 'APPROVE' ? 'CUSTOMER_ACCEPT' : 'CUSTOMER_DECLINE', str(b.no, 30), { repair: true, note: str(b.note, 500) }, 'PORTAL');
  } catch (_) { /* ข้ามถ้ายังไม่มี workflow */ }
  res.json({ ok: true });
}));

/* รุ่นอบรมสาธารณะที่สมัครได้ + ใบสมัครจากพอร์ทัลของลูกค้านี้ */
publicRouter.get('/classes', wrap(async (req, res) => {
  const cid = await cidOfLink(await loadLink(str(req.query.token, 32)));
  if (!(await selfService())) return res.json({ rows: [], mine: [] });
  const r = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
    SELECT ClassNo, CourseCode, CourseName, Start = CONVERT(CHAR(10), StartDate, 23), Finish = CONVERT(CHAR(10), EndDate, 23),
           Venue, SeatsLeft, Price, Days
    FROM dbo.v_Cust_PortalClass ORDER BY StartDate, CourseName;
    SELECT TOP (20) p.RegId, p.ClassNo, c.CourseName, Start = CONVERT(CHAR(10), c.StartDate, 23), g.Amount, g.PayStatus,
           Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee a WHERE a.RegId = p.RegId AND a.Status = 'A'),
           Names = (SELECT STRING_AGG(CONVERT(NVARCHAR(MAX), a.FullName), N', ') FROM dbo.Tr_Attendee a WHERE a.RegId = p.RegId AND a.Status = 'A'),
           ClassStatus = c.Status, Sent = CONVERT(CHAR(10), p.CreatedAt, 23)
    FROM dbo.Cust_PortalTrainReg p
    JOIN dbo.Tr_Registration g ON g.RegId = p.RegId
    JOIN dbo.v_Tr_ClassSummary c ON c.ClassNo = p.ClassNo
    WHERE p.CustomerID = @C ORDER BY p.RegId DESC;`);
  res.json({
    rows: r.recordsets[0].map(x => ({
      no: t(x.ClassNo), code: t(x.CourseCode), course: t(x.CourseName), start: d(x.Start), end: d(x.Finish),
      venue: t(x.Venue), left: x.SeatsLeft, price: money(x.Price), days: x.Days,
    })),
    mine: r.recordsets[1].map(x => ({
      id: x.RegId, no: t(x.ClassNo), course: t(x.CourseName), start: d(x.Start), amount: money(x.Amount), pay: t(x.PayStatus),
      pax: x.Pax, names: t(x.Names), classStatus: t(x.ClassStatus), sent: d(x.Sent),
    })),
  });
}));

publicRouter.post('/training-register', wrap(async (req, res) => {
  const b = req.body || {};
  const link = await loadLink(str(b.token, 32));
  const cid = await cidOfLink(link);
  const names = (Array.isArray(b.names) ? b.names : []).slice(0, 11).map(x => ({
    name: str(x && x.name, 150), position: str(x && x.position, 100), email: str(x && x.email, 150),
  })).filter(x => x.name);
  const r = await (await pool()).request()
    .input('ClassNo', sql.VarChar(20), str(b.classNo, 20)).input('CustomerID', sql.NVarChar(20), cid)
    .input('Names', sql.NVarChar(sql.MAX), JSON.stringify(names))
    .input('ContactName', sql.NVarChar(100), str(b.contact, 100)).input('Phone', sql.NVarChar(50), str(b.phone, 50))
    .input('Email', sql.NVarChar(150), str(b.email, 150)).input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('LinkId', sql.BigInt, link.LinkId)
    .output('RegId', sql.Int)
    .execute('dbo.sp_Cust_PortalTrainRegister');
  res.json({ ok: true, id: r.output.RegId });
}));

/* OTP อีเมล → ได้ HUB token (พอร์ทัลหลายใบโดยไม่ login เต็มรูปแบบ) */
publicRouter.post('/otp-request', wrap(async (req, res) => {
  const email = str((req.body || {}).email, 200);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('อีเมลไม่ถูกต้อง');
  const found = (await (await pool()).request().input('E', sql.NVarChar(200), email).query(`
    SELECT TOP 1 p.CustomerNo, p.AccountName, p.Email
    FROM dbo.Cus_Party p
    WHERE LOWER(LTRIM(RTRIM(p.Email))) = LOWER(@E) AND p.IsActive = 1
    UNION ALL
    SELECT TOP 1 p.CustomerNo, p.AccountName, c.Email
    FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
    WHERE LOWER(LTRIM(RTRIM(c.Email))) = LOWER(@E) AND c.IsActive = 1 AND p.IsActive = 1`)).recordset[0];
  /* ไม่บอกว่ามี/ไม่มีอีเมล เพื่อลดการสำรวจ */
  if (!found) {
    res.json({ ok: true, sent: true });
    return;
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await (await pool()).request()
    .input('Email', sql.NVarChar(200), email.toLowerCase())
    .input('Code', sql.Char(6), code)
    .input('CustomerID', sql.NVarChar(20), found.CustomerNo)
    .query(`INSERT dbo.Cust_PortalOtp (Email, Code, CustomerID, Expires)
            VALUES (@Email, @Code, @CustomerID, DATEADD(MINUTE, 15, SYSUTCDATETIME()))`);
  try {
    const outbox = require('../../tools/outbox');
    await outbox.enqueue('PORTAL_OTP', found.CustomerNo, {
      to: email,
      subject: 'รหัสเข้าพอร์ทัลลูกค้า',
      text: `รหัส OTP ของคุณคือ ${code}\nใช้ได้ 15 นาที\nถ้าไม่ได้ขอรหัสนี้ ให้เพิกเฉยอีเมลฉบับนี้`,
    });
  } catch (_) { /* ถ้าไม่มี outbox ยังคืน ok — โหมดทดสอบอ่านจากตารางไม่ได้ */ }
  const payload = { ok: true, sent: true };
  if (process.env.PORTAL_OTP_DEBUG === '1') payload.debugCode = code;
  res.json(payload);
}));

publicRouter.post('/otp-verify', wrap(async (req, res) => {
  const b = req.body || {};
  const email = str(b.email, 200);
  const code = str(b.code, 6);
  if (!email || !code) bad('กรอกอีเมลและรหัส');
  const row = (await (await pool()).request()
    .input('E', sql.NVarChar(200), email.toLowerCase())
    .input('C', sql.Char(6), code)
    .query(`SELECT TOP 1 OtpId, CustomerID FROM dbo.Cust_PortalOtp
            WHERE Email = @E AND Code = @C AND UsedAt IS NULL AND Expires > SYSUTCDATETIME()
            ORDER BY OtpId DESC`)).recordset[0];
  if (!row) bad('รหัสไม่ถูกต้องหรือหมดอายุ');
  const token = await createLink({ purpose: 'HUB', cid: row.CustomerID, days: 7, userName: 'PORTAL_OTP' });
  await (await pool()).request().input('Id', sql.BigInt, row.OtpId).input('T', sql.Char(32), token)
    .query('UPDATE dbo.Cust_PortalOtp SET UsedAt = SYSUTCDATETIME(), HubToken = @T WHERE OtpId = @Id');
  res.json({
    ok: true, token, purpose: 'HUB',
    href: portalHref('HUB', token, req),
    qr: `/api/portal/qr?token=${encodeURIComponent(token)}`,
  });
}));

/* ---------- Staff mount on /api/crm ---------- */
function mount(router, ctx) {
  const { wrap: w, str: s, bad: b, userOf: u, num: nm } = ctx;

  router.post('/portal-link', w(async (req, res) => {
    const body = req.body || {};
    const purpose = String(body.purpose || 'QUOTE').toUpperCase();
    if (!PURPOSES.includes(purpose)) b('ชนิดลิงก์ไม่ถูกต้อง');
    const qn = s(body.qn || body.no, 30);
    const cid = s(body.cid, 20);
    const days = Math.min(90, Math.max(1, nm(body.days, 'จำนวนวัน', 1, 90) || 14));
    if (!['CSAT', 'HUB'].includes(purpose) && !qn) b('ต้องระบุเลขใบเสนอราคา');
    if (qn) await assertPortalQuote(req, qn);
    else if (cid) await assertMine(req, cid);
    else b('ต้องระบุใบหรือลูกค้า');
    const token = await createLink({ purpose, qn, cid, days, userName: u(req) });
    const href = portalHref(purpose, token, req);
    let notify = null;
    if (body.notify) {
      try {
        notify = await notifyPortalLink({ qn, cid, purpose, token, href, req, to: s(body.to, 200) });
      } catch (e) { notify = { ok: false, error: e.message }; }
    }
    res.json({
      ok: true, token, purpose, href, notify,
      qr: `/api/portal/qr?token=${encodeURIComponent(token)}`,
      expiresDays: days,
    });
  }));

  router.get('/portal-links', w(async (req, res) => {
    const qn = s(req.query.qn || req.query.no, 30);
    if (!qn) b('ต้องระบุเลขใบ');
    await assertPortalQuote(req, qn);
    const r = await (await pool()).request().input('No', sql.NVarChar(30), qn).query(`
      SELECT LinkId, Token, Purpose, Expires = CONVERT(CHAR(10), Expires, 23),
             CreatedAt = CONVERT(CHAR(16), CreatedAt, 120), CreatedBy,
             RevokedAt = CONVERT(CHAR(16), RevokedAt, 120),
             LastAccess = CONVERT(CHAR(16), LastAccess, 120)
      FROM dbo.Cust_PortalLink WHERE QNNo = @No ORDER BY LinkId DESC`);
    res.json({
      rows: r.recordset.map(x => ({
        id: Number(x.LinkId), token: t(x.Token), purpose: t(x.Purpose),
        expires: d(x.Expires), at: t(x.CreatedAt), by: t(x.CreatedBy),
        revoked: t(x.RevokedAt), last: t(x.LastAccess),
        href: portalHref(x.Purpose, x.Token, req),
        qr: `/api/portal/qr?token=${encodeURIComponent(x.Token)}`,
      })),
    });
  }));

  router.post('/portal-revoke', w(async (req, res) => {
    const id = nm((req.body || {}).id, 'ลิงก์', 1) || b('ไม่ระบุลิงก์');
    const row = (await (await pool()).request().input('Id', sql.BigInt, id)
      .query('SELECT QNNo FROM dbo.Cust_PortalLink WHERE LinkId = @Id')).recordset[0];
    if (!row) b('ไม่พบลิงก์');
    if (row.QNNo) await assertPortalQuote(req, row.QNNo);
    await (await pool()).request().input('Id', sql.BigInt, id)
      .query('UPDATE dbo.Cust_PortalLink SET RevokedAt = SYSUTCDATETIME() WHERE LinkId = @Id AND RevokedAt IS NULL');
    res.json({ ok: true });
  }));
}

async function notifyPortalLink({ qn, cid, purpose, token, href, req, to }) {
  let email = to;
  let name = null;
  if (!email && qn) {
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), qn).query(`
      SELECT CustomerName, CustEmail, CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No`)).recordset[0];
    email = q && t(q.CustEmail);
    name = q && t(q.CustomerName);
    cid = cid || (q && q.CustomerID);
  }
  if (!email && cid) {
    const p = (await (await pool()).request().input('C', sql.NVarChar(20), cid)
      .query('SELECT AccountName, Email FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
    email = p && t(p.Email);
    name = name || (p && t(p.AccountName));
  }
  const abs = req ? absoluteHref(href || portalHref(purpose, token, req), req) : href;
  const subject = purpose === 'TRACK' ? `ติดตามงาน ${qn || ''}`.trim()
    : purpose === 'CSAT' ? 'แบบประเมินความพึงพอใจ'
    : purpose === 'HUB' ? 'พอร์ทัลลูกค้า'
    : `ใบเสนอราคา ${qn || ''}`.trim();
  const text = [
    name ? `เรียน ${name}` : 'เรียน ลูกค้า',
    '',
    purpose === 'TRACK' ? 'ติดตามสถานะงานได้ที่ลิงก์นี้:'
      : purpose === 'CSAT' ? 'กรุณาประเมินความพึงพอใจที่ลิงก์นี้:'
      : purpose === 'HUB' ? 'เข้าดูใบเสนอราคาและสถานะงานได้ที่:'
      : 'ดูใบเสนอราคา อนุมัติ และแนบ PO ได้ที่ลิงก์นี้:',
    abs,
    '',
    'ลิงก์นี้มีอายุจำกัด หากมีข้อสงสัยติดต่อทีมขายของท่าน',
  ].join('\n');
  const outbox = require('../../tools/outbox');
  await outbox.enqueue('PORTAL_LINK', qn || cid || token, { to: email || null, subject, text, href: abs, purpose });
  return { ok: true, to: email || null, subject };
}

module.exports = {
  publicRouter, mount, portalHref, ensureQuoteLink, createLink, notifyPortalLink, absoluteHref,
};
