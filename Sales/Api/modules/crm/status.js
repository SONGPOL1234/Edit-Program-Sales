/* API หน้าจอ Status Checking
   อ่าน : v_St_Status (สถานะคำนวณจากวันที่เอกสาร)
   เขียน : sp_St_SetHold (พักงาน + หมายเหตุ) และ sp_St_AddCertDelivery (บันทึกการส่งใบรับรองให้ลูกค้า) */
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, date, num, wrap } = require('../../routes/util');
const { scopeOf, MY_CUST, SK } = require('../../routes/scope');

const router = express.Router();

const ROW_FIELDS = ['TrackID', 'CalID', 'ReceiveNo', 'CustomerID', 'CustomerName', 'CertName', 'Description', 'Model',
  'Manufacturer', 'SerialNo', 'AssetNo', 'ServiceType', 'ControlBy', 'CustomerReqNo', 'QNNo', 'UnitPrice',
  'Received', 'WONo', 'WODate', 'CalDate', 'CertNo', 'CertDate', 'Returned', 'InvoiceNo', 'InvoiceDate',
  'TaxInvoiceNo', 'TaxInvoiceDate', 'StatusCode', 'HoldCode', 'HoldText', 'Remarks', 'TatDays',
  'IsInLab', 'IsLate', 'IsOnHold', 'WaitReturn', 'WaitInvoice', 'WaitPay', 'IsLatest', 'CertSent', 'BillNo', 'BillDate'];

const BITS = new Set(['IsInLab', 'IsLate', 'IsOnHold', 'WaitReturn', 'WaitInvoice', 'WaitPay', 'IsLatest']);
const cell = (row, f) => {
  const v = row[f];
  if (BITS.has(f)) return v ? 1 : 0;
  if (f === 'UnitPrice') return v == null ? null : Number(v);
  if (f === 'TatDays' || f === 'TrackID') return v == null ? null : Number(v);
  if (typeof v === 'string') return v.trim() || null;
  return v == null ? null : v;
};

