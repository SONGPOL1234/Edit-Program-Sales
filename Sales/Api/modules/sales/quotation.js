/* API หน้าจอ Quotation List และ Quotation Calibration
   อ่าน : v_Qt_QuotationList, ตาราง Qt_ และ view ของ Recall / ทะเบียนลูกค้า
   เขียน : เรียก stored procedure ใน Quotation_List.sql / Quotation_Calibration.sql เท่านั้น

   สถานะที่หน้าจอใช้ (UI) <-> สถานะในฐาน (Qt_Status)
     DRAFT=DRAFT  WAIT=WAIT_PO  PARTIAL=PARTIAL_PO  PO=PO_RECEIVED  JOB=JOB_RECEIVED  INV=INVOICED  LOST=LOST  CANCEL=CANCELLED */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, BadRequest, userOf, str, date, num, inTran, wrap } = require('../../routes/util');
const { has, MANAGERS } = require('../../routes/auth');
const { scopeOf, saleKey, MY_CUST, SK, assertMine } = require('../crm/scope');

/* ขอบเขตใบเสนอราคาของ Sale (เหมือน crm) : ลูกค้าของฉัน หรือเป็น Control By / ผู้แนะนำในใบ  @Me = NULL เห็นทั้งหมด */
const QT_MINE = a => `(@Me IS NULL OR ${a}.CustomerID IN ${MY_CUST} OR ${SK(a + '.ControlBy')} = @Me OR ${SK(a + '.ReferSaleName')} = @Me)`;

const router = express.Router();

