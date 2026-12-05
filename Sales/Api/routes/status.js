/* API หน้าจอ Status Checking
   อ่าน : v_St_Status (สถานะคำนวณจากวันที่เอกสาร)  ·  เขียน : sp_St_SetHold เท่านั้น (พักงาน + หมายเหตุ) */
const express = require('express');
const { sql, pool } = require('../db');
const { bad, userOf, str, wrap } = require('./util');

const router = express.Router();

const ROW_FIELDS = ['TrackID', 'CalID', 'ReceiveNo', 'CustomerID', 'CustomerName', 'CertName', 'Description', 'Model',
  'Manufacturer', 'SerialNo', 'AssetNo', 'ServiceType', 'ControlBy', 'CustomerReqNo', 'QNNo', 'UnitPrice',
  'Received', 'WONo', 'WODate', 'CalDate', 'CertNo', 'CertDate', 'Returned', 'InvoiceNo', 'InvoiceDate',
  'TaxInvoiceNo', 'TaxInvoiceDate', 'StatusCode', 'HoldCode', 'HoldText', 'Remarks', 'TatDays',
  'IsInLab', 'IsLate', 'IsOnHold', 'WaitReturn', 'WaitInvoice', 'WaitPay', 'IsLatest'];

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
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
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
           t.IsInLab, t.IsLate, t.IsOnHold, t.WaitReturn, t.WaitInvoice, t.WaitPay, t.IsLatest
    FROM dbo.v_St_Status t
    ORDER BY t.ReceivedDate DESC, t.CalID, t.TrackID DESC;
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

module.exports = router;
