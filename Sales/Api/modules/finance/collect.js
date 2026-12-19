/* บันทึกการทวงหนี้รายใบ : /api/collect   (ตาราง Ac_CollectLog, วิว v_Ac_OpenInvoice  Database/Finance_Collect.sql)
   บัญชี ผู้จัดการ ผู้ดูแลระบบ : ทุกใบ   Sale : เฉพาะใบของลูกค้าตัวเอง (routes/scope.js) ทั้งดูและบันทึก
   บันทึกได้ : Sale บัญชี ผู้จัดการ (ADMIN ผ่าน) */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad, wrap } = require('../../routes/util');
const { need, has, MANAGERS } = require('../../routes/auth');
const { assertMine } = require('../../routes/scope');

const router = express.Router();
const CHANNELS = { PHONE: 'โทรศัพท์', EMAIL: 'อีเมล', LINE: 'LINE', VISIT: 'เข้าพบ', LETTER: 'จดหมาย' };
const RESULTS = { PROMISE: 'ลูกค้านัดจ่าย', NOANSWER: 'ติดต่อไม่ได้', DISPUTE: 'ลูกค้าโต้แย้ง / มีปัญหา', PAIDCLAIM: 'ลูกค้าแจ้งว่าจ่ายแล้ว', OTHER: 'อื่น ๆ' };
const t = v => v == null ? '' : String(v).trim();
const d10 = v => v == null ? '' : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/* ใบค้างชำระ 1 ใบ (ตรวจขอบเขตของ Sale) */
async function openInvoice(req, no) {
  const r = (await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SELECT InvoiceNo, CustomerID, CustomerName, SaleName, Amount, InvoiceDate = CONVERT(CHAR(10), InvoiceDate, 23),
           Due = CONVERT(CHAR(10), Due, 23), DaysOver, IsOver, PromiseDate = CONVERT(CHAR(10), PromiseDate, 23)
    FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @No`)).recordset[0];
  if (!r) bad('ไม่พบใบแจ้งหนี้ที่ยังค้างชำระ');
  await assertMine(req, t(r.CustomerID));
  return r;
}

/* GET /api/collect/log?invoice=   ใบ + ประวัติการทวงทั้งหมด (ใหม่ไปเก่า) */
router.get('/log', wrap(async (req, res) => {
  const no = str(req.query.invoice, 30) || bad('กรุณาระบุเลขใบแจ้งหนี้');
  const inv = await openInvoice(req, no);
  const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SELECT LogID, ContactDate = CONVERT(CHAR(10), ContactDate, 23), Channel, Result, PromiseDate = CONVERT(CHAR(10), PromiseDate, 23),
           PromiseAmt, Note, CreatedBy, CreatedAt = CONVERT(CHAR(16), CreatedAt, 120),
           Closed = CASE WHEN EXISTS (SELECT 1 FROM dbo.Ac_KpiClose k WHERE k.KpiYear = YEAR(ContactDate) AND k.KpiMonth = MONTH(ContactDate)) THEN 1 ELSE 0 END
    FROM dbo.Ac_CollectLog WHERE InvoiceNo = @No ORDER BY ContactDate DESC, LogID DESC`);
  const mgr = has(req.user, ...MANAGERS), me = userOf(req);
  res.json({
    invoice: {
      no: t(inv.InvoiceNo), cid: t(inv.CustomerID), cust: t(inv.CustomerName), sale: t(inv.SaleName), amount: Number(inv.Amount),
      date: d10(inv.InvoiceDate), due: d10(inv.Due), daysOver: Number(inv.DaysOver), over: !!inv.IsOver, promise: d10(inv.PromiseDate),
    },
    channels: CHANNELS, results: RESULTS,
    rows: q.recordset.map(r => ({
      id: r.LogID, date: t(r.ContactDate), channel: t(r.Channel), result: t(r.Result), promise: t(r.PromiseDate),
      promiseAmt: r.PromiseAmt == null ? null : Number(r.PromiseAmt), note: t(r.Note), by: t(r.CreatedBy), at: t(r.CreatedAt),
      canEdit: !r.Closed && (mgr || t(r.CreatedBy) === me),
    })),
  });
}));

