/* API หน้าจอ Quotation List และ Quotation Calibration
   อ่าน : v_Qt_QuotationList, ตาราง Qt_ และ view ของ Recall / ทะเบียนลูกค้า
   เขียน : เรียก stored procedure ใน Quotation_List.sql / Quotation_Calibration.sql เท่านั้น

   สถานะที่หน้าจอใช้ (UI) <-> สถานะในฐาน (Qt_Status)
     DRAFT=DRAFT  WAIT=WAIT_PO  PARTIAL=PARTIAL_PO  PO=PO_RECEIVED  JOB=JOB_RECEIVED  INV=INVOICED  LOST=LOST  CANCEL=CANCELLED */
const express = require('express');
const { sql, pool } = require('../db');
const { bad, userOf, str, date, num, inTran, wrap } = require('./util');

const router = express.Router();

const DB2UI = { DRAFT: 'DRAFT', WAIT_PO: 'WAIT', PARTIAL_PO: 'PARTIAL', PO_RECEIVED: 'PO', JOB_RECEIVED: 'JOB', INVOICED: 'INV', LOST: 'LOST', CANCELLED: 'CANCEL' };
const UI2DB = Object.fromEntries(Object.entries(DB2UI).map(([d, u]) => [u, d]));
UI2DB.SUBMIT = 'WAIT_PO';                       // หน้า Calibration เรียก "ส่งแล้ว รอ PO" ว่า SUBMIT
const SETTABLE = ['DRAFT', 'WAIT', 'PO', 'JOB', 'LOST', 'CANCEL'];   // PARTIAL / INV คำนวณจากรายบรรทัด
const LINE_ST  = ['SUBMIT', 'PO', 'JOB', 'INV', 'LOST', 'CANCEL'];
const CHANNELS = ['PHONE', 'EMAIL', 'LINE', 'VISIT', 'OTHER'];
const FRESULTS = ['CONSIDER', 'BUDGET_WAIT', 'PO_SOON', 'REVISE', 'NO_ANSWER', 'PO_RECEIVED', 'LOST'];
const MODES    = { qn: 'QN', all: 'ALL', rn: 'RN', item: 'ITEM' };
const CREDIT   = { 'Cash': 'CASH', 'Credit': 'CREDIT', 'Post Cheque': 'POST_CHEQUE' };
const CREDIT_UI = Object.fromEntries(Object.entries(CREDIT).map(([u, d]) => [d, u]));
const QN_RE    = /^[A-Za-z0-9\-\/._ ]{1,30}$/;

const d10 = c => `CONVERT(CHAR(10), ${c}, 23)`;
const qn = v => { v = str(v, 30); if (!v || !QN_RE.test(v)) bad('เลขที่ใบเสนอราคาไม่ถูกต้อง'); return v; };
const money = v => (v == null ? null : Number(v));
const splitRN = s => [...new Set(String(s || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean))];
const toInt = v => (v == null || v === '' ? null : Math.round(Number(v)) || 0);

/* ---------------------------------------------------------------------
   GET /api/quotation/lookups   ข้อมูลประกอบที่ทั้ง 2 หน้าใช้ : Sale, ลูกค้า, เหตุผลไม่ได้งาน, ข้อความสำเร็จรูป
   --------------------------------------------------------------------- */
