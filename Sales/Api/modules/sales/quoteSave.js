/* ตรวจหัวใบก่อน POST /api/quotation/save
   ไม่แตะฐาน จึงทดสอบได้โดยไม่เปิด server */
const { bad, str, date, num } = require('../../routes/util');

const SETTABLE = ['DRAFT', 'WAIT', 'PO', 'JOB', 'LOST', 'CANCEL'];
const splitRN = s => [...new Set(String(s || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean))];

function checkSave(b) {
  b = b || {};
  const st = b.st || 'DRAFT';
  if (!SETTABLE.includes(st)) bad('สถานะไม่ถูกต้อง');
  const f = {
    CustomerID: str(b.custId, 20), CustomerName: str(b.custName, 255) || bad('กรุณาระบุลูกค้า'),
    InquiryDate: date(b.inq, 'Received Inquiry Date'), SubmitDate: date(b.sub, 'Submit Date'), DueDate: date(b.due, 'Due Date'),
    QuotationType: str(b.type, 30) || 'Calibration', Subject: str(b.subject, 255),
    QuoPrice: num(b.amount, 'Quotation Price', 0) || 0, CurrencyCode: str(b.curr, 3) || 'THB',
    ControlBy: str(b.sale, 100), PONo: str(b.po, 50), PODate: date(b.poDate, 'PO Date'),
    OrderReceived: num(b.order, 'Order Received', 0) || null, OrderNo: str(b.orderNo, 50), Remarks: str(b.remark, 1000),
    ContactName: str(b.contact, 150), ContactTel: str(b.tel, 50), InvoiceNo: str(b.invNo, 30), InvoiceDate: date(b.invDate, 'Invoice Date'),
  };
  const rns = splitRN(b.reqNo);
  if (rns.some(x => x.length > 30)) bad('เลข RN ยาวเกิน 30 ตัวอักษร');
  if (st === 'PO' && !f.PONo) bad("สถานะ 'ได้ PO แล้ว' ต้องใส่ PO No.");
  if (st === 'JOB' && !rns.length) bad("สถานะ 'รับงานแล้ว' ต้องใส่ Request No. (RN)");
  const reason = st === 'LOST' ? (str(b.lostReason, 20) || bad('กรุณาเลือกเหตุผลที่ไม่ได้งาน')) : null;
  return { st, f, rns, reason, advanceReason: str(b.advanceReason, 300) };
}

module.exports = { checkSave, SETTABLE };