/* Sale เปิด / แก้ได้เฉพาะใบของลูกค้าตัวเอง หรือใบที่ตัวเองเป็น Control By / ผู้แนะนำ (ไม่พบใบ = ให้ handler ตอบเอง) */
async function assertQuote(req, no) {
  const sc = scopeOf(req);
  if (sc.seeAll || !no) return;
  const h = (await (await pool()).request().input('No', sql.NVarChar(30), no)
    .query('SELECT CustomerID, ControlBy, ReferSaleName FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
  if (!h || saleKey(h.ControlBy) === sc.me || saleKey(h.ReferSaleName) === sc.me) return;
  await assertMine(req, h.CustomerID);
}
/* ลูกค้าที่ Sale ออกใบใหม่ได้ : ลูกค้าของตัวเอง หรือลูกค้าที่ยังไม่มีผู้ดูแลกลุ่ม 1 / 2 */
async function assertOpenCust(req, cid) {
  const sc = scopeOf(req);
  if (sc.seeAll || !cid) return;
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).input('C', sql.NVarChar(20), cid).query(`
    SELECT ok = 1 WHERE @C IN ${MY_CUST} OR NOT EXISTS (
      SELECT 1 FROM dbo.Cus_Party p LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      WHERE p.CustomerNo = @C AND (p.SaleID IS NOT NULL OR gs.SaleID IS NOT NULL))`);
  if (!r.recordset.length) await assertMine(req, cid);
}
/* Control By : Sale ตั้งเป็นคนอื่นไม่ได้ (โอนลูกค้าต้องให้ผู้จัดการ)  ใบใหม่ = ชื่อตัวเอง  ใบเดิม = คงชื่อเดิม */
async function ownerFor(req, no, asked) {
  const sc = scopeOf(req);
  if (sc.seeAll) return asked;
  if (no) {
    const h = (await (await pool()).request().input('No', sql.NVarChar(30), no)
      .query('SELECT ControlBy FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    if (h && h.ControlBy) return h.ControlBy;
  }
  return sc.sale || asked;
}
const isMgr = req => has(req.user, ...MANAGERS);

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
const bit = v => v === true || v === 1 || v === '1' || v === 'true';

/* วงเงินว่างคือยังไม่กำหนด  เกินแล้วเปิดใบใหม่ไม่ได้ */
async function assertCredit(db, customerNo, extra, action) {
  if (!customerNo) return;
  const r = db.request()
    .input('CustomerNo', sql.VarChar(20), String(customerNo).slice(0, 20))
    .input('Extra', sql.Decimal(18, 2), extra || 0);
  if (action) r.input('Action', sql.NVarChar(100), action);   /* ต้องติดตั้ง Quotation_Guard.sql */
  await r.execute('dbo.sp_Cus_AssertCredit');
}
const money = v => (v == null ? null : Number(v));
const splitRN = s => [...new Set(String(s || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean))];
const toInt = v => (v == null || v === '' ? null : Math.round(Number(v)) || 0);

/* ---------------------------------------------------------------------
   GET /api/quotation/lookups   ข้อมูลประกอบที่ทั้ง 2 หน้าใช้ : Sale, ลูกค้า, เหตุผลไม่ได้งาน, ข้อความสำเร็จรูป
   --------------------------------------------------------------------- */
router.get('/lookups', wrap(async (req, res) => {
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    SELECT AsOf = ${d10('CAST(GETDATE() AS DATE)')}, Db = DB_NAME();

    IF OBJECT_ID('tempdb..#qt_sale') IS NOT NULL DROP TABLE #qt_sale;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_sale (SaleName NVARCHAR(100) PRIMARY KEY);
    /* ทะเบียนพนักงานขายเท่านั้น ชื่อบนใบเก่าคนละการเว้นวรรคไม่เอามาปน ใบที่ชื่อไม่อยู่ในทะเบียนยังแสดงชื่อเดิมของใบนั้น */
    IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL
        EXEC sp_executesql N'INSERT #qt_sale SELECT DISTINCT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 AND NULLIF(SaleName, N'''') IS NOT NULL';
    IF NOT EXISTS (SELECT 1 FROM #qt_sale)
        INSERT #qt_sale SELECT DISTINCT ControlBy FROM dbo.Qt_Quotation WHERE NULLIF(ControlBy, N'') IS NOT NULL;
    SELECT SaleName FROM #qt_sale ORDER BY SaleName;

    /* ลูกค้า : ชื่อจากทะเบียนลูกค้า (Cus_Party) ก่อน แล้วใบเสนอราคาล่าสุด แล้วเครื่องใน Recall */
    IF OBJECT_ID('tempdb..#qt_cust') IS NOT NULL DROP TABLE #qt_cust;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #qt_cust (CustomerID NVARCHAR(20), CustomerName NVARCHAR(255), Pr TINYINT, D DATETIME2(0));
    INSERT #qt_cust SELECT CustomerID, CustomerName, 2, CreatedAt FROM dbo.Qt_Quotation WHERE CustomerID IS NOT NULL;
    INSERT #qt_cust SELECT DISTINCT CustomerID, EndUserName, 3, NULL FROM dbo.Rc_Equipment WHERE CustomerID IS NOT NULL AND EndUserName IS NOT NULL;
    IF COL_LENGTH('dbo.Cus_Party', 'LegacyCustomerID') IS NOT NULL
        EXEC sp_executesql N'INSERT #qt_cust SELECT ISNULL(LegacyCustomerID, CustomerNo), AccountName, 1, NULL FROM dbo.Cus_Party WHERE MergedInto IS NULL AND (LegacyCustomerID IS NOT NULL OR IsActive = 1)';
    SELECT CustomerID, CustomerName FROM (
        SELECT CustomerID, CustomerName, n = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY Pr, D DESC) FROM #qt_cust) x
    WHERE n = 1 ORDER BY CustomerID;

    SELECT ReasonCode, ReasonText FROM dbo.Rc_CancelReason ORDER BY ReasonCode;
    IF OBJECT_ID('dbo.Qt_NoteTemplate') IS NOT NULL SELECT Title, NoteText FROM dbo.Qt_NoteTemplate WHERE IsActive = 1 ORDER BY NoteID;
    ELSE SELECT Title = N'', NoteText = N'' WHERE 1 = 0;
    SELECT Drafts = (SELECT COUNT(*) FROM dbo.Rc_NewQuotation WHERE QStatus = 'DRAFT' AND (@Me IS NULL OR ${SK('SaleName')} = @Me));`);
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
  r.input('Me', sql.NVarChar(100), scopeOf(req).me);
  const q = await r.query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#qt_ok') IS NOT NULL DROP TABLE #qt_ok;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    SELECT q.QNNo INTO #qt_ok FROM dbo.Qt_Quotation q WHERE (@Y IS NULL OR q.QNYear >= @Y) AND ${QT_MINE('q')};
    SELECT l.QNNo, l.CustomerID, l.CustomerName, Inq = ${d10('l.InquiryDate')}, Sub = ${d10('l.SubmitDate')}, Due = ${d10('l.DueDate')},
           l.QuoPrice, l.QStatus, l.SourceType, l.PONo, PODate = ${d10('l.PODate')}, l.OrderReceived, l.RequestNo, l.Remarks, l.OrderNo,
           l.LostReasonCode, l.LostReason, l.ContactName, l.ContactTel, l.InvoiceNo, InvDate = ${d10('l.InvoiceDate')},
           l.QuotationType, l.Subject, l.CurrencyCode, l.ControlBy, Legacy = CASE WHEN q.CreatedBy = N'CalLAB' THEN 1 ELSE 0 END,
           Review = (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC),
           Below = CASE WHEN EXISTS (SELECT 1 FROM dbo.v_Qt_MarginPct m WHERE m.QNNo = q.QNNo AND m.BelowTarget = 1) THEN 1 ELSE 0 END,
           Approved = CASE WHEN (SELECT s.State FROM dbo.v_Qt_ApprovalState s WHERE s.QNNo = q.QNNo) = 'APPROVED' THEN 1 ELSE 0 END,
           UnsentRev = CASE WHEN q.QStatus = 'WAIT_PO' AND q.Revision > 0
                             AND NOT EXISTS (SELECT 1 FROM dbo.Qt_StatusHist h WHERE h.QNNo = q.QNNo
                               AND (h.Note = N'ส่ง Revision ' + CONVERT(NVARCHAR(10), q.Revision)
                                 OR h.Note LIKE N'ส่ง Revision ' + CONVERT(NVARCHAR(10), q.Revision) + N' · %'))
                       THEN 1 ELSE 0 END,
           HasPo = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationFile f WHERE f.QNNo = q.QNNo AND f.Kind = 'PO') THEN 1 ELSE 0 END,
           RevStale = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                            AND ((SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) IS NULL
                              OR (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
                                 <= (SELECT MAX(v.CreatedAt) FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                              OR (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) <> 'PASS')
                      THEN 1 ELSE 0 END
    FROM dbo.v_Qt_QuotationList l JOIN dbo.Qt_Quotation q ON q.QNNo = l.QNNo
    WHERE l.QNNo IN (SELECT QNNo FROM #qt_ok);

    SELECT i.QNNo, i.CalID, i.Description, i.SerialNo, Cert = r.LastCertNo, i.OldReceiveNo, Due = ${d10('i.DueDate')},
           i.LineTotal, i.NewReceiveNo, i.Model, i.Manufacturer, Cal = ${d10('r.LastCalDate')}, i.RecallID, i.LineStatus, i.OldQNNo
    FROM dbo.Qt_QuotationItem i
    JOIN dbo.Qt_Quotation q ON q.QNNo = i.QNNo
    LEFT JOIN dbo.v_Rc_RecallList r ON r.RecallID = i.RecallID
    WHERE q.QNNo IN (SELECT QNNo FROM #qt_ok)
    ORDER BY i.QNNo, i.LineNum;

    SELECT g.QNNo, D = ${d10('g.ContactDate')}, g.Channel, g.ResultCode, NextD = ${d10('g.NextFollowDate')}, g.ContactName, g.Note, g.CreatedBy,
           Created = CONVERT(VARCHAR(19), g.CreatedAt, 126)
    FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo
    WHERE q.QNNo IN (SELECT QNNo FROM #qt_ok)
    ORDER BY g.ContactDate, g.LogID;
    DROP TABLE #qt_ok;`);
  const [quotes, items, logs] = q.recordsets;

  /* ลดขนาด : รายการเครื่องอ้างใบด้วยลำดับ และเก็บ Description / ยี่ห้อเป็นพจนานุกรม */
  const qi = new Map(quotes.map((x, i) => [x.QNNo, i]));
  const dict = () => { const m = new Map(), a = []; return { a, id: v => { v = v || ''; if (!m.has(v)) { m.set(v, a.length); a.push(v); } return m.get(v); } }; };
  const D = dict(), M = dict();
  res.json({
    q: quotes.map(x => [x.QNNo, x.CustomerID || '', x.CustomerName, x.Inq, x.Sub, x.Due, money(x.QuoPrice), DB2UI[x.QStatus] || x.QStatus,
      x.SourceType, x.PONo || '', x.PODate, money(x.OrderReceived), x.RequestNo || '', x.Remarks || '', x.OrderNo || '',
      x.LostReasonCode || '', x.ContactName || '', x.ContactTel || '', x.InvoiceNo || '', x.InvDate, x.QuotationType || '',
      x.Subject || '', x.CurrencyCode || 'THB', x.ControlBy || '', x.Legacy, x.LostReason || '', x.Review || '', x.Below ? 1 : 0, x.Approved ? 1 : 0, x.RevStale ? 1 : 0, x.UnsentRev ? 1 : 0, x.HasPo ? 1 : 0]),
    it: items.filter(x => qi.has(x.QNNo)).map(x => [qi.get(x.QNNo), x.CalID || '', D.id(x.Description), x.SerialNo || '', x.Cert || '',
      x.OldReceiveNo || '', x.Due, money(x.LineTotal), x.NewReceiveNo || '', x.Model || '', M.id(x.Manufacturer), x.Cal, x.RecallID, x.LineStatus, x.OldQNNo || '']),
    desc: D.a, manuf: M.a,
    logs: logs.filter(x => qi.has(x.QNNo)).map(x => ({ no: x.QNNo, date: x.D, ch: x.Channel, res: x.ResultCode, next: x.NextD || '',
      who: x.ContactName || '', note: x.Note || '', by: x.CreatedBy || '', created: x.Created })),
  });
}));

/* GET /api/quotation/dashboard?months=12&sale=   ภาพรวมหน้าแรกของโมดูล
   วันยืนราคา = Due Date ของใบ  ใบที่ไม่มี (ใบเก่าจาก CalLAB) ประมาณจากวันส่ง + VALID_DAYS
   Sale เห็นเฉพาะใบของตัวเอง ผู้จัดการ / บัญชี / ผู้ดูแล เลือกดู Sale คนใดก็ได้ */
const VALID_DAYS = 30, EXPIRE_SOON = 7;
router.get('/dashboard', wrap(async (req, res) => {
  const months = Math.min(Math.max(parseInt(req.query.months, 10) || 12, 1), 36);
  const seeAll = has(req.user, ...MANAGERS, 'ACCOUNT', 'ADMIN') || !has(req.user, 'SALE');
  const sale = seeAll ? str(req.query.sale, 100) : (req.user.saleName || '-');
  const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
  const q = await (await pool()).request()
    .input('M', sql.Int, months).input('SaleKey', sql.NVarChar(100), sale ? key(sale) : null)
    .input('VD', sql.Int, VALID_DAYS).input('Soon', sql.Int, EXPIRE_SOON).query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @from DATE = DATEADD(MONTH, 1 - @M, DATEFROMPARTS(YEAR(@today), MONTH(@today), 1));
    IF OBJECT_ID('tempdb..#q') IS NOT NULL DROP TABLE #q;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    SELECT l.QNNo, l.CustomerID, l.CustomerName, l.QStatus, l.QuotationType, l.ControlBy, l.LostReasonCode, l.SubmitDate, l.PODate,
           QuoPrice = ISNULL(l.QuoPrice, 0), Ordered = ISNULL(l.OrderReceived, 0),
           D = COALESCE(l.SubmitDate, l.InquiryDate, CAST(q.CreatedAt AS DATE)),
           ValidTo = COALESCE(l.DueDate, DATEADD(DAY, @VD, l.SubmitDate)),
           ValidEst = CASE WHEN l.DueDate IS NULL THEN 1 ELSE 0 END,
           Won = CASE WHEN l.QStatus IN ('PARTIAL_PO','PO_RECEIVED','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END,
           Sent = CASE WHEN l.QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END,
           IsOpen = CASE WHEN l.QStatus IN ('WAIT_PO','PARTIAL_PO') THEN 1 ELSE 0 END,
           /* ใบเปิดที่ยังยืนราคาอยู่ : ใบหมดอายุไม่นับเป็นยอดรอ PO */
           IsLive = CASE WHEN l.QStatus IN ('WAIT_PO','PARTIAL_PO')
                          AND (COALESCE(l.DueDate, DATEADD(DAY, @VD, l.SubmitDate)) IS NULL OR COALESCE(l.DueDate, DATEADD(DAY, @VD, l.SubmitDate)) >= @today) THEN 1 ELSE 0 END
    INTO #q
    FROM dbo.v_Qt_QuotationList l JOIN dbo.Qt_Quotation q ON q.QNNo = l.QNNo
    WHERE @SaleKey IS NULL OR REPLACE(REPLACE(LOWER(ISNULL(l.ControlBy, N'')), N' ', N''), N'.', N'') = @SaleKey;

    /* 0 ตามสถานะ (ในช่วงที่เลือก) */
    SELECT QStatus, N = COUNT(*), Amount = SUM(QuoPrice), Ordered = SUM(Ordered) FROM #q WHERE D >= @from GROUP BY QStatus;
    /* 1 รายเดือน */
    SELECT Ym = CONVERT(CHAR(7), D, 126), Sent = SUM(Sent), SentAmt = SUM(CASE WHEN Sent = 1 THEN QuoPrice ELSE 0 END),
           Won = SUM(Won), WonAmt = SUM(CASE WHEN Won = 1 THEN CASE WHEN Ordered > 0 THEN Ordered ELSE QuoPrice END ELSE 0 END),
           Lost = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END)
    FROM #q WHERE D >= @from GROUP BY CONVERT(CHAR(7), D, 126) ORDER BY Ym;
    /* 2 ราย Sale */
    SELECT Sale = ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)'), Sent = SUM(Sent),
           SentAmt = SUM(CASE WHEN Sent = 1 THEN QuoPrice ELSE 0 END), Won = SUM(Won),
           WonAmt = SUM(CASE WHEN Won = 1 THEN CASE WHEN Ordered > 0 THEN Ordered ELSE QuoPrice END ELSE 0 END),
           Lost = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END),
           OpenN = SUM(IsLive), OpenAmt = SUM(CASE WHEN IsLive = 1 THEN QuoPrice ELSE 0 END)
    FROM #q WHERE D >= @from GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)');
    /* 3 เวลาจากส่งใบถึงได้ PO */
    SELECT N = COUNT(*), AvgDays = AVG(CAST(DATEDIFF(DAY, SubmitDate, PODate) AS DECIMAL(9,1))),
           Within14 = SUM(CASE WHEN DATEDIFF(DAY, SubmitDate, PODate) <= 14 THEN 1 ELSE 0 END)
    FROM #q WHERE PODate >= @from AND SubmitDate IS NOT NULL AND PODate >= SubmitDate;
    /* 4 เหตุผลไม่ได้งาน */
    SELECT TOP (5) Code = ISNULL(x.LostReasonCode, N''), ReasonText = ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล'), N = COUNT(*), Amount = SUM(x.QuoPrice)
    FROM #q x LEFT JOIN dbo.Rc_CancelReason r ON r.ReasonCode = x.LostReasonCode
    WHERE x.QStatus = 'LOST' AND x.D >= @from
    GROUP BY ISNULL(x.LostReasonCode, N''), ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล') ORDER BY COUNT(*) DESC, SUM(x.QuoPrice) DESC;
    /* 5 งานค้าง (ไม่จำกัดช่วง) */
    SELECT
      Drafts = (SELECT COUNT(*) FROM #q WHERE QStatus = 'DRAFT'),
      Approvals = (SELECT COUNT(*) FROM #q x JOIN dbo.v_Qt_ApprovalState s ON s.QNNo = x.QNNo WHERE s.State = 'PENDING'),
      Reviews = (SELECT COUNT(*) FROM #q x WHERE x.QStatus = 'DRAFT' AND ISNULL(x.QuotationType, N'Calibration') = N'Calibration'
                   AND ISNULL((SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = x.QNNo ORDER BY rv.Attempt DESC), N'') <> 'PASS'),
      Discrepancies = (SELECT COUNT(*) FROM dbo.Qt_Discrepancy d JOIN #q x ON x.QNNo = d.QNNo WHERE d.Status = 'OPEN'),
      FollowUps = (SELECT COUNT(*) FROM #q x
                   CROSS APPLY (SELECT Lv = CASE WHEN DATEDIFF(DAY, x.SubmitDate, @today) >= 30 THEN 30 WHEN DATEDIFF(DAY, x.SubmitDate, @today) >= 14 THEN 14
                                                 WHEN DATEDIFF(DAY, x.SubmitDate, @today) >= 7 THEN 7 ELSE 0 END,
                                      LastC = (SELECT MAX(ContactDate) FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = x.QNNo),
                                      NextD = (SELECT MIN(NextFollowDate) FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = x.QNNo AND f.NextFollowDate <= @today)) f
                   WHERE x.IsOpen = 1 AND x.SubmitDate IS NOT NULL
                     AND (f.NextD IS NOT NULL OR (f.Lv > 0 AND (f.LastC IS NULL OR f.LastC < DATEADD(DAY, f.Lv, x.SubmitDate))))),
      ExpSoonN = (SELECT COUNT(*) FROM #q WHERE IsOpen = 1 AND ValidTo BETWEEN @today AND DATEADD(DAY, @Soon, @today)),
      ExpSoonAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM #q WHERE IsOpen = 1 AND ValidTo BETWEEN @today AND DATEADD(DAY, @Soon, @today)),
      ExpiredN = (SELECT COUNT(*) FROM #q WHERE IsOpen = 1 AND ValidTo < @today),
      ExpiredAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM #q WHERE IsOpen = 1 AND ValidTo < @today),
      OpenN = (SELECT COUNT(*) FROM #q WHERE IsLive = 1),
      OpenAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM #q WHERE IsLive = 1),
      AsOf = CONVERT(CHAR(10), @today, 23), FromDate = CONVERT(CHAR(10), @from, 23);
    /* 6 ใบรอ PO มูลค่าสูงสุด */
    SELECT TOP (10) QNNo, CustomerID, CustomerName, QuotationType, ControlBy, QuoPrice, QStatus,
           Sub = CONVERT(CHAR(10), SubmitDate, 23), ValidTo = CONVERT(CHAR(10), ValidTo, 23), ValidEst
    FROM #q WHERE IsLive = 1 ORDER BY QuoPrice DESC, SubmitDate;
    /* 7 รายชื่อ Sale ทั้งหมด (ตัวเลือก) */
    SELECT DISTINCT Sale = LTRIM(RTRIM(ControlBy)) FROM dbo.Qt_Quotation WHERE NULLIF(LTRIM(RTRIM(ControlBy)), N'') IS NOT NULL ORDER BY Sale;
    /* 8 ตามประเภทงาน */
    SELECT Type = ISNULL(NULLIF(QuotationType, N''), N'Calibration'), Sent = SUM(Sent),
           SentAmt = SUM(CASE WHEN Sent = 1 THEN QuoPrice ELSE 0 END), Won = SUM(Won),
           WonAmt = SUM(CASE WHEN Won = 1 THEN CASE WHEN Ordered > 0 THEN Ordered ELSE QuoPrice END ELSE 0 END),
           Lost = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END)
    FROM #q WHERE D >= @from GROUP BY ISNULL(NULLIF(QuotationType, N''), N'Calibration') ORDER BY SUM(Sent) DESC;
    /* 9 เหตุผลไม่ได้งาน ราย Sale */
    SELECT Sale = ISNULL(NULLIF(LTRIM(RTRIM(x.ControlBy)), N''), N'(ไม่ระบุ)'), ReasonText = ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล'), N = COUNT(*)
    FROM #q x LEFT JOIN dbo.Rc_CancelReason r ON r.ReasonCode = x.LostReasonCode
    WHERE x.QStatus = 'LOST' AND x.D >= @from
    GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(x.ControlBy)), N''), N'(ไม่ระบุ)'), ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล');
    DROP TABLE #q;`);
  const [byStatus, monthly, bySale, [cycle], lost, [p], top, sales, byType, lostSale] = q.recordsets;
  const m = v => money(v) || 0;
  res.json({
    asof: p.AsOf, from: p.FromDate, months, sale: sale || '', seeAll, sales: seeAll ? sales.map(r => r.Sale) : [], validDays: VALID_DAYS, soonDays: EXPIRE_SOON,
    byStatus: byStatus.map(r => ({ st: DB2UI[r.QStatus] || r.QStatus, n: r.N, amount: m(r.Amount), ordered: m(r.Ordered) })),
    monthly: monthly.map(r => ({ ym: r.Ym, sent: r.Sent, sentAmt: m(r.SentAmt), won: r.Won, wonAmt: m(r.WonAmt), lost: r.Lost })),
    bySale: bySale.map(r => ({ sale: r.Sale, sent: r.Sent, sentAmt: m(r.SentAmt), won: r.Won, wonAmt: m(r.WonAmt), lost: r.Lost, open: r.OpenN, openAmt: m(r.OpenAmt) })),
    cycle: { n: cycle.N, avg: cycle.AvgDays == null ? null : Number(cycle.AvgDays), within14: cycle.Within14 || 0 },
    lost: lost.map(r => ({ code: r.Code, text: r.ReasonText, n: r.N, amount: m(r.Amount) })),
    pending: { drafts: p.Drafts, approvals: p.Approvals, reviews: p.Reviews, discrepancies: p.Discrepancies, followUps: p.FollowUps,
      expSoon: p.ExpSoonN, expSoonAmt: m(p.ExpSoonAmt), expired: p.ExpiredN, expiredAmt: m(p.ExpiredAmt), open: p.OpenN, openAmt: m(p.OpenAmt) },
    byType: byType.map(r => ({ type: r.Type, sent: r.Sent, sentAmt: m(r.SentAmt), won: r.Won, wonAmt: m(r.WonAmt), lost: r.Lost })),
    lostBySale: lostSale.map(r => ({ sale: r.Sale, text: r.ReasonText, n: r.N })),
    top: top.map(r => ({ no: r.QNNo, cid: r.CustomerID || '', cust: r.CustomerName || '', type: r.QuotationType || '', sale: r.ControlBy || '',
      amount: m(r.QuoPrice), st: DB2UI[r.QStatus] || r.QStatus, sub: r.Sub || '', validTo: r.ValidTo || '', validEst: !!r.ValidEst })),
  });
}));

/* POST /api/quotation/expire   { nos?: [QN] }   ปิดใบรอ PO ที่หมดอายุยืนราคาแล้วเป็น "ไม่ได้งาน" เหตุผล EXPIRED
   ไม่ส่ง nos = ทุกใบที่หมดอายุในขอบเขตของผู้ใช้  ใบที่ได้ PO บางส่วนไม่ปิด */
router.post('/expire', wrap(async (req, res) => {
  const b = req.body || {};
  const nos = Array.isArray(b.nos) ? [...new Set(b.nos.map(qn))] : null;
  if (nos && nos.length > 2000) bad('รายการมากเกินไป');
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).input('VD', sql.Int, VALID_DAYS)
    .input('L', sql.NVarChar(sql.MAX), nos ? JSON.stringify(nos) : null).query(`
    SELECT q.QNNo, ValidTo = CONVERT(CHAR(10), COALESCE(q.DueDate, DATEADD(DAY, @VD, q.SubmitDate)), 23)
    FROM dbo.Qt_Quotation q
    WHERE q.QStatus = 'WAIT_PO' AND COALESCE(q.DueDate, DATEADD(DAY, @VD, q.SubmitDate)) < CAST(GETDATE() AS DATE)
      AND (@L IS NULL OR q.QNNo IN (SELECT value FROM OPENJSON(@L))) AND ${QT_MINE('q')}
    ORDER BY q.QNNo`);
  const closed = [], skipped = [];
  for (const x of r.recordset) {
    try {
      await inTran(tx => setStatus(tx, x.QNNo, { st: 'LOST', reason: 'EXPIRED', note: `หมดอายุยืนราคา ${x.ValidTo}`, user: userOf(req) }));
      closed.push(x.QNNo);
    } catch (e) {
      if (!(e.number >= 50000 && e.number < 60000) && !(e instanceof BadRequest)) throw e;
      skipped.push({ no: x.QNNo, why: e.message });
    }
  }
  if (nos) for (const n of nos) if (!closed.includes(n) && !skipped.some(s => s.no === n)) skipped.push({ no: n, why: 'ไม่ใช่ใบรอ PO ที่หมดอายุ หรือไม่อยู่ในความดูแล' });
  res.json({ ok: true, closed, skipped });
}));

/* GET /api/quotation/numbers   เลข QN ทั้งหมด (ใหม่ไปเก่า) สำหรับช่องเปิด QN และปุ่ม ◀ ▶ */
router.get('/numbers', wrap(async (req, res) => {
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT QNNo FROM dbo.Qt_Quotation q WHERE ${QT_MINE('q')}
    ORDER BY QNYear DESC, TRY_CONVERT(INT, SUBSTRING(QNNo, 3, CHARINDEX('/', QNNo + '/') - 3)) DESC, QNNo DESC`);
  res.json(r.recordset.map(x => x.QNNo));
}));

/* GET /api/quotation/hist?no=   ประวัติสถานะของใบ */
router.get('/hist', wrap(async (req, res) => {
  await assertQuote(req, qn(req.query.no));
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
  const work = { st, po: f.PONo, advanceReason: str(b.advanceReason, 300), advanceBy: str(b.advanceBy, 100) };
  const reason = st === 'LOST' ? (str(b.lostReason, 20) || bad('กรุณาเลือกเหตุผลที่ไม่ได้งาน')) : null;
  const user = userOf(req);
  if (no) await assertQuote(req, no); else await assertOpenCust(req, f.CustomerID);
  f.ControlBy = await ownerFor(req, no, f.ControlBy);
  work.user = user; work.mgr = isMgr(req);
  if (!no && f.CustomerID) await assertCredit(await pool(), f.CustomerID, f.QuoPrice);
  if (no && f.CustomerID) {
    const o = (await (await pool()).request().input('No', sql.NVarChar(30), no).query('SELECT QuoPrice FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    if (o && f.QuoPrice > Number(o.QuoPrice || 0)) await assertCredit(await pool(), f.CustomerID, f.QuoPrice, 'เพิ่มยอดใบเสนอราคาไม่ได้');
  }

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
      await setStatus(tx, saved, { st, po: f.PONo, poDate: f.PODate, order: f.OrderReceived, rn: rns[0], reason, user, mgr: work.mgr, advanceReason: work.advanceReason });
    }
    return saved;
  });
  res.json({ ok: true, no: out });
}));

const fmtBaht = v => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

/* ใบที่ต้องอนุมัติก่อนส่ง : ยอดถึงเกณฑ์ระดับ 2 (Qt_ApprovalLevel) หรือกำไรต่ำกว่า 30%
   สถานะอนุมัติจาก v_Qt_ApprovalState : STALE = ยอดหรือกำไรเปลี่ยนหลังอนุมัติ ต้องขอใหม่ */
function approvalBlock(g) {
  const high = g.Gate != null && Number(g.QuoPrice) >= Number(g.Gate);
  const low = Number(g.Below) === 1;
  if ((!high && !low) || g.Approved === 'APPROVED') return null;
  if (g.Approved === 'STALE') return 'ยอดหรือกำไรของใบเปลี่ยนหลังอนุมัติ ต้องขออนุมัติใหม่';
  if (g.Approved === 'PENDING') return 'ใบนี้ยังรออนุมัติไม่ครบทุกระดับ';
  return high ? `ยอดตั้งแต่ ${fmtBaht(g.Gate)} บาท ต้องได้รับอนุมัติก่อนส่งลูกค้า` : 'กำไรต่ำกว่า 30% ต้องได้รับอนุมัติก่อนส่งลูกค้า';
}

async function loadGate(db, no) {
  return (await db.request().input('No', sql.NVarChar(30), no).query(`
    SELECT q.QuotationType, q.QuoPrice, q.CustomerID, q.PONo, q.POFile, q.Revision,
           Review = (SELECT TOP (1) r.Result FROM dbo.Qt_ContractReview r WHERE r.QNNo = q.QNNo ORDER BY r.Attempt DESC),
           /* CreatedAt เป็น DATETIME2(0) : ทบทวนในวินาทีเดียวกับ Revision ยังไม่นับว่าทบทวนหลังออกฉบับใหม่ */
           RevStale = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                            AND ((SELECT TOP (1) rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) IS NULL
                              OR (SELECT TOP (1) rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
                                 <= (SELECT MAX(v.CreatedAt) FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                              OR (SELECT TOP (1) rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) <> 'PASS')
                      THEN 1 ELSE 0 END,
           Below = (SELECT m.BelowTarget FROM dbo.v_Qt_MarginPct m WHERE m.QNNo = q.QNNo),
           Approved = (SELECT s.State FROM dbo.v_Qt_ApprovalState s WHERE s.QNNo = q.QNNo),
           Gate = (SELECT MIN(MinAmount) FROM dbo.Qt_ApprovalLevel WHERE LevelNo > 1),
           HasPoFile = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationFile f WHERE f.QNNo = q.QNNo AND f.Kind = 'PO') THEN 1 ELSE 0 END,
           OpenDisc = (SELECT COUNT(*) FROM dbo.Qt_Discrepancy d WHERE d.QNNo = q.QNNo AND d.Status = 'OPEN')
    FROM dbo.Qt_Quotation q WHERE q.QNNo = @No`)).recordset[0];
}

async function assertWork(db, no, o) {
  const g = await loadGate(db, no);
  if (!g) bad('ไม่พบใบเสนอราคา');
  if (o.st === 'WAIT') {
    const cal = (g.QuotationType || 'Calibration') === 'Calibration';
    if (cal && Number(g.RevStale) === 1 && g.Review === 'PASS')
      bad('ออก Revision แล้ว ต้องทบทวนสัญญาอีกครั้งก่อนส่งลูกค้า');
    if (cal && g.Review !== 'PASS')
      bad('ใบสอบเทียบส่งลูกค้าได้เมื่อทบทวนสัญญาผ่านแล้ว');
    const why = approvalBlock(g);
    if (why) bad(why);
  }
  if (o.st === 'PO' && !Number(g.HasPoFile)) bad('กรุณาแนบไฟล์ PO (PDF หรือรูปภาพ) ก่อนบันทึกได้รับ PO');
  /* วงเงินเครดิต : ตรวจอีกครั้งตอนได้ PO และตอนรับงานที่ยังไม่มี PO (ใบนี้จะกลายเป็นหนี้) */
  if (o.st === 'PO' || (o.st === 'JOB' && !g.PONo && !o.po))
    await assertCredit(db, g.CustomerID, Number(g.QuoPrice) || 0, o.st === 'PO' ? 'บันทึกได้รับ PO ไม่ได้' : 'รับงานไม่ได้');
  /* ISO/IEC 17025 ข้อ 7.1 : ความแตกต่างระหว่างใบเสนอราคากับสัญญาต้องแก้ก่อนเริ่มงาน */
  if (o.st === 'JOB' && Number(g.OpenDisc) > 0)
    bad('ใบนี้มีเรื่องใบเสนอราคาไม่ตรงกับสัญญาที่ยังไม่ได้แก้ ต้องตกลงกับลูกค้าก่อนรับงาน');
  if (o.st === 'JOB' && !g.PONo && !o.po) {
    const party = (await db.request().input('C', sql.VarChar(20), g.CustomerID)
      .query('SELECT CustomerStatus FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0];
    if (!party || party.CustomerStatus !== 'ACTIVE')
      bad('ทำงานก่อน PO ได้เฉพาะลูกค้าประจำ หรือใส่เลข PO และไฟล์ PO');
    if (!o.advanceReason) bad('กรุณาระบุเหตุผลที่ต้องทำงานก่อน PO');
    /* ผู้อนุมัติ = ผู้กดบันทึก ต้องเป็นผู้จัดการฝ่ายขาย / GM / MD (ไม่รับชื่อที่พิมพ์เอง) */
    if (!o.mgr) bad('ทำงานก่อน PO ต้องให้ผู้จัดการฝ่ายขาย / GM / MD เป็นผู้กดบันทึก');
    o.advanceBy = o.user;
  }
  return g;
}

async function setStatus(tx, no, o) {
  const g = await assertWork(tx, no, o);
  if (o.st === 'WAIT' && Number(g.Revision) > 0) {
    const mark = `ส่ง Revision ${g.Revision}`;
    o.note = o.note && o.note.indexOf(mark) < 0 ? `${mark} · ${o.note}` : (o.note || mark);
  }
  if (o.st === 'JOB' && o.advanceReason) o.note = `ทำงานก่อน PO: ${o.advanceReason} · อนุมัติโดย ${o.advanceBy}`;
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
  await assertQuote(req, no);
  const st = UI2DB[b.st] && SETTABLE.concat('SUBMIT').includes(b.st) ? (b.st === 'SUBMIT' ? 'WAIT' : b.st) : bad('สถานะไม่ถูกต้อง');
  const o = { st, po: str(b.po, 50), poDate: date(b.poDate, 'PO Date'), order: num(b.order, 'Order Received', 0), rn: str(b.rn, 30),
    reason: str(b.reason, 20), note: str(b.note, 500), user: userOf(req), mgr: isMgr(req),
    advanceReason: str(b.advanceReason, 300) };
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
  await assertQuote(req, no);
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
  await assertOpenCust(req, cid);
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
  const db = await pool();
  const owners = await db.request().input('L', sql.NVarChar(sql.MAX), JSON.stringify(ids)).query(`
    SELECT DISTINCT e.CustomerID FROM dbo.Rc_RecallTask t
    JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    WHERE t.RecallID IN (SELECT CAST(value AS INT) FROM OPENJSON(@L)) AND NULLIF(e.CustomerID, N'') IS NOT NULL`);
  for (const c of owners.recordset) { await assertOpenCust(req, c.CustomerID); await assertCredit(db, c.CustomerID, 0); }
  const r = await db.request().input('RecallIDs', sql.NVarChar(sql.MAX), ids.join(','))
    .input('SplitMode', sql.VarChar(4), mode).input('CreatedBy', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_CreateFromRecall');
  res.json({ ok: true, created: r.recordset.map(x => x.QNNo) });
}));

/* POST /api/quotation/import-recall-drafts   นำเข้าใบร่างทั้งหมดที่สร้างในหน้า Recall  (ใบละ transaction : ใบที่นำเข้าไม่ได้ข้ามไป) */
router.post('/import-recall-drafts', wrap(async (req, res) => {
  const p = await pool();
  const sc = scopeOf(req);
  const drafts = (await p.request().input('Me', sql.NVarChar(100), sc.me).query(`SELECT NewQNNo FROM dbo.Rc_NewQuotation
    WHERE QStatus = 'DRAFT' AND (@Me IS NULL OR ${SK('SaleName')} = @Me) ORDER BY NewQNNo`)).recordset;
  const created = [], skipped = [];
  for (const d of drafts) {
    try {
      const owners = await p.request().input('D', sql.NVarChar(30), d.NewQNNo).query(`
        SELECT DISTINCT e.CustomerID FROM dbo.Rc_NewQuotationItem i
        JOIN dbo.Rc_RecallTask t ON t.RecallID = i.RecallID
        JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
        WHERE i.NewQNNo = @D AND NULLIF(e.CustomerID, N'') IS NOT NULL`);
      for (const c of owners.recordset) { await assertOpenCust(req, c.CustomerID); await assertCredit(p, c.CustomerID, 0); }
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
    SELECT q.*, Inq = ${d10('q.InquiryDate')}, Sub = ${d10('q.SubmitDate')}, DueD = ${d10('q.DueDate')},
           Review = (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC),
           Approval = (SELECT s.State FROM dbo.v_Qt_ApprovalState s WHERE s.QNNo = q.QNNo),
           Gate = (SELECT MIN(MinAmount) FROM dbo.Qt_ApprovalLevel WHERE LevelNo > 1),
           OpenDisc = (SELECT COUNT(*) FROM dbo.Qt_Discrepancy d WHERE d.QNNo = q.QNNo AND d.Status = 'OPEN'),
           Below = CASE WHEN EXISTS (SELECT 1 FROM dbo.v_Qt_MarginPct m WHERE m.QNNo = q.QNNo AND m.BelowTarget = 1) THEN 1 ELSE 0 END,
           RevStale = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                            AND ((SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) IS NULL
                              OR (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
                                 <= (SELECT MAX(v.CreatedAt) FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
                              OR (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) <> 'PASS')
                      THEN 1 ELSE 0 END,
           UnsentRev = CASE WHEN q.QStatus = 'WAIT_PO' AND q.Revision > 0
                             AND NOT EXISTS (SELECT 1 FROM dbo.Qt_StatusHist h WHERE h.QNNo = q.QNNo
                               AND (h.Note = N'ส่ง Revision ' + CONVERT(NVARCHAR(10), q.Revision)
                                 OR h.Note LIKE N'ส่ง Revision ' + CONVERT(NVARCHAR(10), q.Revision) + N' · %'))
                       THEN 1 ELSE 0 END
    FROM dbo.Qt_Quotation q WHERE q.QNNo = @No;
    SELECT i.*, DueD = ${d10('i.DueDate')}, POD = ${d10('i.PODate')}, FcD = ${d10('i.ForecastDate')}, InvD = ${d10('i.InvoiceDate')}
    FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;
    SELECT D = ${d10('ContactDate')}, Channel, ResultCode, NextD = ${d10('NextFollowDate')}, ContactName, Note, CreatedBy
    FROM dbo.Qt_FollowUpLog WHERE QNNo = @No ORDER BY ContactDate, LogID;
    SELECT D = ${d10('ChangedAt')}, FromStatus, ToStatus, Note, ChangedBy FROM dbo.Qt_StatusHist WHERE QNNo = @No ORDER BY ChangedAt, HistID;
    SELECT Revision, QuoPrice, LinesJson, D = ${d10('CreatedAt')} FROM dbo.Qt_QuotationRevision WHERE QNNo = @No ORDER BY Revision;
    SELECT *, OnD = ${d10('OnSiteDate')} FROM dbo.Qt_CostDetail WHERE QNNo = @No;`);
  const [[h], lines, logs, hist, revs, [c]] = r.recordsets;
  if (!h) bad('ไม่พบใบเสนอราคา ' + no);
  /* Sale เปิดได้เฉพาะใบของลูกค้าตัวเอง หรือที่ตัวเองเป็น Control By / ผู้แนะนำ */
  await assertQuote(req, no);
  const n = v => (v == null ? 0 : Number(v));
  res.json({
    no: h.QNNo, rev: h.Revision, st: DB2UI[h.QStatus] || h.QStatus, type: h.QuotationType || 'Calibration', legacy: h.CreatedBy === 'CalLAB',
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
    review: h.Review || '', approval: h.Approval || '', below: !!h.Below, revStale: !!h.RevStale, unsentRev: !!h.UnsentRev, high: h.Gate != null && n(h.QuoPrice) >= n(h.Gate), openDisc: n(h.OpenDisc),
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
  if (no) await assertQuote(req, no); else await assertOpenCust(req, H.CustomerID);
  H.ControlBy = await ownerFor(req, no, H.ControlBy);
  if (H.CustomerID) {
    const gross = L.reduce((s, l) => s + (l.Qty || 0) * (l.UnitPrice || 0) * (1 - (l.DiscountPct || 0) / 100), 0) - (H.SpecialDiscount || 0);
    const old = no ? (await (await pool()).request().input('No', sql.NVarChar(30), no).query('SELECT QuoPrice FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0] : null;
    if (!old) await assertCredit(await pool(), H.CustomerID, gross);
    else if (gross > Number(old.QuoPrice || 0) + 0.005) await assertCredit(await pool(), H.CustomerID, gross, 'เพิ่มยอดใบเสนอราคาไม่ได้');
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
  await assertQuote(req, no);
  const db = await pool();
  const work = { st: b.st, po: str(b.po, 50), advanceReason: str(b.advanceReason, 300), user: userOf(req), mgr: isMgr(req) };
  await assertWork(db, no, work);
  if (work.st === 'JOB' && work.advanceReason) {
    await db.request().input('No', sql.NVarChar(30), no).input('Note', sql.NVarChar(500), `ทำงานก่อน PO: ${work.advanceReason} · อนุมัติโดย ${work.advanceBy}`).input('User', sql.NVarChar(100), userOf(req))
      .query(`INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
              SELECT QNNo, QStatus, QStatus, @Note, @User FROM dbo.Qt_Quotation WHERE QNNo = @No`);
  }
  await db.request()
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
  await assertQuote(req, qn(req.body.no));
  await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_NewRevision');
  res.json({ ok: true });
}));
router.post('/copy', wrap(async (req, res) => {
  const no = qn(req.body.no);
  await assertQuote(req, no);
  const db = await pool();
  const src = (await db.request().input('No', sql.NVarChar(30), no)
    .query('SELECT CustomerID, QuoPrice FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
  if (src) await assertCredit(db, src.CustomerID, money(src.QuoPrice) || 0);
  const r = await db.request().input('FromQNNo', sql.NVarChar(30), no).output('NewQNNo', sql.NVarChar(30))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Qt_CopyQuotation');
  res.json({ ok: true, no: r.output.NewQNNo });
}));
router.post('/delete', wrap(async (req, res) => {
  await assertQuote(req, qn(req.body.no));
  await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_DeleteDraft');
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/customer?cid=   ข้อมูลลูกค้าสำหรับเติมหน้า Cover Letter : ที่อยู่ / โทร / อีเมล / ผู้ติดต่อ / Sale ล่าสุด
   --------------------------------------------------------------------- */
router.get('/customer', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
  await assertOpenCust(req, cid);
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
    WHERE CustomerID = @Cid AND ControlBy IS NOT NULL ORDER BY ISNULL(SubmitDate, InquiryDate) DESC, CreatedAt DESC;
    SELECT i.Section, i.LabelTH, r.Note
    FROM dbo.Cus_Request r
    JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID
    JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
    WHERE r.UnitID IS NULL AND r.Mode = 'Y' AND p.CustomerNo = @Cid
    ORDER BY i.Section, i.SortNo;`);
  const [[p], ks, [last], reqs] = r.recordsets;
  res.json({
    cid, name: (p && p.Name) || (last && last.CustomerName) || '',
    addr: (last && last.CustAddress) || (p && p.Addr) || '', tel: (last && last.CustTel) || (p && p.Tel) || '',
    email: (last && last.CustEmail) || (p && p.Email) || '', lastSale: (last && last.ControlBy) || '',
    contacts: ks.map(k => k.ContactName + (k.Tel ? ' (' + k.Tel + ')' : '')),
    requests: (reqs || []).map(x => ({ section: x.Section, label: x.LabelTH, note: x.Note || '' })),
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

/* ทบทวนสัญญาก่อนส่งใบสอบเทียบ  ผ่านเมื่อครบทุกข้อ */
router.get('/reviews', wrap(async (req, res) => {
  const no = req.query.no ? qn(req.query.no) : null;
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (200) QNNo, Attempt, ReviewDate = CONVERT(CHAR(10), ReviewDate, 23), ReviewedBy,
           InScope, PointsComplete, MethodAgreed, CustomerReqMet, CapabilityOK, Result, Note
    FROM dbo.Qt_ContractReview
    WHERE (@No IS NULL OR QNNo = @No) AND (@Me IS NULL OR QNNo IN (SELECT q.QNNo FROM dbo.Qt_Quotation q WHERE ${QT_MINE('q')}))
    ORDER BY ReviewID DESC;

    /* ร่างที่ยังไม่ผ่าน และใบที่รอ PO ซึ่งออก Revision หลังทบทวนครั้งล่าสุด ใบเก่าที่ส่งไปก่อนมีกฎนี้ไม่เอามาโชว์ */
    SELECT TOP (100) q.QNNo, q.CustomerName, q.QStatus, q.QuoPrice,
           Review = (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
    FROM dbo.Qt_Quotation q
    WHERE ISNULL(q.QuotationType, N'Calibration') = N'Calibration' AND ${QT_MINE('q')}
      AND (
        (q.QStatus = 'DRAFT' AND ISNULL((SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC), N'') <> 'PASS')
        OR (
          q.QStatus IN ('DRAFT', 'WAIT_PO')
          AND EXISTS (SELECT 1 FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
          AND (
            (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) IS NULL
            OR (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
               <= (SELECT MAX(v.CreatedAt) FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
          )
        )
      )
    ORDER BY q.CreatedAt DESC`);
  const [rows, pending] = r.recordsets;
  res.json({
    rows: rows.map(x => ({
      no: x.QNNo, attempt: x.Attempt, date: String(x.ReviewDate).slice(0, 10), by: x.ReviewedBy,
      scope: !!x.InScope, points: !!x.PointsComplete, method: !!x.MethodAgreed, req: !!x.CustomerReqMet,
      cap: !!x.CapabilityOK, result: x.Result, note: x.Note || '',
    })),
    pending: pending.map(x => ({
      no: x.QNNo, cust: x.CustomerName || '', st: DB2UI[x.QStatus] || x.QStatus,
      amount: money(x.QuoPrice) || 0, review: x.Review || '',
    })),
  });
}));
router.post('/review', wrap(async (req, res) => {
  const b = req.body || {};
  const no = qn(b.no);
  await assertQuote(req, no);
  const by = userOf(req);
  if (!by) bad('กรุณาใส่ชื่อผู้ทบทวน');
  const q = (await (await pool()).request().input('No', sql.NVarChar(30), no)
    .query('SELECT QuotationType FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
  if (!q) bad('ไม่พบใบเสนอราคา ' + no);
  if ((q.QuotationType || 'Calibration') !== 'Calibration') bad('ทบทวนสัญญาใช้กับใบสอบเทียบ');
  const r = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('ReviewedBy', sql.NVarChar(100), by)
    .input('InScope', sql.Bit, bit(b.scope))
    .input('PointsComplete', sql.Bit, bit(b.points))
    .input('MethodAgreed', sql.Bit, bit(b.method))
    .input('CustomerReqMet', sql.Bit, bit(b.req))
    .input('CapabilityOK', sql.Bit, bit(b.cap))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('ReviewDate', sql.Date, date(b.date, 'วันที่ทบทวน'))
    .execute('dbo.sp_Qt_SaveContractReview');
  const row = r.recordset[0] || {};
  res.json({ ok: true, result: row.Result, attempt: row.Attempt });
}));

/* ---------------------------------------------------------------------
   อนุมัติก่อนส่งใบ (กำไรต่ำกว่า 30% หรือยอดถึงเกณฑ์) หลายระดับตาม Qt_ApprovalLevel
   ระดับที่ต้องใช้ = ระดับสูงสุดที่ MinAmount <= ยอดใบ  ตัดสินทีละระดับ คนเดียวอนุมัติได้ระดับเดียว
   --------------------------------------------------------------------- */
router.get('/approvals', wrap(async (req, res) => {
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    SELECT LevelNo, MinAmount, RoleName FROM dbo.Qt_ApprovalLevel ORDER BY LevelNo;
    SELECT TOP (200) a.ApprovalId, a.QNNo, q.CustomerName, q.QuotationType, a.GPPct, a.MinGPPct, a.Status, a.Reason,
           a.RequestedBy, a.DecidedBy, Created = CONVERT(CHAR(10), a.CreatedAt, 23),
           a.RequiredLevel, a.CurrentLevel, a.QuoPrice, CurrentPrice = q.QuoPrice,
           State = CASE WHEN s.ApprovalId = a.ApprovalId THEN s.State ELSE a.Status END
    FROM dbo.Qt_QuoteApproval a
    JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo
    LEFT JOIN dbo.v_Qt_ApprovalState s ON s.QNNo = a.QNNo
    WHERE ${QT_MINE('q')}
    ORDER BY a.ApprovalId DESC;
    SELECT st.ApprovalId, st.LevelNo, st.Decision, st.DecidedBy, st.Note, D = CONVERT(CHAR(16), st.DecidedAt, 120)
    FROM dbo.Qt_QuoteApprovalStep st
    WHERE st.ApprovalId IN (SELECT TOP (200) ApprovalId FROM dbo.Qt_QuoteApproval ORDER BY ApprovalId DESC)
    ORDER BY st.ApprovalId, st.LevelNo;`);
  const [levels, rows, steps] = r.recordsets;
  const role = Object.fromEntries(levels.map(l => [l.LevelNo, l.RoleName]));
  const byId = new Map();
  for (const st of steps) {
    if (!byId.has(st.ApprovalId)) byId.set(st.ApprovalId, []);
    byId.get(st.ApprovalId).push({ level: st.LevelNo, role: role[st.LevelNo] || '', decision: st.Decision, by: st.DecidedBy, note: st.Note || '', at: st.D });
  }
  res.json({
    levels: levels.map(l => ({ level: l.LevelNo, min: money(l.MinAmount), role: l.RoleName })),
    rows: rows.map(x => ({
      id: x.ApprovalId, no: x.QNNo, cust: x.CustomerName, type: x.QuotationType,
      gp: x.GPPct == null ? null : Number(x.GPPct), min: Number(x.MinGPPct), status: x.Status, state: x.State,
      reason: x.Reason || '', by: x.RequestedBy || '', decided: x.DecidedBy || '', date: String(x.Created).slice(0, 10),
      required: x.RequiredLevel, current: x.CurrentLevel, waitRole: x.Status === 'PENDING' ? role[x.CurrentLevel] || '' : '',
      amount: money(x.QuoPrice), nowAmount: money(x.CurrentPrice), steps: byId.get(x.ApprovalId) || [],
    })),
  });
}));
router.post('/approve-request', wrap(async (req, res) => {
  const b = req.body || {};
  await assertQuote(req, qn(b.no));
  const r = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), qn(b.no))
    .input('Reason', sql.NVarChar(500), str(b.reason, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_RequestQuoteApproval');
  const row = r.recordset[0] || {};
  res.json({ ok: true, id: row.ApprovalId, required: row.RequiredLevel });
}));
router.post('/approve', wrap(async (req, res) => {
  const b = req.body || {};
  const decision = b.decision === 'APPROVED' || b.decision === 'REJECTED' ? b.decision : bad('ผลการอนุมัติไม่ถูกต้อง');
  /* สิทธิ์ : ระดับ 1 ผู้จัดการฝ่ายขาย · ระดับ 2 GM · ระดับ 3 MD  ระดับสูงกว่าอนุมัติแทนได้ (ผู้ดูแลระบบไม่ได้อนุมัติ) */
  const p = await pool();
  const lv = (await p.request().input('Q', sql.NVarChar(30), qn(b.no)).query(`
    SELECT a.CurrentLevel, l.RoleCode, l.RoleName FROM dbo.v_Qt_ApprovalState a
    JOIN dbo.Qt_ApprovalLevel l ON l.LevelNo = a.CurrentLevel WHERE a.QNNo = @Q AND a.Status = 'PENDING'`)).recordset[0];
  if (lv) {
    const RANK = { SALES_MGR: 1, GM: 2, MD: 3 };
    const mine = Math.max(0, ...req.user.roles.map(x => RANK[x] || 0));
    if (mine < (RANK[lv.RoleCode] || 1)) { res.status(403).json({ ok: false, error: `ระดับ ${lv.CurrentLevel} ต้องอนุมัติโดย ${lv.RoleName} หรือสูงกว่า` }); return; }
    /* ผู้ขออนุมัติตัดสินคำขอของตัวเองไม่ได้ */
    const rq = (await p.request().input('Q', sql.NVarChar(30), qn(b.no))
      .query("SELECT RequestedBy FROM dbo.Qt_QuoteApproval WHERE QNNo = @Q AND Status = 'PENDING'")).recordset[0];
    if (rq && rq.RequestedBy && rq.RequestedBy === userOf(req)) { res.status(403).json({ ok: false, error: 'ผู้ขออนุมัติอนุมัติคำขอของตัวเองไม่ได้ ต้องให้ผู้อนุมัติคนอื่น' }); return; }
  }
  const r = await p.request()
    .input('QNNo', sql.NVarChar(30), qn(b.no))
    .input('Decision', sql.VarChar(10), decision)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .execute('dbo.sp_Qt_DecideQuoteApproval');
  const row = r.recordset[0] || {};
  res.json({ ok: true, decision, status: row.Status, current: row.CurrentLevel, required: row.RequiredLevel });
}));

/* ---------------------------------------------------------------------
   ไฟล์แนบ : PO และใบขอของลูกค้า (CN)  รับเฉพาะ PDF / PNG / JPG ไม่เกิน 10 MB
   POST /api/quotation/file?no=&kind=PO|CN&name=   body = ไฟล์ (application/octet-stream)
   ไฟล์อยู่ใต้ FILES_DIR (ค่าเริ่มต้น Api/storage) ชื่อบนดิสก์สร้างใหม่ทุกครั้ง ไม่ใช้ชื่อที่ผู้ใช้ส่งมา
   --------------------------------------------------------------------- */
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const FILE_KINDS = ['PO', 'CN'];
const MAX_FILE = 10 * 1024 * 1024;
function sniff(buf) {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return ['application/pdf', '.pdf'];
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
const cleanName = v => String(v || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);

router.post('/file', express.raw({ type: () => true, limit: MAX_FILE }), wrap(async (req, res) => {
  const no = qn(req.query.no);
  await assertQuote(req, no);
  const kind = String(req.query.kind || '').toUpperCase();
  if (!FILE_KINDS.includes(kind)) bad('ชนิดไฟล์ไม่ถูกต้อง');
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) bad('ไม่ได้เลือกไฟล์');
  const t = sniff(buf);
  if (!t) bad('รับเฉพาะไฟล์ PDF, PNG หรือ JPG');
  const name = cleanName(req.query.name) || `${kind}${t[1]}`;
  const rel = `${kind.toLowerCase()}/${no.replace(/[^A-Za-z0-9-]/g, '_')}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${t[1]}`;
  const abs = path.join(FILES_DIR, rel);
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  await fs.promises.writeFile(abs, buf, { flag: 'wx' });
  try {
    const r = await (await pool()).request()
      .input('QNNo', sql.NVarChar(30), no).input('Kind', sql.VarChar(4), kind).input('FileName', sql.NVarChar(200), name)
      .input('StoredPath', sql.NVarChar(400), rel).input('ContentType', sql.VarChar(50), t[0]).input('SizeBytes', sql.Int, buf.length)
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_AddFile');
    res.json({ ok: true, id: r.recordset[0].FileID, name, size: buf.length, type: t[0] });
  } catch (e) {
    await fs.promises.unlink(abs).catch(() => {});
    throw e;
  }
}));

/* GET /api/quotation/files?no=   ไฟล์ทั้งหมดของใบ (ใหม่ไปเก่า) */
router.get('/files', wrap(async (req, res) => {
  await assertQuote(req, qn(req.query.no));
  const r = await (await pool()).request().input('No', sql.NVarChar(30), qn(req.query.no)).query(`
    SELECT FileID, Kind, FileName, ContentType, SizeBytes, UploadedBy, At = CONVERT(CHAR(16), UploadedAt, 120)
    FROM dbo.Qt_QuotationFile WHERE QNNo = @No ORDER BY FileID DESC`);
  res.json(r.recordset.map(f => ({ id: f.FileID, kind: f.Kind, name: f.FileName, type: f.ContentType, size: f.SizeBytes, by: f.UploadedBy || '', at: f.At })));
}));

/* GET /api/quotation/file?id=  หรือ ?no=&kind=  (ไฟล์ล่าสุดของชนิดนั้น)  เปิดในเบราว์เซอร์ */
router.get('/file', wrap(async (req, res) => {
  const db = await pool();
  let f;
  if (req.query.id) {
    const id = num(req.query.id, 'ไฟล์', 1);
    f = (await db.request().input('Id', sql.Int, id).query('SELECT QNNo, FileName, StoredPath, ContentType FROM dbo.Qt_QuotationFile WHERE FileID = @Id')).recordset[0];
  } else {
    const kind = String(req.query.kind || '').toUpperCase();
    if (!FILE_KINDS.includes(kind)) bad('ชนิดไฟล์ไม่ถูกต้อง');
    f = (await db.request().input('No', sql.NVarChar(30), qn(req.query.no)).input('K', sql.VarChar(4), kind).query(`
      SELECT TOP (1) QNNo, FileName, StoredPath, ContentType FROM dbo.Qt_QuotationFile WHERE QNNo = @No AND Kind = @K ORDER BY FileID DESC`)).recordset[0];
  }
  if (f) await assertQuote(req, f.QNNo);
  if (!f) { res.status(404).json({ ok: false, error: 'ไม่พบไฟล์ (ใบเก่าอาจบันทึกไว้แค่ชื่อไฟล์)' }); return; }
  const abs = path.resolve(FILES_DIR, f.StoredPath);
  if (!abs.startsWith(FILES_DIR + path.sep)) bad('ที่เก็บไฟล์ไม่ถูกต้อง');
  if (!fs.existsSync(abs)) { res.status(404).json({ ok: false, error: 'ไฟล์ถูกย้ายหรือลบออกจากเครื่อง server' }); return; }
  const ascii = f.FileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  res.type(f.ContentType);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
  res.sendFile(abs);
}));

/* ---------------------------------------------------------------------
   GET /api/quotation/jobcard?no=   ใบงานสำหรับช่าง : รายการเครื่อง ขอบข่าย คำขอลูกค้า ไม่มีราคา
   --------------------------------------------------------------------- */
router.get('/jobcard', wrap(async (req, res) => {
  const no = qn(req.query.no);
  await assertQuote(req, no);
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT q.QNNo, q.Revision, q.QStatus, q.QuotationType, q.CustomerID, q.CustomerName, q.ContactName, q.ContactTel,
           q.CustAddress, q.DeliverTo, q.Project, q.DeliveryTime, q.ControlBy, q.PONo, q.RemarkReport, q.NoteInItem, q.Branch,
           OnD = ${d10('c.OnSiteDate')}, c.OnSiteArea
    FROM dbo.Qt_Quotation q LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = q.QNNo
    WHERE q.QNNo = @No;
    SELECT i.LineNum, i.CalID, i.Description, i.Manufacturer, i.Model, i.SerialNo, i.Qty, i.ItemType, i.CertType, i.TISI, i.ANAB,
           i.LineStatus, i.NewReceiveNo, DueD = ${d10('i.DueDate')}
    FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;
    SELECT TOP (1) Attempt, ReviewDate = ${d10('ReviewDate')}, ReviewedBy, Result, Note
    FROM dbo.Qt_ContractReview WHERE QNNo = @No ORDER BY Attempt DESC;
    SELECT i.LabelTH, r.Note
    FROM dbo.Cus_Request r
    JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID
    JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
    WHERE r.UnitID IS NULL AND r.Mode = 'Y' AND p.CustomerNo = (SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No)
    ORDER BY i.Section, i.SortNo;
    SELECT DiscrepancyID, D = ${d10('FoundDate')}, Details FROM dbo.Qt_Discrepancy WHERE QNNo = @No AND Status = 'OPEN' ORDER BY DiscrepancyID;`);
  const [[h], lines, [rv], reqs, disc] = r.recordsets;
  if (!h) bad('ไม่พบใบเสนอราคา ' + no);
  res.json({
    no: h.QNNo, rev: h.Revision, st: DB2UI[h.QStatus] || h.QStatus, type: h.QuotationType || 'Calibration',
    cid: h.CustomerID || '', cust: h.CustomerName || '', contact: [h.ContactName, h.ContactTel].filter(Boolean).join(' '),
    addr: h.CustAddress || '', deliverTo: h.DeliverTo || '', project: h.Project || '', delivery: h.DeliveryTime || '',
    sale: h.ControlBy || '', po: h.PONo || '', branch: h.Branch || '', remark: h.RemarkReport || '', noteItem: h.NoteInItem || '',
    onsite: h.OnD || h.OnSiteArea ? { date: h.OnD || '', area: h.OnSiteArea || '' } : null,
    lines: lines.map(l => ({ ln: l.LineNum, calid: l.CalID || '', desc: l.Description || '', manuf: l.Manufacturer || '', model: l.Model || '',
      sn: l.SerialNo || '', qty: Number(l.Qty) || 0, type: l.ItemType || '', cert: l.CertType || '', tisi: l.TISI || '', anab: l.ANAB || '',
      st: l.LineStatus || '', rn: l.NewReceiveNo || '', due: l.DueD || '' })),
    review: rv ? { attempt: rv.Attempt, date: rv.ReviewDate, by: rv.ReviewedBy, result: rv.Result, note: rv.Note || '' } : null,
    requests: reqs.map(x => ({ label: x.LabelTH, note: x.Note || '' })),
    discrepancies: disc.map(x => ({ id: x.DiscrepancyID, date: x.D, details: x.Details })),
  });
}));

/* ---------------------------------------------------------------------
   ความไม่ตรงกันระหว่างใบเสนอราคากับสัญญา / PO  (ISO/IEC 17025 ข้อ 7.1)  เรื่องที่ยังเปิดกันการรับงาน
   --------------------------------------------------------------------- */
const DISC_ST = ['OPEN', 'RESOLVED', 'CANCELLED'];
router.get('/discrepancies', wrap(async (req, res) => {
  const no = req.query.no ? qn(req.query.no) : null;
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).input('Open', sql.Bit, bit(req.query.open)).input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (300) d.DiscrepancyID, d.QNNo, q.CustomerName, D = ${d10('d.FoundDate')}, d.Details, d.ContractRef, d.ContactChannel,
           CD = ${d10('d.ContactDate')}, d.ContactSummary, d.Resolution, d.Status, d.CreatedBy, d.ClosedBy, Closed = ${d10('d.ClosedAt')}
    FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo
    WHERE (@No IS NULL OR d.QNNo = @No) AND (@Open = 0 OR d.Status = 'OPEN') AND ${QT_MINE('q')}
    ORDER BY CASE d.Status WHEN 'OPEN' THEN 0 ELSE 1 END, d.DiscrepancyID DESC`);
  res.json({ rows: r.recordset.map(x => ({ id: x.DiscrepancyID, no: x.QNNo, cust: x.CustomerName || '', date: x.D, details: x.Details,
    ref: x.ContractRef || '', ch: x.ContactChannel || '', contactDate: x.CD || '', summary: x.ContactSummary || '',
    resolution: x.Resolution || '', status: x.Status, by: x.CreatedBy || '', closedBy: x.ClosedBy || '', closed: x.Closed || '' })) });
}));
router.post('/discrepancy', wrap(async (req, res) => {
  const b = req.body || {};
  await assertQuote(req, qn(b.no));
  const r = await (await pool()).request()
    .input('DiscrepancyID', sql.Int, b.id == null || b.id === '' ? null : num(b.id, 'เรื่อง', 1))
    .input('QNNo', sql.NVarChar(30), qn(b.no))
    .input('FoundDate', sql.Date, date(b.date, 'วันที่พบ') || bad('กรุณาใส่วันที่พบ'))
    .input('Details', sql.NVarChar(1000), str(b.details, 1000) || bad('กรุณาระบุว่าไม่ตรงกันอย่างไร'))
    .input('ContractRef', sql.NVarChar(50), str(b.ref, 50))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SaveDiscrepancy');
  res.json({ ok: true, id: r.recordset[0].DiscrepancyID });
}));
router.post('/discrepancy-close', wrap(async (req, res) => {
  const b = req.body || {};
  const status = DISC_ST.includes(b.status) && b.status !== 'OPEN' ? b.status : bad('สถานะไม่ถูกต้อง');
  const ch = str(b.ch, 10);
  if (ch && !CHANNELS.includes(ch)) bad('ช่องทางไม่ถูกต้อง');
  const dq = (await (await pool()).request().input('Id', sql.Int, num(b.id, 'เรื่อง', 1) || 0)
    .query('SELECT QNNo FROM dbo.Qt_Discrepancy WHERE DiscrepancyID = @Id')).recordset[0];
  if (dq) await assertQuote(req, dq.QNNo);
  await (await pool()).request()
    .input('DiscrepancyID', sql.Int, num(b.id, 'เรื่อง', 1) || bad('ไม่ได้ระบุเรื่อง'))
    .input('Status', sql.VarChar(10), status)
    .input('Resolution', sql.NVarChar(1000), str(b.resolution, 1000))
    .input('ContactChannel', sql.VarChar(10), ch)
    .input('ContactDate', sql.Date, date(b.contactDate, 'วันที่ตกลงกับลูกค้า'))
    .input('ContactSummary', sql.NVarChar(1000), str(b.summary, 1000))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_CloseDiscrepancy');
  res.json({ ok: true });
}));

module.exports = router;