router.get('/lookups', wrap(async (req, res) => {
  const r = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = ${d10('CAST(GETDATE() AS DATE)')}, Db = DB_NAME();

    IF OBJECT_ID('tempdb..#qt_sale') IS NOT NULL DROP TABLE #qt_sale;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_sale (SaleName NVARCHAR(100) PRIMARY KEY);
    INSERT #qt_sale SELECT DISTINCT ControlBy FROM dbo.Qt_Quotation WHERE NULLIF(ControlBy, N'') IS NOT NULL;
    IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL
        EXEC sp_executesql N'INSERT #qt_sale SELECT SaleName FROM dbo.Kpi_SalesPerson p WHERE IsActive = 1 AND NOT EXISTS (SELECT 1 FROM #qt_sale s WHERE s.SaleName = p.SaleName)';
    SELECT SaleName FROM #qt_sale ORDER BY SaleName;

    /* ลูกค้า : ชื่อจากทะเบียนลูกค้า (Cus_Party) ก่อน แล้วใบเสนอราคาล่าสุด แล้วเครื่องใน Recall */
    IF OBJECT_ID('tempdb..#qt_cust') IS NOT NULL DROP TABLE #qt_cust;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_cust (CustomerID NVARCHAR(20), CustomerName NVARCHAR(255), Pr TINYINT, D DATETIME2(0));
    INSERT #qt_cust SELECT CustomerID, CustomerName, 2, CreatedAt FROM dbo.Qt_Quotation WHERE CustomerID IS NOT NULL;
    INSERT #qt_cust SELECT DISTINCT CustomerID, EndUserName, 3, NULL FROM dbo.Rc_Equipment WHERE CustomerID IS NOT NULL AND EndUserName IS NOT NULL;
    IF COL_LENGTH('dbo.Cus_Party', 'LegacyCustomerID') IS NOT NULL
        EXEC sp_executesql N'INSERT #qt_cust SELECT LegacyCustomerID, AccountName, 1, NULL FROM dbo.Cus_Party WHERE LegacyCustomerID IS NOT NULL';
    SELECT CustomerID, CustomerName FROM (
        SELECT CustomerID, CustomerName, n = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY Pr, D DESC) FROM #qt_cust) x
    WHERE n = 1 ORDER BY CustomerID;

    SELECT ReasonCode, ReasonText FROM dbo.Rc_CancelReason ORDER BY ReasonCode;
    IF OBJECT_ID('dbo.Qt_NoteTemplate') IS NOT NULL SELECT Title, NoteText FROM dbo.Qt_NoteTemplate WHERE IsActive = 1 ORDER BY NoteID;
    ELSE SELECT Title = N'', NoteText = N'' WHERE 1 = 0;
    SELECT Drafts = (SELECT COUNT(*) FROM dbo.Rc_NewQuotation WHERE QStatus = 'DRAFT');`);
  const [[h], sales, custs, reasons, notes, [dr]] = r.recordsets;
  res.json({
    asof: h.AsOf, db: h.Db,
    sale: sales.map(s => s.SaleName),
    cust: custs.map(c => [c.CustomerID, c.CustomerName]),
    reasons: Object.fromEntries(reasons.map(x => [x.ReasonCode, x.ReasonText])),
    notes: Object.fromEntries(notes.map(x => [x.Title, x.NoteText])),
    drafts: dr.Drafts,
  });
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/data   หน้า Quotation List : ทุกใบ + เครื่องในใบ + บันทึกการติดตาม (โหลดครั้งเดียว กรองในเบราว์เซอร์)
   ?year=26  จำกัดปีของเลข QN ตั้งแต่ปีนี้ (ถ้าข้อมูลจริงมีหลายปีจนช้า)
   --------------------------------------------------------------------- */
router.get('/data', wrap(async (req, res) => {
  const fromYear = req.query.year ? 2000 + (parseInt(req.query.year, 10) % 100) : null;
  const r = (await pool()).request();
  r.input('Y', sql.Int, fromYear);
  const q = await r.query(`
    SET NOCOUNT ON;
    SELECT l.QNNo, l.CustomerID, l.CustomerName, Inq = ${d10('l.InquiryDate')}, Sub = ${d10('l.SubmitDate')}, Due = ${d10('l.DueDate')},
           l.QuoPrice, l.QStatus, l.SourceType, l.PONo, PODate = ${d10('l.PODate')}, l.OrderReceived, l.RequestNo, l.Remarks, l.OrderNo,
           l.LostReasonCode, l.LostReason, l.ContactName, l.ContactTel, l.InvoiceNo, InvDate = ${d10('l.InvoiceDate')},
           l.QuotationType, l.Subject, l.CurrencyCode, l.ControlBy, Legacy = CASE WHEN q.CreatedBy = N'CalLAB' THEN 1 ELSE 0 END
    FROM dbo.v_Qt_QuotationList l JOIN dbo.Qt_Quotation q ON q.QNNo = l.QNNo
    WHERE @Y IS NULL OR l.QNYear >= @Y;

    SELECT i.QNNo, i.CalID, i.Description, i.SerialNo, Cert = r.LastCertNo, i.OldReceiveNo, Due = ${d10('i.DueDate')},
           i.LineTotal, i.NewReceiveNo, i.Model, i.Manufacturer, Cal = ${d10('r.LastCalDate')}, i.RecallID, i.LineStatus, i.OldQNNo
    FROM dbo.Qt_QuotationItem i
    JOIN dbo.Qt_Quotation q ON q.QNNo = i.QNNo
    LEFT JOIN dbo.v_Rc_RecallList r ON r.RecallID = i.RecallID
    WHERE @Y IS NULL OR q.QNYear >= @Y
    ORDER BY i.QNNo, i.LineNum;

    SELECT g.QNNo, D = ${d10('g.ContactDate')}, g.Channel, g.ResultCode, NextD = ${d10('g.NextFollowDate')}, g.ContactName, g.Note, g.CreatedBy,
           Created = CONVERT(VARCHAR(19), g.CreatedAt, 126)
    FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo
    WHERE @Y IS NULL OR q.QNYear >= @Y
    ORDER BY g.ContactDate, g.LogID;`);
  const [quotes, items, logs] = q.recordsets;

  /* ลดขนาด : รายการเครื่องอ้างใบด้วยลำดับ และเก็บ Description / ยี่ห้อเป็นพจนานุกรม */
  const qi = new Map(quotes.map((x, i) => [x.QNNo, i]));
  const dict = () => { const m = new Map(), a = []; return { a, id: v => { v = v || ''; if (!m.has(v)) { m.set(v, a.length); a.push(v); } return m.get(v); } }; };
  const D = dict(), M = dict();
  res.json({
    q: quotes.map(x => [x.QNNo, x.CustomerID || '', x.CustomerName, x.Inq, x.Sub, x.Due, money(x.QuoPrice), DB2UI[x.QStatus] || x.QStatus,
      x.SourceType, x.PONo || '', x.PODate, money(x.OrderReceived), x.RequestNo || '', x.Remarks || '', x.OrderNo || '',
      x.LostReasonCode || '', x.ContactName || '', x.ContactTel || '', x.InvoiceNo || '', x.InvDate, x.QuotationType || '',
      x.Subject || '', x.CurrencyCode || 'THB', x.ControlBy || '', x.Legacy, x.LostReason || '']),
    it: items.filter(x => qi.has(x.QNNo)).map(x => [qi.get(x.QNNo), x.CalID || '', D.id(x.Description), x.SerialNo || '', x.Cert || '',
      x.OldReceiveNo || '', x.Due, money(x.LineTotal), x.NewReceiveNo || '', x.Model || '', M.id(x.Manufacturer), x.Cal, x.RecallID, x.LineStatus, x.OldQNNo || '']),
    desc: D.a, manuf: M.a,
    logs: logs.filter(x => qi.has(x.QNNo)).map(x => ({ no: x.QNNo, date: x.D, ch: x.Channel, res: x.ResultCode, next: x.NextD || '',
      who: x.ContactName || '', note: x.Note || '', by: x.CreatedBy || '', created: x.Created })),
  });
}));

/* GET /api/quotation/numbers   เลข QN ทั้งหมด (ใหม่ไปเก่า) สำหรับช่องเปิด QN และปุ่ม ◀ ▶ */
router.get('/numbers', wrap(async (req, res) => {
  const r = await (await pool()).request().query(`
    SELECT QNNo FROM dbo.Qt_Quotation
    ORDER BY QNYear DESC, TRY_CONVERT(INT, SUBSTRING(QNNo, 3, CHARINDEX('/', QNNo + '/') - 3)) DESC, QNNo DESC`);
  res.json(r.recordset.map(x => x.QNNo));
}));

/* GET /api/quotation/hist?no=   ประวัติสถานะของใบ */
router.get('/hist', wrap(async (req, res) => {
  const r = await (await pool()).request().input('No', sql.NVarChar(30), qn(req.query.no)).query(`
    SELECT D = ${d10('ChangedAt')}, FromStatus, ToStatus, Note, ChangedBy FROM dbo.Qt_StatusHist WHERE QNNo = @No ORDER BY ChangedAt, HistID`);
  res.json(r.recordset.map(histRow));
}));
function histRow(h) {
  const t = h.FromStatus && h.FromStatus !== h.ToStatus ? `${h.FromStatus} → ${h.ToStatus}` : h.FromStatus ? '' : h.ToStatus;
  return { d: h.D, t: [t, h.Note].filter(Boolean).join(' · '), by: h.ChangedBy || '' };
}

/* ---------------------------------------------------------------------
   POST /api/quotation/save   ฟอร์มแก้ไขในหน้า Quotation List (no ว่าง = เพิ่มใบใหม่)
   sp_Qt_Save (ข้อมูลหัวใบ) -> เลข RN ใน Qt_QuotationRN -> sp_Qt_SetStatus ถ้าเปลี่ยนสถานะ
   --------------------------------------------------------------------- */
router.post('/save', wrap(async (req, res) => {
  const b = req.body || {};
  const no = b.no ? qn(b.no) : null;
  const st = b.st || 'DRAFT'; if (!SETTABLE.includes(st)) bad('สถานะไม่ถูกต้อง');
  const f = {
    CustomerID: str(b.custId, 20), CustomerName: str(b.custName, 255) || bad('กรุณาระบุลูกค้า'),
    InquiryDate: date(b.inq, 'Received Inquiry Date'), SubmitDate: date(b.sub, 'Submit Date'), DueDate: date(b.due, 'Due Date'),
    QuotationType: str(b.type, 30) || 'Calibration', Subject: str(b.subject, 255),
    QuoPrice: num(b.amount, 'Quotation Price', 0) || 0, CurrencyCode: str(b.curr, 3) || 'THB',
    ControlBy: str(b.sale, 100), PONo: str(b.po, 50), PODate: date(b.poDate, 'PO Date'),
    OrderReceived: num(b.order, 'Order Received', 0) || null, OrderNo: str(b.orderNo, 50), Remarks: str(b.remark, 1000),
    ContactName: str(b.contact, 150), ContactTel: str(b.tel, 50), InvoiceNo: str(b.invNo, 30), InvoiceDate: date(b.invDate, 'Invoice Date'),
  };
  const rns = splitRN(b.reqNo); if (rns.some(x => x.length > 30)) bad('เลข RN ยาวเกิน 30 ตัวอักษร');
  if (st === 'PO' && !f.PONo) bad("สถานะ 'ได้ PO แล้ว' ต้องใส่ PO No.");
  if (st === 'JOB' && !rns.length) bad("สถานะ 'รับงานแล้ว' ต้องใส่ Request No. (RN)");
  const reason = st === 'LOST' ? (str(b.lostReason, 20) || bad('กรุณาเลือกเหตุผลที่ไม่ได้งาน')) : null;
  const user = userOf(req);

  const out = await inTran(async tx => {
    let old = null, oldReason = null;
    if (no) {
      const o = (await new sql.Request(tx).input('No', sql.NVarChar(30), no)
        .query('SELECT QStatus, LostReasonCode FROM dbo.Qt_Quotation WITH (UPDLOCK) WHERE QNNo = @No')).recordset[0];
      if (!o) bad('ไม่พบใบเสนอราคา ' + no);
      old = o.QStatus; oldReason = o.LostReasonCode;
    }
    const r = new sql.Request(tx);
    r.output('QNNo', sql.NVarChar(30), no);
    const T = { CustomerID: sql.NVarChar(20), CustomerName: sql.NVarChar(255), InquiryDate: sql.Date, SubmitDate: sql.Date, DueDate: sql.Date,
      QuotationType: sql.NVarChar(30), Subject: sql.NVarChar(255), QuoPrice: sql.Decimal(18, 2), CurrencyCode: sql.Char(3), ControlBy: sql.NVarChar(100),
      PONo: sql.NVarChar(50), PODate: sql.Date, OrderReceived: sql.Decimal(18, 2), OrderNo: sql.NVarChar(50), Remarks: sql.NVarChar(1000),
      ContactName: sql.NVarChar(150), ContactTel: sql.NVarChar(50), InvoiceNo: sql.NVarChar(30), InvoiceDate: sql.Date };
    for (const k in T) r.input(k, T[k], f[k]);
    r.input('UserName', sql.NVarChar(100), user);
    const saved = (await r.execute('dbo.sp_Qt_Save')).output.QNNo;

    /* Request No. (RN) : ชุดที่กรอกแทนของเดิม */
    await new sql.Request(tx).input('No', sql.NVarChar(30), saved).input('L', sql.NVarChar(sql.MAX), JSON.stringify(rns)).query(`
      DELETE dbo.Qt_QuotationRN WHERE QNNo = @No AND ReceiveNo NOT IN (SELECT value FROM OPENJSON(@L));
      INSERT dbo.Qt_QuotationRN (QNNo, ReceiveNo, RecDate)
      SELECT @No, j.value, CAST(GETDATE() AS DATE) FROM OPENJSON(@L) j
      WHERE NOT EXISTS (SELECT 1 FROM dbo.Qt_QuotationRN x WHERE x.QNNo = @No AND x.ReceiveNo = j.value);`);

    const dbSt = UI2DB[st];
    if (dbSt !== (old || 'DRAFT') || (st === 'LOST' && reason !== oldReason)) {
      await setStatus(tx, saved, { st, po: f.PONo, poDate: f.PODate, order: f.OrderReceived, rn: rns[0], reason, user });
    }
    return saved;
  });
  res.json({ ok: true, no: out });
}));

async function setStatus(tx, no, o) {
  await new sql.Request(tx)
    .input('QNNo', sql.NVarChar(30), no).input('NewStatus', sql.VarChar(12), UI2DB[o.st])
    .input('PONo', sql.NVarChar(50), o.st === 'PO' ? o.po : null).input('PODate', sql.Date, o.st === 'PO' ? o.poDate : null)
    .input('OrderReceived', sql.Decimal(18, 2), o.st === 'PO' ? o.order : null)
    .input('ReceiveNo', sql.NVarChar(30), o.st === 'JOB' ? o.rn : null)
    .input('ReasonCode', sql.VarChar(20), o.st === 'LOST' ? o.reason : null)
    .input('Note', sql.NVarChar(500), o.note || null).input('UserName', sql.NVarChar(100), o.user)
    .execute('dbo.sp_Qt_SetStatus');
}

/* ---------------------------------------------------------------------
   POST /api/quotation/status   { no, st, po, poDate, order, rn, reason, note, log }
   ปุ่ม ส่งลูกค้าแล้ว / ได้รับ PO / รับเครื่อง / ไม่ได้งาน / ยกเลิก   (log = เพิ่มบันทึกการติดตาม "ไม่ได้งาน" ด้วย)
   --------------------------------------------------------------------- */
router.post('/status', wrap(async (req, res) => {
  const b = req.body || {}, no = qn(b.no);
  const st = UI2DB[b.st] && SETTABLE.concat('SUBMIT').includes(b.st) ? (b.st === 'SUBMIT' ? 'WAIT' : b.st) : bad('สถานะไม่ถูกต้อง');
  const o = { st, po: str(b.po, 50), poDate: date(b.poDate, 'PO Date'), order: num(b.order, 'Order Received', 0), rn: str(b.rn, 30),
    reason: str(b.reason, 20), note: str(b.note, 500), user: userOf(req) };
  if (st === 'PO' && !o.po) bad('กรุณาใส่ PO No.');
  if (st === 'JOB' && !o.rn) bad('กรุณาใส่ RN');
  if (st === 'LOST' && !o.reason) bad('กรุณาเลือกเหตุผลที่ไม่ได้งาน');
  await inTran(async tx => {
    await setStatus(tx, no, o);
    if (st === 'LOST' && b.log) {
      await new sql.Request(tx).input('QNNo', sql.NVarChar(30), no).input('ContactDate', sql.Date, new Date())
        .input('Channel', sql.VarChar(10), 'OTHER').input('ResultCode', sql.VarChar(20), 'LOST')
        .input('Note', sql.NVarChar(500), o.note).input('UserName', sql.NVarChar(100), o.user)
        .execute('dbo.sp_Qt_AddFollowUp');
    }
  });
  res.json({ ok: true });
}));

/* POST /api/quotation/followup   { no, date, ch, res, next, who, note }   บันทึกการติดตาม */
router.post('/followup', wrap(async (req, res) => {
  const b = req.body || {}, no = qn(b.no);
  const d = date(b.date, 'วันที่ติดต่อ') || bad('กรุณาใส่วันที่');
  if (!CHANNELS.includes(b.ch)) bad('ช่องทางไม่ถูกต้อง');
  if (!FRESULTS.includes(b.res)) bad('ผลการติดตามไม่ถูกต้อง');
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no).input('ContactDate', sql.Date, d).input('Channel', sql.VarChar(10), b.ch)
    .input('ResultCode', sql.VarChar(20), b.res).input('ContactName', sql.NVarChar(150), str(b.who, 150))
    .input('Note', sql.NVarChar(500), str(b.note, 500)).input('NextFollowDate', sql.Date, date(b.next, 'วันนัดติดตาม'))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_AddFollowUp');
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/recall-candidates?cid=&from=&to=   เครื่องของลูกค้าที่ยังไม่กลับมาสอบเทียบ (Due ในช่วง)
   InQNNo = QN ที่ยังใช้งานอยู่ซึ่งมีเครื่องนี้แล้ว
   --------------------------------------------------------------------- */
router.get('/recall-candidates', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
  const r = await (await pool()).request().input('Cid', sql.NVarChar(20), cid)
    .input('From', sql.Date, date(req.query.from, 'from')).input('To', sql.Date, date(req.query.to, 'to')).query(`
    SELECT l.RecallID, l.CalID, l.Description, l.Manuf, l.Model, l.SerialNo, Due = ${d10('l.DueDate')}, l.RecallStatus,
           l.LastReceiveNo, l.LastQNNo, l.SaleName, l.ItemPrice,
           InQNNo = (SELECT TOP 1 qi.QNNo FROM dbo.Qt_QuotationItem qi JOIN dbo.Qt_Quotation q ON q.QNNo = qi.QNNo
                     WHERE qi.RecallID = l.RecallID AND q.QStatus NOT IN ('LOST','CANCELLED'))
    FROM dbo.v_Rc_RecallList l
    WHERE l.CustomerID = @Cid AND l.RecallStatus NOT IN ('RECEIVED','CANCELLED')
      AND (@From IS NULL OR l.DueDate >= @From) AND (@To IS NULL OR l.DueDate <= @To)
    ORDER BY l.DueDate, l.CalID`);
  res.json(r.recordset.map(x => ({ id: x.RecallID, calid: x.CalID, desc: x.Description || '', manuf: x.Manuf || '', model: x.Model || '',
    sn: x.SerialNo || '', due: x.Due, st: x.RecallStatus, rn: x.LastReceiveNo || '', oldqn: x.LastQNNo || '', sale: x.SaleName || '',
    price: money(x.ItemPrice) || 0, inQn: x.InQNNo || '' })));
}));

/* POST /api/quotation/from-recall   { ids, mode: qn|all|rn|item }   สร้างใบเสนอราคาจากงาน Recall */
router.post('/from-recall', wrap(async (req, res) => {
  const b = req.body || {}, mode = MODES[b.mode] || bad('รูปแบบการแยกใบไม่ถูกต้อง');
  if (!Array.isArray(b.ids) || !b.ids.length) bad('ไม่ได้เลือกเครื่อง');
  const ids = [...new Set(b.ids.map(Number))];
  if (ids.some(n => !Number.isInteger(n) || n <= 0) || ids.length > 5000) bad('รายการเครื่องไม่ถูกต้อง');
  const r = await (await pool()).request().input('RecallIDs', sql.NVarChar(sql.MAX), ids.join(','))
    .input('SplitMode', sql.VarChar(4), mode).input('CreatedBy', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_CreateFromRecall');
  res.json({ ok: true, created: r.recordset.map(x => x.QNNo) });
}));

/* POST /api/quotation/import-recall-drafts   นำเข้าใบร่างทั้งหมดที่สร้างในหน้า Recall  (ใบละ transaction : ใบที่นำเข้าไม่ได้ข้ามไป) */
router.post('/import-recall-drafts', wrap(async (req, res) => {
  const p = await pool();
  const drafts = (await p.request().query("SELECT NewQNNo FROM dbo.Rc_NewQuotation WHERE QStatus = 'DRAFT' ORDER BY NewQNNo")).recordset;
  const created = [], skipped = [];
  for (const d of drafts) {
    try {
      const r = await p.request().input('NewQNNo', sql.NVarChar(30), d.NewQNNo).input('UserName', sql.NVarChar(100), userOf(req))
        .execute('dbo.sp_Qt_ImportRecallDraft');
      created.push(...(r.recordset || []).map(x => x.QNNo));
    } catch (e) {
      if (!(e.number >= 50000 && e.number < 60000)) throw e;
      skipped.push({ draft: d.NewQNNo, why: e.message });
    }
  }
  res.json({ ok: true, created, skipped });
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/doc?no=   ใบเสนอราคาทั้งใบสำหรับหน้า Quotation Calibration
   --------------------------------------------------------------------- */
router.get('/doc', wrap(async (req, res) => {
  const no = qn(req.query.no);
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.*, Inq = ${d10('q.InquiryDate')}, Sub = ${d10('q.SubmitDate')}, DueD = ${d10('q.DueDate')} FROM dbo.Qt_Quotation q WHERE q.QNNo = @No;
    SELECT i.*, DueD = ${d10('i.DueDate')}, POD = ${d10('i.PODate')}, FcD = ${d10('i.ForecastDate')}, InvD = ${d10('i.InvoiceDate')}
    FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;
    SELECT D = ${d10('ContactDate')}, Channel, ResultCode, NextD = ${d10('NextFollowDate')}, ContactName, Note, CreatedBy
    FROM dbo.Qt_FollowUpLog WHERE QNNo = @No ORDER BY ContactDate, LogID;
    SELECT D = ${d10('ChangedAt')}, FromStatus, ToStatus, Note, ChangedBy FROM dbo.Qt_StatusHist WHERE QNNo = @No ORDER BY ChangedAt, HistID;
    SELECT Revision, QuoPrice, LinesJson, D = ${d10('CreatedAt')} FROM dbo.Qt_QuotationRevision WHERE QNNo = @No ORDER BY Revision;
    SELECT *, OnD = ${d10('OnSiteDate')} FROM dbo.Qt_CostDetail WHERE QNNo = @No;`);
  const [[h], lines, logs, hist, revs, [c]] = r.recordsets;
  if (!h) bad('ไม่พบใบเสนอราคา ' + no);
  const n = v => (v == null ? 0 : Number(v));
  res.json({
    no: h.QNNo, rev: h.Revision, st: DB2UI[h.QStatus] || h.QStatus, legacy: h.CreatedBy === 'CalLAB',
    date: (h.QStatus === 'DRAFT' ? h.Inq : h.Sub) || h.Inq || h.Sub || '', cn: h.CustomerReqNo || '',
    branch: h.Branch || '', sender: h.Sender || '', quoteBy: h.ControlBy || '', appr: h.ApprovedBy || '',
    recall: h.SourceType === 'R', ref: !!h.IsReference, refNo: h.RefQNNo || '',
    fee: h.FeeType || h.Subject || 'Calibration Fee', project: h.Project || '', referSale: h.ReferSaleName || '',
    validity: h.PriceValidity || '', delivery: h.DeliveryTime || '', deliverTo: h.DeliverTo || '',
    cust: h.CustomerName, cid: h.CustomerID || '',
    contact: h.ContactName ? h.ContactName + (h.ContactTel ? ' (' + h.ContactTel + ')' : '') : '',
    addr: h.CustAddress || '', telC: h.CustTel || '', email: h.CustEmail || '', reference: h.CustomerRef || '',
    credit: CREDIT_UI[h.CreditTerm] || 'Credit', due: h.DueD || '', term: h.TermOfPayment || '',
    discPerItem: !!h.DiscountPerItem, special: n(h.SpecialDiscount), curr: (h.CurrencyCode || 'THB').trim(),
    cnFile: h.CustomerReqFile || '', poFile: h.POFile || '', remark: h.RemarkReport || '', noteItem: h.NoteInItem || '',
    internalRemark: h.Remarks || '', amount: n(h.QuoPrice), hasCost: !!c,
    lines: lines.map(l => ({ ln: l.LineNum, k: l.RecallID || null,
      rc: l.RecallID ? { calid: l.CalID || '', due: l.DueD || '', rn: l.OldReceiveNo || '', oldqn: l.OldQNNo || '' } : null,
      desc: l.Description || '', manuf: l.Manufacturer || '', model: l.Model || '', sn: l.SerialNo || '',
      disc: n(l.DiscountPct), qty: n(l.Qty), up: n(l.UnitPrice), last: l.LastPrice == null ? null : n(l.LastPrice),
      tisi: l.TISI || 'Not', anab: l.ANAB || 'ANAB', type: l.ItemType || '-', cert: l.CertType || 'Not',
      st: l.LineStatus, po: l.PONo || '', poDate: l.POD || '', fc: l.FcD || '', inv: l.InvoiceNo || '', invDate: l.InvD || '',
      rn: l.NewReceiveNo || '', lost: l.LostReasonCode || '' })),
    cost: {
      onDate: c ? c.OnD || '' : '', area: c ? c.OnSiteArea || '' : '', eng: n(c && c.EngCostPerDay), engN: n(c && c.EngStaff),
      lead: n(c && c.LeadCostPerDay), leadN: n(c && c.LeadStaff), oil: n(c && c.OilPerKm), km: n(c && c.Km),
      trans: c ? c.Transport || '' : '', transC: n(c && c.TransCostPerTrip), transN: n(c && c.Trips),
      hotel: c ? c.Hotel || '' : '', hotelC: n(c && c.HotelCostPerNight), hotelN: n(c && c.Rooms),
      com: n(c && c.ComPct), sub: n(c && c.SubContract), others: n(c && c.OthersCal), remark: c ? c.RemarkCal || '' : '',
      pCost: n(c && c.ProdCost), pCom: n(c && c.ProdComPct), pTax: n(c && c.ProdTaxVat), pOthers: n(c && c.ProdOthers), pRemark: c ? c.RemarkProd || '' : '',
    },
    logs: logs.map(x => ({ date: x.D, ch: x.Channel, res: x.ResultCode, next: x.NextD || '', who: x.ContactName || '', note: x.Note || '', by: x.CreatedBy || '' })),
    hist: hist.map(histRow),
    revs: revs.map(v => {
      let L = []; try { L = JSON.parse(v.LinesJson) || []; } catch (_) { /* ข้ามฉบับที่อ่านไม่ได้ */ }
      return { rev: v.Revision, d: v.D, total: n(v.QuoPrice), lines: L.map(x => [x.Description || '', x.Qty, x.UnitPrice, x.DiscountPct]) };
    }),
  });
}));

