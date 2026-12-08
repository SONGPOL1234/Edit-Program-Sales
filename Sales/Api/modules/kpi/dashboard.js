/* แดชบอร์ดขายของผู้จัดการ : ใบที่ส่งแล้ว สำหรับหน้า /kpi/dashboard.html
   แผนกสอบเทียบจัดจากชื่อเครื่องมือในรายการ เพราะใบไม่ได้เก็บแผนก */
const express = require('express');
const { pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const SECS = ['Electrical', 'Dimension', 'Pressure', 'Temperature', 'Mass', 'Force & Torque', 'Chemical', 'Optical', 'Time & Frequency', 'อื่น ๆ'];
const FEES = ['Calibration', 'Repair', 'Training', 'Product', 'Rental'];
const day = v => v == null ? '' : String(v).slice(0, 10);
const num = v => Math.round((Number(v) || 0) * 100) / 100;
const text = v => v == null ? '' : String(v).trim();

function feeOf(type) {
  const t = text(type).toLowerCase();
  if (t.startsWith('repair')) return 1;
  if (t.startsWith('train')) return 2;
  if (t.startsWith('prod') || t === 'sale') return 3;
  if (t.startsWith('rent')) return 4;
  return 0;
}
function secOf(desc) {
  const s = text(desc).toLowerCase();
  if (/torque|force/.test(s)) return 5;
  if (/balance|weight|scale/.test(s)) return 4;
  if (/thermo|temperature|thermocouple|\brtd\b/.test(s)) return 3;
  if (/pressure|manometer/.test(s)) return 2;
  if (/caliper|ruler|micrometer|gauge block/.test(s)) return 1;
  if (/pyranometer|lux|photometer|optical/.test(s)) return 7;
  if (/conductivity|\bph\b|chemical/.test(s)) return 6;
  if (/stopwatch|frequency|timer/.test(s)) return 8;
  if (/meter|clamp|insulation|battery|voltage|current|electrical|acquisition/.test(s)) return 0;
  return 9;
}
const ST = { WAIT_PO: 'WAIT', PARTIAL_PO: 'PO', PO_RECEIVED: 'PO', JOB_RECEIVED: 'JOB', INVOICED: 'INV', LOST: 'LOST' };

router.get('/sales-dashboard', wrap(async (req, res) => {
  const db = await pool();
  const q = await db.request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT q.QNNo, q.CustomerID, q.CustomerName,
           Sale = ISNULL(NULLIF(LTRIM(RTRIM(q.ControlBy)), N''), N''),
           Sub = CONVERT(CHAR(10), q.SubmitDate, 23),
           Po = CONVERT(CHAR(10), q.PODate, 23),
           q.QStatus, q.QuoPrice, q.OrderReceived, q.SourceType, q.LostReasonCode, q.QuotationType,
           Ch = CASE p.PartyType WHEN 'BROKER' THEN 1 WHEN 'FREELANCE' THEN 2 ELSE 0 END,
           q.PONo, q.InvoiceNo, Inv = CONVERT(CHAR(10), q.InvoiceDate, 23),
           Logs = ISNULL(fu.n, 0), LastLog = CONVERT(CHAR(10), fu.last, 23),
           NextD = CONVERT(CHAR(10), fu.nxt, 23)
    FROM dbo.Qt_Quotation q
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = q.CustomerID
    OUTER APPLY (
      SELECT n = COUNT(*), last = MAX(f.ContactDate), nxt = MIN(f.NextFollowDate)
      FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = q.QNNo
    ) fu
    WHERE q.QStatus NOT IN ('DRAFT', 'CANCELLED');
    SELECT Code = ReasonCode, Text = ReasonText FROM dbo.Rc_CancelReason;
    SELECT i.QNNo, i.Description, Amt = SUM(ISNULL(i.UnitPrice, 0))
    FROM dbo.Qt_QuotationItem i
    JOIN dbo.Qt_Quotation q ON q.QNNo = i.QNNo
    WHERE ISNULL(q.QuotationType, N'Calibration') = N'Calibration' AND q.QStatus NOT IN ('DRAFT', 'CANCELLED')
    GROUP BY i.QNNo, i.Description;
  `);
  const secs = new Map();
  for (const r of q.recordsets[3]) {
    const i = secOf(r.Description);
    const row = secs.get(r.QNNo) || new Map();
    row.set(i, (row.get(i) || 0) + num(r.Amt));
    secs.set(r.QNNo, row);
  }
  res.json({
    ok: true,
    asof: day(q.recordsets[0][0].AsOf),
    fees: FEES,
    chs: ['User', 'Broker', 'Freelance'],
    secs: SECS,
    reasons: Object.fromEntries(q.recordsets[2].map(r => [text(r.Code), text(r.Text)])),
    quotes: q.recordsets[1].map(r => {
      const parts = secs.get(r.QNNo);
      const o = {
        no: text(r.QNNo), cid: text(r.CustomerID), cust: text(r.CustomerName), sale: text(r.Sale),
        sub: day(r.Sub), po: day(r.Po), st: ST[r.QStatus] || r.QStatus,
        amount: num(r.QuoPrice), order: num(r.OrderReceived), src: r.SourceType === 'R' ? 'R' : 'M',
        lost: text(r.LostReasonCode), fee: feeOf(r.QuotationType), ch: Number(r.Ch) || 0,
        poNo: text(r.PONo), invNo: text(r.InvoiceNo), inv: day(r.Inv),
        logs: Number(r.Logs) || 0, last: day(r.LastLog), next: day(r.NextD),
      };
      if (parts) o.secs = [...parts.entries()].map(([k, v]) => [k, num(v)]);
      return o;
    }),
  });
}));

module.exports = router;