/* GET /api/status/data   ทุกรอบที่ซิงก์แล้ว หน้าจอกรองเอง */
router.get('/data', wrap(async (req, res) => {
  /* Sale เห็นเฉพาะเครื่องของลูกค้าตัวเอง หรือใบที่ตัวเองเป็น Control By (@Me = NULL เห็นทั้งหมด) */
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    /* รอชำระ = Invoice เกินกำหนดตามเครดิตเทอมของลูกค้า (v_Ac_OpenInvoice นิยามเดียวกับหน้าทวงหนี้) */
    IF OBJECT_ID('tempdb..#st_over') IS NOT NULL DROP TABLE #st_over;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    SELECT DISTINCT InvoiceNo INTO #st_over FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1 AND Biz = 'CAL';
    /* ขั้นวางบิล : ใบวางบิลล่าสุดที่มี Invoice นี้ ทั้งของโปรแกรมเดิม (tblBill / tblBillList) และที่ระบบนี้ออก (Ac_Bill ที่ไม่ยกเลิก) */
    IF OBJECT_ID('tempdb..#st_bill') IS NOT NULL DROP TABLE #st_bill;
    SELECT InvoiceNo, BillNo, BillDate INTO #st_bill FROM (
      SELECT x.InvoiceNo, x.BillNo, x.BillDate, rn = ROW_NUMBER() OVER (PARTITION BY x.InvoiceNo ORDER BY x.BillDate DESC, x.BillNo DESC)
      FROM (
        SELECT l.InvoiceNo, l.BillNo, BillDate = COALESCE(b.BillDate, b.DocDate)
        FROM dbo.v_CL_BillLine l JOIN dbo.v_CL_Bill b ON b.BillNo = l.BillNo
        WHERE l.InvoiceNo IS NOT NULL
        UNION ALL
        SELECT i.InvNo, b.BillNo, b.BillDate
        FROM dbo.Ac_BillLine l JOIN dbo.Ac_Bill b ON b.BillId = l.BillId AND b.Status = 'O' JOIN dbo.Ac_Inv i ON i.InvId = l.InvId
      ) x
    ) y WHERE y.rn = 1;
    CREATE INDEX IX_st_bill ON #st_bill (InvoiceNo);
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23),
           TatTargetDays, PayFollowDays
    FROM dbo.St_Setting;

    SELECT HoldCode, HoldText FROM dbo.St_HoldReason WHERE IsActive = 1 ORDER BY SortNo, HoldCode;

    SELECT t.TrackID, t.CalID, t.ReceiveNo, t.CustomerID, t.CustomerName, t.CertName, t.Description, t.Model,
           t.Manufacturer, t.SerialNo, t.AssetNo, t.ServiceType, t.ControlBy, t.CustomerReqNo, t.QNNo, t.UnitPrice,
           Received = CONVERT(CHAR(10), t.ReceivedDate, 23), t.WONo, WODate = CONVERT(CHAR(10), t.WODate, 23),
           CalDate = CONVERT(CHAR(10), t.CalDate, 23), t.CertNo, CertDate = CONVERT(CHAR(10), t.CertDate, 23),
           Returned = CONVERT(CHAR(10), t.ReturnedDate, 23), t.InvoiceNo, InvoiceDate = CONVERT(CHAR(10), t.InvoiceDate, 23),
           t.TaxInvoiceNo, TaxInvoiceDate = CONVERT(CHAR(10), t.TaxInvoiceDate, 23),
           t.StatusCode, t.HoldCode, t.HoldText, t.Remarks, t.TatDays,
           t.IsInLab, t.IsLate, t.IsOnHold, t.WaitReturn, t.WaitInvoice,
           WaitPay = CASE WHEN t.TaxInvoiceNo IS NULL AND EXISTS (SELECT 1 FROM #st_over o WHERE o.InvoiceNo = t.InvoiceNo) THEN 1 ELSE 0 END,
           t.IsLatest,
           CertSent = (SELECT CONVERT(CHAR(10), MAX(d.SentDate), 23) FROM dbo.St_CertDelivery d
                       WHERE d.CalID = t.CalID AND d.ReceiveNo = t.ReceiveNo AND d.IsVoid = 0),
           bl.BillNo, BillDate = CONVERT(CHAR(10), bl.BillDate, 23)
    FROM dbo.v_St_Status t
    LEFT JOIN #st_bill bl ON bl.InvoiceNo = LTRIM(RTRIM(t.InvoiceNo))
    WHERE @Me IS NULL OR t.CustomerID IN ${MY_CUST} OR ${SK('t.ControlBy')} = @Me
    ORDER BY t.ReceivedDate DESC, t.CalID, t.TrackID DESC;
    DROP TABLE #st_over; DROP TABLE #st_bill;
  `);
  const meta = q.recordsets[0][0] || { AsOf: null, TatTargetDays: 14, PayFollowDays: 30 };
  res.json({
    asof: meta.AsOf,
    sla: meta.TatTargetDays,
    payDays: meta.PayFollowDays,
    holds: q.recordsets[1].map(h => ({ code: h.HoldCode, text: h.HoldText })),
    fields: ROW_FIELDS,
    rows: q.recordsets[2].map(row => ROW_FIELDS.map(f => cell(row, f))),
  });
}));

/* GET /api/status/dept?calid=&rn=   เวลาเข้า / ออกแต่ละแผนกจาก tblTracking (v_St_DeptTrack, Status_DeptTrack.sql)
   ว่าง = โปรแกรมเดิมไม่ได้บันทึก · Sale เห็นเฉพาะเครื่องที่อยู่ในขอบเขตเดียวกับหน้า data */
router.get('/dept', wrap(async (req, res) => {
  const calid = str(req.query.calid, 50), rn = str(req.query.rn, 30);
  if (!calid || !rn) bad('ไม่ได้ระบุเครื่องหรือเลขที่รับ');
  const r = await (await pool()).request().input('CalID', sql.NVarChar(50), calid).input('RN', sql.NVarChar(30), rn)
    .input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('dbo.v_St_DeptTrack', 'V') IS NULL BEGIN SELECT TOP 0 Seq = 0; RETURN; END;
    SELECT d.Seq, d.Dept, d.DeptName, InAt = CONVERT(CHAR(16), d.InAt, 120), OutAt = CONVERT(CHAR(16), d.OutAt, 120), d.Hours, d.ByName, d.Note
    FROM dbo.v_St_DeptTrack d
    WHERE d.CalID = @CalID AND d.ReceiveNo = @RN
      AND (@Me IS NULL OR EXISTS (SELECT 1 FROM dbo.v_St_Status t WHERE t.CalID = d.CalID AND t.ReceiveNo = d.ReceiveNo
                                  AND (t.CustomerID IN ${MY_CUST} OR ${SK('t.ControlBy')} = @Me)))
    ORDER BY d.Seq;`);
  res.json({ ok: true, rows: r.recordset.map(x => ({ seq: x.Seq, dept: x.Dept, name: x.DeptName, in: x.InAt, out: x.OutAt,
    hours: x.Hours == null ? null : Number(x.Hours), by: x.ByName || '', note: x.Note || '' })) });
}));