/* ---------------------------------------------------------------------
   POST /api/quotation/doc   { no (ว่าง = ใบใหม่), h:{...}, lines:[...], cost:{...} }   ปุ่ม Save ของหน้า Quotation Calibration
   --------------------------------------------------------------------- */
router.post('/doc', wrap(async (req, res) => {
  const b = req.body || {}, h = b.h || {};
  const no = b.no ? qn(b.no) : null;
  if (!Array.isArray(b.lines)) bad('ไม่มีรายการ');
  if (b.lines.length > 2000) bad('รายการมากเกินไป (สูงสุด 2,000 บรรทัด)');
  const contact = String(h.contact || '').trim(), cm = contact.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  if (h.credit && !CREDIT[h.credit]) bad('Credit Term ไม่ถูกต้อง');
  const H = {
    CustomerID: str(h.cid, 20), CustomerName: str(h.cust, 255), QuoteDate: date(h.date, 'Date'), DueDate: date(h.due, 'Due Date'),
    CustomerReqNo: str(h.cn, 30), Branch: str(h.branch, 50), Sender: str(h.sender, 100), ControlBy: str(h.quoteBy, 100),
    ApprovedBy: str(h.appr, 100), IsRecall: h.recall ? 1 : 0, IsReference: h.ref ? 1 : 0, RefQNNo: str(h.refNo, 30),
    FeeType: str(h.fee, 30), Project: str(h.project, 255), ReferSaleName: str(h.referSale, 100),
    PriceValidity: str(h.validity, 30), DeliveryTime: str(h.delivery, 30), DeliverTo: str(h.deliverTo, 255),
    ContactName: str(cm ? cm[1] : contact, 150), ContactTel: str(cm ? cm[2] : '', 50),
    CustAddress: str(h.addr, 500), CustTel: str(h.telC, 100), CustEmail: str(h.email, 150), CustomerRef: str(h.reference, 255),
    CreditTerm: CREDIT[h.credit] || null, TermOfPayment: str(h.term, 50), DiscountPerItem: h.discPerItem === false ? 0 : 1,
    SpecialDiscount: num(h.special, 'Special Discount', 0) || 0, CurrencyCode: str(h.curr, 3) || 'THB',
    CustomerReqFile: str(h.cnFile, 500), POFile: str(h.poFile, 500), RemarkReport: str(h.remark, 2000), NoteInItem: str(h.noteItem, 2000),
  };
  const L = b.lines.map((l, i) => ({
    OrigLine: l.ln == null ? null : toInt(l.ln), RecallID: l.k == null ? null : toInt(l.k),
    Description: str(l.desc, 255), Manufacturer: str(l.manuf, 100), Model: str(l.model, 100), SerialNo: str(l.sn, 100),
    DiscountPct: num(l.disc, `ส่วนลดบรรทัด ${i + 1}`, 0, 100) || 0, Qty: num(l.qty, `จำนวนบรรทัด ${i + 1}`, 0.01, 1e9) ?? 1,
    UnitPrice: num(l.up, `ราคาบรรทัด ${i + 1}`, 0) || 0, LastPrice: num(l.last, 'ราคาครั้งก่อน', 0),
    TISI: str(l.tisi, 10), ANAB: str(l.anab, 10), ItemType: str(l.type, 30), CertType: str(l.cert, 20),
  }));
  let C = null;
  if (b.cost) {
    const c = b.cost, nn = (v, k) => num(v, 'Cost ' + k, 0) || 0;
    C = { OnSiteDate: date(c.onDate, 'On-Site Date'), OnSiteArea: str(c.area, 255), EngCostPerDay: nn(c.eng, 'Eng'), EngStaff: toInt(c.engN) || 0,
      LeadCostPerDay: nn(c.lead, 'Lead'), LeadStaff: toInt(c.leadN) || 0, OilPerKm: nn(c.oil, 'Oil'), Km: toInt(c.km) || 0,
      Transport: str(c.trans, 255), TransCostPerTrip: nn(c.transC, 'Trans'), Trips: toInt(c.transN) || 0,
      Hotel: str(c.hotel, 255), HotelCostPerNight: nn(c.hotelC, 'Hotel'), Rooms: toInt(c.hotelN) || 0,
      ComPct: num(c.com, 'COM %', 0, 100) || 0, SubContract: nn(c.sub, 'Sub Contract'), OthersCal: nn(c.others, 'Others'), RemarkCal: str(c.remark, 1000),
      ProdCost: nn(c.pCost, 'Product'), ProdComPct: num(c.pCom, 'COM %', 0, 100) || 0, ProdTaxVat: nn(c.pTax, 'Tax'), ProdOthers: nn(c.pOthers, 'Others'),
      RemarkProd: str(c.pRemark, 1000) };
    /* ใบที่ไม่เคยมีต้นทุนและไม่ได้กรอกอะไร : ไม่สร้างแถว (v_Qt_Margin จะได้ไม่นับเป็นกำไร 100%) */
    if (b.costNew && !Object.values(C).some(v => v)) C = null;
  }
  const r = await (await pool()).request()
    .output('QNNo', sql.NVarChar(30), no)
    .input('HeaderJson', sql.NVarChar(sql.MAX), JSON.stringify(H))
    .input('LinesJson', sql.NVarChar(sql.MAX), JSON.stringify(L))
    .input('CostJson', sql.NVarChar(sql.MAX), C ? JSON.stringify(C) : null)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SaveDocument');
  res.json({ ok: true, no: r.output.QNNo });
}));