/* POST /api/collect/log   { invoice, date, channel, result, promise, promiseAmt, note } */
router.post('/log', need('SALE', 'ACCOUNT', ...MANAGERS), wrap(async (req, res) => {
  const b = req.body || {};
  const no = str(b.invoice, 30) || bad('กรุณาระบุเลขใบแจ้งหนี้');
  const channel = str(b.channel, 10);
  if (!CHANNELS[channel]) bad('ช่องทางไม่ถูกต้อง');
  const result = str(b.result, 10);
  if (!RESULTS[result]) bad('ผลการติดต่อไม่ถูกต้อง');
  await openInvoice(req, no);
  const r = await (await pool()).request()
    .input('InvoiceNo', sql.NVarChar(30), no)
    .input('ContactDate', sql.Date, date(b.date, 'วันที่ติดต่อ') || bad('กรุณาใส่วันที่ติดต่อ'))
    .input('Channel', sql.VarChar(10), channel)
    .input('Result', sql.VarChar(10), result)
    .input('PromiseDate', sql.Date, date(b.promise, 'วันนัดจ่าย'))
    .input('PromiseAmt', sql.Decimal(18, 2), num(b.promiseAmt, 'ยอดนัดจ่าย', 0))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SaveCollectLog');
  res.json({ ok: true, id: r.recordset[0].LogID });
}));

/* บันทึกทวงหนี้ 1 แถว : ตรวจขอบเขตจากลูกค้าของบันทึก (ใบอาจรับเงินแล้ว) */
async function logOf(req, id) {
  const r = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerID FROM dbo.Ac_CollectLog WHERE LogID = @Id')).recordset[0];
  if (!r) bad('ไม่พบบันทึกทวงหนี้');
  await assertMine(req, t(r.CustomerID));
}

/* POST /api/collect/log-edit   { id, date, channel, result, promise, promiseAmt, note, reason }   ผู้บันทึกหรือผู้จัดการ เดือนที่ปิดแล้วแก้ไม่ได้ */
router.post('/log-edit', need('SALE', 'ACCOUNT', ...MANAGERS), wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'บันทึกทวงหนี้', 1) || bad('ไม่ระบุบันทึกทวงหนี้');
  const channel = str(b.channel, 10);
  if (!CHANNELS[channel]) bad('ช่องทางไม่ถูกต้อง');
  const result = str(b.result, 10);
  if (!RESULTS[result]) bad('ผลการติดต่อไม่ถูกต้อง');
  await logOf(req, id);
  await (await pool()).request()
    .input('LogID', sql.Int, id)
    .input('ContactDate', sql.Date, date(b.date, 'วันที่ติดต่อ') || bad('กรุณาใส่วันที่ติดต่อ'))
    .input('Channel', sql.VarChar(10), channel)
    .input('Result', sql.VarChar(10), result)
    .input('PromiseDate', sql.Date, date(b.promise, 'วันนัดจ่าย'))
    .input('PromiseAmt', sql.Decimal(18, 2), num(b.promiseAmt, 'ยอดนัดจ่าย', 0))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('User', sql.NVarChar(100), userOf(req))
    .input('IsMgr', sql.Bit, has(req.user, ...MANAGERS) ? 1 : 0)
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .execute('dbo.sp_Ac_EditCollectLog');
  res.json({ ok: true, id });
}));

/* POST /api/collect/log-void   { id, reason }   ลบบันทึกที่ลงผิด (เก็บค่าเดิมใน Ac_EditHist) */
router.post('/log-void', need('SALE', 'ACCOUNT', ...MANAGERS), wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'บันทึกทวงหนี้', 1) || bad('ไม่ระบุบันทึกทวงหนี้');
  await logOf(req, id);
  await (await pool()).request().input('LogID', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, has(req.user, ...MANAGERS) ? 1 : 0)
    .execute('dbo.sp_Ac_VoidCollectLog');
  res.json({ ok: true });
}));

module.exports = router;