/* POST /api/status/hold   {calid, rn, hold, remark}  hold = รหัสเหตุผล หรือค่าว่าง = ไม่พักงาน */
router.post('/hold', wrap(async (req, res) => {
  const calid = str(req.body && req.body.calid, 50);
  const rn = str(req.body && req.body.rn, 30);
  if (!calid || !rn) bad('ไม่ได้ระบุเครื่องหรือเลขที่รับ');
  const raw = str(req.body.hold, 100);
  const remark = str(req.body.remark, 1000);

  const db = await pool();
  const known = await db.request().query(`SELECT HoldCode, HoldText FROM dbo.St_HoldReason WHERE IsActive = 1`);
  let hold = null;
  if (raw) {
    const hit = known.recordset.find(h => h.HoldCode === raw.toUpperCase() || h.HoldText === raw);
    if (!hit) bad('เหตุผลพักงานไม่ถูกต้อง');
    hold = hit.HoldCode;
  }

  const cur = await db.request()
    .input('CalID', sql.NVarChar(50), calid)
    .input('ReceiveNo', sql.NVarChar(30), rn)
    .query(`SELECT InLab = CASE WHEN ReturnedDate IS NULL THEN 1 ELSE 0 END FROM dbo.St_ItemTrack WHERE CalID = @CalID AND ReceiveNo = @ReceiveNo`);
  if (!cur.recordset.length) bad('ไม่พบเครื่องรอบนี้');
  if (hold && !cur.recordset[0].InLab) bad('ส่งคืนแล้ว พักงานไม่ได้');

  await db.request()
    .input('CalID', sql.NVarChar(50), calid)
    .input('ReceiveNo', sql.NVarChar(30), rn)
    .input('HoldCode', sql.VarChar(20), hold)
    .input('Remarks', sql.NVarChar(1000), remark)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_SetHold');
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   การส่งใบรับรองให้ลูกค้า  ส่งได้เมื่อออกใบรับรองแล้ว  ส่งซ้ำได้ (สำเนา)  ยกเลิกรายการที่บันทึกผิดได้โดยระบุเหตุผล
   --------------------------------------------------------------------- */
const CERT_CH = ['EMAIL', 'POST', 'HAND', 'MESSENGER', 'PORTAL', 'OTHER'];

/* GET /api/status/cert-delivery?calid=&rn=   หรือ ?cid=   ประวัติการส่ง */
router.get('/cert-delivery', wrap(async (req, res) => {
  const calid = str(req.query.calid, 50), rn = str(req.query.rn, 30), cid = str(req.query.cid, 20);
  if (!calid && !cid) bad('ไม่ได้ระบุเครื่องหรือลูกค้า');
  const r = await (await pool()).request()
    .input('CalID', sql.NVarChar(50), calid).input('RN', sql.NVarChar(30), rn).input('Cid', sql.NVarChar(20), cid).query(`
    SELECT TOP (500) DeliveryID, CalID, ReceiveNo, CertNo, CustomerID, D = CONVERT(CHAR(10), SentDate, 23), Channel, Recipient,
           TrackingNo, Note, IsVoid, VoidReason, CreatedBy
    FROM dbo.St_CertDelivery
    WHERE (@CalID IS NULL OR CalID = @CalID) AND (@RN IS NULL OR ReceiveNo = @RN) AND (@Cid IS NULL OR CustomerID = @Cid)
    ORDER BY SentDate DESC, DeliveryID DESC`);
  res.json({ rows: r.recordset.map(x => ({ id: x.DeliveryID, calid: x.CalID, rn: x.ReceiveNo, cert: x.CertNo, cid: x.CustomerID || '',
    date: x.D, ch: x.Channel, to: x.Recipient || '', track: x.TrackingNo || '', note: x.Note || '', void: !!x.IsVoid,
    voidReason: x.VoidReason || '', by: x.CreatedBy || '' })) });
}));

/* POST /api/status/cert-delivery   {items:[{calid, rn}], date, ch, to, track, note}   ส่งหลายเครื่องพร้อมกันได้ */
router.post('/cert-delivery', wrap(async (req, res) => {
  const b = req.body || {};
  if (!Array.isArray(b.items) || !b.items.length) bad('ไม่ได้เลือกเครื่อง');
  if (b.items.length > 1000) bad('เลือกเครื่องมากเกินไป (สูงสุด 1,000)');
  const items = b.items.map(x => ({ calid: str(x && x.calid, 50), rn: str(x && x.rn, 30) }));
  if (items.some(x => !x.calid || !x.rn)) bad('รายการเครื่องไม่ครบ');
  const ch = CERT_CH.includes(b.ch) ? b.ch : bad('ช่องทางการส่งไม่ถูกต้อง');
  const r = await (await pool()).request()
    .input('Items', sql.NVarChar(sql.MAX), JSON.stringify(items))
    .input('SentDate', sql.Date, date(b.date, 'วันที่ส่ง') || bad('กรุณาใส่วันที่ส่ง'))
    .input('Channel', sql.VarChar(10), ch)
    .input('Recipient', sql.NVarChar(150), str(b.to, 150))
    .input('TrackingNo', sql.NVarChar(50), str(b.track, 50))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_St_AddCertDelivery');
  res.json({ ok: true, added: r.recordset[0].Added });
}));

/* POST /api/status/cert-delivery-void   {id, reason} */
router.post('/cert-delivery-void', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'รายการ', 1) || bad('ไม่ได้ระบุรายการ');
  const reason = str(b.reason, 300) || bad('กรุณาระบุเหตุผลที่ยกเลิก');
  const r = await (await pool()).request().input('Id', sql.Int, id).input('R', sql.NVarChar(300), reason)
    .query('UPDATE dbo.St_CertDelivery SET IsVoid = 1, VoidReason = @R WHERE DeliveryID = @Id AND IsVoid = 0; SELECT n = @@ROWCOUNT;');
  if (!r.recordset[0].n) bad('ไม่พบรายการ หรือยกเลิกไปแล้ว');
  res.json({ ok: true });
}));

module.exports = router;