/* POST /api/quotation/lines   { no, lines:[LineNum], st, po, poDate, fc, inv, rn, reason }   ปุ่ม Update ในแท็บ Status */
router.post('/lines', wrap(async (req, res) => {
  const b = req.body || {}, no = qn(b.no);
  if (!LINE_ST.includes(b.st)) bad('สถานะไม่ถูกต้อง');
  if (!Array.isArray(b.lines) || !b.lines.length) bad('เลือกบรรทัดก่อน');
  const lines = b.lines.map(Number);
  if (lines.some(n => !Number.isInteger(n) || n <= 0)) bad('เลขบรรทัดไม่ถูกต้อง');
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no).input('LineNums', sql.NVarChar(sql.MAX), lines.join(','))
    .input('LineStatus', sql.VarChar(10), b.st).input('PONo', sql.NVarChar(50), str(b.po, 50))
    .input('PODate', sql.Date, str(b.po, 50) ? date(b.poDate, 'PO Date') : null).input('ForecastDate', sql.Date, date(b.fc, 'Forecast'))
    .input('InvoiceNo', sql.NVarChar(30), b.st === 'INV' ? str(b.inv, 30) : null).input('InvoiceDate', sql.Date, b.st === 'INV' ? date(b.invDate, 'Inv. Date') : null)
    .input('ReceiveNo', sql.NVarChar(30), b.st === 'JOB' ? str(b.rn, 30) : null)
    .input('ReasonCode', sql.VarChar(20), b.st === 'LOST' ? str(b.reason, 20) : null)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_UpdateLines');
  res.json({ ok: true });
}));

/* POST /api/quotation/revision {no} · copy {no} · delete {no} */
router.post('/revision', wrap(async (req, res) => {
  await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_NewRevision');
  res.json({ ok: true });
}));
router.post('/copy', wrap(async (req, res) => {
  const r = await (await pool()).request().input('FromQNNo', sql.NVarChar(30), qn(req.body.no)).output('NewQNNo', sql.NVarChar(30))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Qt_CopyQuotation');
  res.json({ ok: true, no: r.output.NewQNNo });
}));
router.post('/delete', wrap(async (req, res) => {
  await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_DeleteDraft');
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/customer?cid=   ข้อมูลลูกค้าสำหรับเติมหน้า Cover Letter : ที่อยู่ / โทร / อีเมล / ผู้ติดต่อ / Sale ล่าสุด
   --------------------------------------------------------------------- */
router.get('/customer', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
  const r = await (await pool()).request().input('Cid', sql.NVarChar(20), cid).query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#qt_party') IS NOT NULL DROP TABLE #qt_party;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_party (Name NVARCHAR(255), Addr NVARCHAR(500), Tel NVARCHAR(100), Email NVARCHAR(200));
    IF OBJECT_ID('tempdb..#qt_contact') IS NOT NULL DROP TABLE #qt_contact;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_contact (ContactName NVARCHAR(150), Tel NVARCHAR(100), Pr TINYINT);
    IF COL_LENGTH('dbo.Cus_Party', 'LegacyCustomerID') IS NOT NULL
        EXEC sp_executesql N'
          INSERT #qt_party SELECT TOP 1 p.AccountName,
                 (SELECT TOP 1 a.AddressText + ISNULL(N'' '' + a.Province, N'''') + ISNULL(N'' '' + a.PostCode, N'''') FROM dbo.Cus_Address a
                  WHERE a.PartyID = p.PartyID ORDER BY a.IsDefault DESC, a.AddressID),
                 p.Phone, p.Email
          FROM dbo.Cus_Party p WHERE p.LegacyCustomerID = @Cid;
          INSERT #qt_contact SELECT c.ContactName, COALESCE(c.Mobile, c.Phone), CASE WHEN c.IsDefault = 1 THEN 0 ELSE 1 END
          FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
          WHERE p.LegacyCustomerID = @Cid AND c.IsActive = 1;', N'@Cid NVARCHAR(20)', @Cid = @Cid;
    INSERT #qt_contact SELECT ContactName, ContactTel, 2 FROM (
        SELECT ContactName, ContactTel, n = ROW_NUMBER() OVER (PARTITION BY ContactName ORDER BY CreatedAt DESC)
        FROM dbo.Qt_Quotation WHERE CustomerID = @Cid AND NULLIF(ContactName, N'') IS NOT NULL) x WHERE n = 1;
    SELECT * FROM #qt_party;
    SELECT ContactName, Tel FROM (SELECT *, n = ROW_NUMBER() OVER (PARTITION BY ContactName ORDER BY Pr) FROM #qt_contact) x WHERE n = 1 ORDER BY Pr, ContactName;
    SELECT TOP 1 ControlBy, CustomerName, CustAddress, CustTel, CustEmail FROM dbo.Qt_Quotation
    WHERE CustomerID = @Cid AND ControlBy IS NOT NULL ORDER BY ISNULL(SubmitDate, InquiryDate) DESC, CreatedAt DESC;`);
  const [[p], ks, [last]] = r.recordsets;
  res.json({
    cid, name: (p && p.Name) || (last && last.CustomerName) || '',
    addr: (last && last.CustAddress) || (p && p.Addr) || '', tel: (last && last.CustTel) || (p && p.Tel) || '',
    email: (last && last.CustEmail) || (p && p.Email) || '', lastSale: (last && last.ControlBy) || '',
    contacts: ks.map(k => k.ContactName + (k.Tel ? ' (' + k.Tel + ')' : '')),
  });
}));

/* GET /api/quotation/catalog?desc=&model=&manuf=   Description มาตรฐาน + ราคาล่าสุด (ส่วนล่างของแท็บ Calculation Items) */
router.get('/catalog', wrap(async (req, res) => {
  const d = str(req.query.desc, 100), m = str(req.query.model, 100), f = str(req.query.manuf, 100);
  const r = await (await pool()).request().input('D', sql.NVarChar(100), d).input('M', sql.NVarChar(100), m).input('F', sql.NVarChar(100), f)
    .input('Top', sql.Int, d || m || f ? 200 : 50).query(`
    SELECT TOP (@Top) Description, Manufacturer, Model, LastPrice, UsedCount FROM dbo.v_Qt_DescriptionCatalog
    WHERE (@D IS NULL OR Description LIKE N'%' + @D + N'%') AND (@M IS NULL OR Model LIKE N'%' + @M + N'%')
      AND (@F IS NULL OR Manufacturer LIKE N'%' + @F + N'%')
    ORDER BY UsedCount DESC, Description`);
  res.json(r.recordset.map(x => ({ desc: x.Description || '', manuf: x.Manufacturer || '', model: x.Model || '', price: money(x.LastPrice), n: x.UsedCount })));
}));

/* GET /api/quotation/price-history?model=&desc=   ประวัติราคาตามรุ่น (ไม่พบรุ่น = ตามชื่อเครื่อง) ปุ่ม 📈 */
router.get('/price-history', wrap(async (req, res) => {
  const model = str(req.query.model, 100), desc = str(req.query.desc, 255);
  const key = String(model || '').toUpperCase().replace(/[\s\-_.\/]/g, '');
  const byModel = key.length >= 2;
  if (!byModel && !desc) return res.json({ by: 'model', rows: [] });
  const r = await (await pool()).request().input('K', sql.NVarChar(100), byModel ? key : null).input('D', sql.NVarChar(255), byModel ? null : desc).query(`
    SELECT TOP (500) QNNo, D = ${d10('QuoDate')}, CustomerID, CustomerName, ControlBy, Description, Model, ManufStd, NetPrice, Result
    FROM dbo.v_Qt_PriceHistory
    WHERE Result <> 'CANCEL' AND ((@K IS NOT NULL AND ModelKey = @K) OR (@D IS NOT NULL AND (Description = @D OR Description LIKE @D + N'  %')))
    ORDER BY QuoDate DESC, QNNo DESC`);
  const RES = { WON: 0, WAIT: 1, LOST: 2 };
  res.json({ by: byModel ? 'model' : 'desc', rows: r.recordset.map(x => ({ qn: x.QNNo, date: x.D, cid: x.CustomerID || '', cust: x.CustomerName || '',
    sale: x.ControlBy || '', desc: x.Description || '', model: x.Model || '', manuf: x.ManufStd || '', price: money(x.NetPrice), res: RES[x.Result] ?? 1 })) });
}));

/* ---------------------------------------------------------------------
   GET/POST /api/quotation/form   แบบฟอร์มใบเสนอราคา (Qt_FormSetting) + เบอร์มือถือ Sale (Qt_SaleProfile)
   logo : data URL รูป · '' = กลับไปใช้โลโก้มาตรฐาน · ไม่ส่ง = ไม่เปลี่ยน
   --------------------------------------------------------------------- */
router.get('/form', wrap(async (req, res) => {
  const r = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT * FROM dbo.Qt_FormSetting WHERE SettingID = 1;
    IF OBJECT_ID('tempdb..#qt_mobile') IS NOT NULL DROP TABLE #qt_mobile;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_mobile (SaleName NVARCHAR(100) PRIMARY KEY, MobileNo NVARCHAR(30));
    INSERT #qt_mobile SELECT SaleName, MobileNo FROM dbo.Qt_SaleProfile WHERE NULLIF(MobileNo, N'') IS NOT NULL;
    IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL
        EXEC sp_executesql N'INSERT #qt_mobile SELECT SaleName, MobileNo FROM dbo.Kpi_SalesPerson p
                             WHERE NULLIF(MobileNo, N'''') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM #qt_mobile m WHERE m.SaleName = p.SaleName)';
    SELECT * FROM #qt_mobile ORDER BY SaleName;`);
  const [[f], mob] = r.recordsets;
  const o = {};
  if (f) {
    Object.assign(o, { coTh: f.CompanyNameTh, coEn: f.CompanyNameEn, addr: f.AddressText, tel: f.TelText, tax: f.TaxID,
      vat: f.VatRate == null ? null : Number(f.VatRate), intro: f.IntroText, poMail: f.POMailText, cheque: f.ChequeText,
      apprName: f.ApproverName, apprTitle: f.ApproverTitle, formNo: f.FormNo });
    if (f.LogoImage && f.LogoImage.length) o.logo = `data:${mime(f.LogoImage)};base64,${Buffer.from(f.LogoImage).toString('base64')}`;
  }
  for (const k of Object.keys(o)) if (o[k] == null || o[k] === '') delete o[k];
  o.saleMobile = mob.map(x => `${x.SaleName}=${x.MobileNo}`).join('\n');
  res.json(o);
}));
function mime(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x52 && b[1] === 0x49) return 'image/webp';
  return 'image/jpeg';
}

router.post('/form', wrap(async (req, res) => {
  const b = req.body || {};
  const J = { CompanyNameTh: str(b.coTh, 200), CompanyNameEn: str(b.coEn, 200), AddressText: str(b.addr, 500), TelText: str(b.tel, 100),
    TaxID: str(b.tax, 20), VatRate: num(b.vat, 'VAT', 0, 100), IntroText: str(b.intro, 500), POMailText: str(b.poMail, 500),
    ChequeText: str(b.cheque, 500), ApproverName: str(b.apprName, 100), ApproverTitle: str(b.apprTitle, 100), FormNo: str(b.formNo, 30),
    SaleMobiles: String(b.saleMobile || '').split(/\r?\n/).map(s => s.split('=')).filter(a => a[0] && a[0].trim())
      .map(a => ({ SaleName: a[0].trim().slice(0, 100), MobileNo: (a.slice(1).join('=') || '').trim().slice(0, 30) })) };
  let mode = 'KEEP', logo = null;
  if (b.logo === '') mode = 'CLEAR';
  else if (typeof b.logo === 'string') {
    const m = b.logo.match(/^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/);
    if (!m) bad('ไฟล์โลโก้ต้องเป็นรูปภาพ');
    logo = Buffer.from(m[1], 'base64');
    if (logo.length > 2 * 1024 * 1024) bad('โลโก้ใหญ่เกิน 2 MB');
    mode = 'SET';
  }
  await (await pool()).request().input('Json', sql.NVarChar(sql.MAX), JSON.stringify(J)).input('Logo', sql.VarBinary(sql.MAX), logo)
    .input('LogoMode', sql.VarChar(5), mode).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SaveFormSetting');
  res.json({ ok: true });
}));

module.exports = router;
