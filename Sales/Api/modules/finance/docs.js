/* เอกสารบัญชี (ขั้น C อ่าน / ขั้น D ออกเอกสาร) ใต้ /api/account  สิทธิ์ ACCOUNT และผู้จัดการ (ตั้งที่ server.js)
   อ่าน : GET /doc/:kind?from=&to=&q=   kind = iv rv bl ct ap pm wh   (q = ค้นทุกช่วงวัน ไม่สนวันที่)
          GET /doc/:kind/{*no}           หัวใบ + รายการ + เอกสารที่เกี่ยวข้อง
          อ่านจากวิวใน Account_Bridge.sql / Account_Issue.sql เท่านั้น ไม่เขียนตารางเดิม
   ออก  : GET /series  POST /series (ผู้จัดการ)  ตั้งว่าเอกสารชนิดไหนระบบนี้ออก
          POST /expense-doc  ออกเลข EI / EE ให้รายจ่ายที่อนุมัติแล้ว
          POST /wht  POST /wht-void  GET /wht-cert/:id  หนังสือรับรองหัก ณ ที่จ่าย (50 ทวิ)
   เลขผู้เสียภาษีของบุคคล (ไม่ขึ้นต้น 0) เป็นเลขบัตรประชาชน : หน้ารายการและไฟล์ส่งออกปิดบางส่วน เต็มเฉพาะหน้ารายละเอียด */
const express = require('express');
const { sql, pool } = require('../../db');
const books = require('./books');
const { buildDocPdf } = require('../../lib/pdf-doc');
const { userOf, str, date, num: reqNum, bad, wrap } = require('../../routes/util');

const router = express.Router();
const n = v => v == null ? 0 : Math.round(Number(v) * 100) / 100;
const t = v => v == null ? null : String(v).trim() || null;
const d = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const b = v => !!v;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = k => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
const isPerson = x => !!x && /^\d{13}$/.test(x) && x[0] !== '0';
const mask = x => isPerson(x) ? x.slice(0, 1) + 'xxxxxxxx' + x.slice(-4) : x;
const PAY = { TRANSFER: 'โอน', CHEQUE: 'เช็ค', CASH: 'เงินสด', OTHER: 'อื่น ๆ' };
const TITLE_PRINT = { bl: 1, ct: 1, ap: 1, pm: 1 };

/* ---------- รายการ ---------- */
const LIST = {
  iv: {
    sql: `
      DECLARE @iv TABLE (InvoiceNo NVARCHAR(30) PRIMARY KEY, InvoiceDate DATE);
      INSERT @iv SELECT TOP (5000) InvoiceNo, InvoiceDate FROM dbo.v_CL_Invoice
      WHERE (@Q IS NULL AND InvoiceDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (InvoiceNo LIKE @Q OR CustomerID LIKE @Q OR CustomerName LIKE @Q OR Subject LIKE @Q OR PONo LIKE @Q OR QNNo LIKE @Q))
      ORDER BY InvoiceDate DESC, InvoiceNo DESC;
      DECLARE @rf DATE = DATEADD(DAY, -60, (SELECT MIN(InvoiceDate) FROM @iv));
      SELECT v.InvoiceNo, v.InvoiceDate, v.CustomerID, v.CustomerName, v.SaleName, v.Subject, v.Net, v.Vat, v.Grand,
             v.DueDate, v.IsPaid, v.IsBilled, v.BilledDate, v.QNNo, v.ReceiveNo, v.PONo, v.PayTerm,
             Cn = (SELECT SUM(c.Diff) FROM dbo.v_CL_CreditNote c WHERE c.RefKind = 'INV' AND c.RefNo = v.InvoiceNo),
             r.ReceiptNo, r.ReceiptDate
      FROM @iv k
      JOIN dbo.v_CL_Invoice v ON v.InvoiceNo = k.InvoiceNo
      LEFT JOIN (SELECT InvoiceNo, ReceiptNo = MIN(ReceiptNo), ReceiptDate = MIN(ReceiptDate)
                 FROM dbo.v_CL_TaxInvoiceRef WHERE IsCancelled = 0 AND ReceiptDate >= @rf GROUP BY InvoiceNo) r ON r.InvoiceNo = LTRIM(RTRIM(k.InvoiceNo))
      ORDER BY v.InvoiceDate DESC, v.InvoiceNo DESC;`,
    map: r => {
      const paid = !!r.ReceiptNo || b(r.IsPaid), due = d(r.DueDate);
      return {
        no: t(r.InvoiceNo), date: d(r.InvoiceDate), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.SaleName), subject: t(r.Subject),
        net: n(r.Net), vat: n(r.Vat), grand: n(r.Grand), cn: n(r.Cn), due, payTerm: t(r.PayTerm), qn: t(r.QNNo), rn: t(r.ReceiveNo), po: t(r.PONo),
        billed: b(r.IsBilled), billedDate: d(r.BilledDate), rv: t(r.ReceiptNo), rvDate: d(r.ReceiptDate),
        status: paid ? 'PAID' : due && due < today() ? 'OVER' : b(r.IsBilled) ? 'BILLED' : 'OPEN',
      };
    },
  },
  rv: {
    sql: `
      SELECT TOP (5000) ReceiptNo, ReceiptDate, CustomerID, CustomerName, SaleName, Subject, RefNo, Net, Vat, WhtPct, Wht, Grand,
             PayMethod, PayOther, ChequeNo, ChequeDate, BankName, IsPaid, IsCancelled, SignBy
      FROM dbo.v_CL_TaxInvoice
      WHERE (@Q IS NULL AND ReceiptDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (ReceiptNo LIKE @Q OR CustomerID LIKE @Q OR CustomerName LIKE @Q OR RefNo LIKE @Q OR Subject LIKE @Q))
      ORDER BY ReceiptDate DESC, ReceiptNo DESC;`,
    map: r => ({
      no: t(r.ReceiptNo), date: d(r.ReceiptDate), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.SaleName), subject: t(r.Subject),
      ref: t(r.RefNo), net: n(r.Net), vat: n(r.Vat), whtPct: r.WhtPct == null ? null : Number(r.WhtPct), wht: n(r.Wht), grand: n(r.Grand),
      pay: t(r.PayMethod), payName: PAY[t(r.PayMethod)] || t(r.PayOther), bank: t(r.BankName), chequeNo: t(r.ChequeNo), chequeDate: d(r.ChequeDate),
      sign: t(r.SignBy), status: b(r.IsCancelled) ? 'CANCEL' : b(r.IsPaid) ? 'PAID' : 'UNPAID',
    }),
  },
  bl: {
    sql: `
      SELECT TOP (5000) b.BillNo, b.DocDate, b.BillDate, b.CustomerID, b.CustomerName, b.BilledBy, b.RefNo, b.Total, b.Vat, b.Grand,
             Lines = (SELECT COUNT(*) FROM dbo.v_CL_BillLine l WHERE l.BillNo = b.BillNo)
      FROM dbo.v_CL_Bill b
      WHERE (@Q IS NULL AND b.DocDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (b.BillNo LIKE @Q OR b.CustomerID LIKE @Q OR b.CustomerName LIKE @Q OR b.RefNo LIKE @Q))
      ORDER BY b.DocDate DESC, b.BillNo DESC;`,
    map: r => ({
      no: t(r.BillNo), date: d(r.DocDate), billDate: d(r.BillDate), cid: t(r.CustomerID), cust: t(r.CustomerName), by: t(r.BilledBy),
      ref: t(r.RefNo), lines: Number(r.Lines || 0), total: n(r.Total), vat: n(r.Vat), grand: n(r.Grand),
    }),
  },
  ct: {
    sql: `
      SELECT TOP (5000) CreditNo, CreditDate, CustomerID, CustomerName, Subject, RefKind, RefNo, RefDate, RefTotal, NewTotal, Diff, Vat, Grand, ApprovedBy
      FROM dbo.v_CL_CreditNote
      WHERE (@Q IS NULL AND CreditDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (CreditNo LIKE @Q OR CustomerID LIKE @Q OR CustomerName LIKE @Q OR RefNo LIKE @Q))
      ORDER BY CreditDate DESC, CreditNo DESC;`,
    map: r => ({
      no: t(r.CreditNo), date: d(r.CreditDate), cid: t(r.CustomerID), cust: t(r.CustomerName), subject: t(r.Subject),
      refKind: t(r.RefKind), ref: t(r.RefNo), refDate: d(r.RefDate), refTotal: n(r.RefTotal), newTotal: n(r.NewTotal),
      diff: n(r.Diff), vat: n(r.Vat), grand: n(r.Grand), approvedBy: t(r.ApprovedBy),
    }),
  },
  ap: {
    sql: `
      SELECT TOP (5000) APNo, APDate, SupInvoiceNo, SuppID, SuppName, ExpCode, ExpName, PONo, DueDate, Total, Discount, Vat, Wht, Grand,
             PaymentNo, PaidDate, IsPaid
      FROM dbo.v_CL_Payable
      WHERE (@Q IS NULL AND APDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (APNo LIKE @Q OR SuppID LIKE @Q OR SuppName LIKE @Q OR SupInvoiceNo LIKE @Q OR PONo LIKE @Q))
      ORDER BY APDate DESC, APNo DESC;`,
    map: r => {
      const due = d(r.DueDate);
      return {
        no: t(r.APNo), date: d(r.APDate), supInv: t(r.SupInvoiceNo), sid: t(r.SuppID), supp: t(r.SuppName), expCode: t(r.ExpCode), expName: t(r.ExpName),
        po: t(r.PONo), due, net: n(Number(r.Total) - Number(r.Discount)), vat: n(r.Vat), wht: n(r.Wht), grand: n(r.Grand),
        pm: t(r.PaymentNo), paidDate: d(r.PaidDate),
        status: b(r.IsPaid) ? 'PAID' : due && due < today() ? 'OVER' : 'OPEN',
      };
    },
  },
  pm: {
    sql: `
      SELECT TOP (5000) p.PaymentNo, p.PayDate, p.SuppID, p.SuppName, p.Subject, p.ExpCode, p.Total, p.Grand, p.PayMethod, p.PayOther,
             p.ChequeNo, p.ChequeDate, p.BankName, p.PayTerm,
             Lines = (SELECT COUNT(*) FROM dbo.v_CL_PaymentVoucherLine l WHERE l.PaymentNo = p.PaymentNo),
             Wht = (SELECT SUM(l.Wht) FROM dbo.v_CL_PaymentVoucherLine l WHERE l.PaymentNo = p.PaymentNo)
      FROM dbo.v_CL_PaymentVoucher p
      WHERE (@Q IS NULL AND p.PayDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (p.PaymentNo LIKE @Q OR p.SuppID LIKE @Q OR p.SuppName LIKE @Q OR p.Subject LIKE @Q))
      ORDER BY p.PayDate DESC, p.PaymentNo DESC;`,
    map: r => ({
      no: t(r.PaymentNo), date: d(r.PayDate), sid: t(r.SuppID), supp: t(r.SuppName), subject: t(r.Subject), expCode: t(r.ExpCode),
      total: n(r.Total), wht: n(r.Wht), grand: n(r.Grand), lines: Number(r.Lines || 0),
      pay: t(r.PayMethod), payName: PAY[t(r.PayMethod)] || t(r.PayOther), bank: t(r.BankName), chequeNo: t(r.ChequeNo),
      chequeDate: d(r.ChequeDate), payTerm: t(r.PayTerm),
    }),
  },
  wh: {
    sql: `
      SELECT TOP (5000) Src, Id, WHNo, WHDate, BookNo, DocNo, PayeeName, TaxNo, IncomeType, FormNo, FormName, PayMode, Base, Pct, Tax, IsVoid, CreatedBy
      FROM dbo.v_Ac_WHTaxAll
      WHERE (@Q IS NULL AND WHDate BETWEEN @From AND @To)
         OR (@Q IS NOT NULL AND (WHNo LIKE @Q OR PayeeName LIKE @Q OR DocNo LIKE @Q OR BookNo LIKE @Q OR TaxNo LIKE @Q))
      ORDER BY WHDate DESC, WHNo DESC;`,
    map: r => ({
      src: t(r.Src), id: r.Id == null ? null : Number(r.Id), no: t(r.WHNo), date: d(r.WHDate), book: t(r.BookNo), doc: t(r.DocNo),
      payee: t(r.PayeeName), taxNo: mask(t(r.TaxNo)), income: t(r.IncomeType), form: r.FormNo == null ? null : Number(r.FormNo),
      formName: t(r.FormName), payMode: r.PayMode == null ? null : Number(r.PayMode),
      base: n(r.Base), pct: r.Pct == null ? null : Number(r.Pct), tax: n(r.Tax), status: b(r.IsVoid) ? 'VOID' : 'OK', by: t(r.CreatedBy),
    }),
  },
};

router.get('/doc/:kind', wrap(async (req, res) => {
  const k = LIST[req.params.kind];
  if (!k) bad('ไม่รู้จักชนิดเอกสาร');
  const to = date(req.query.to, 'ถึงวันที่') || today();
  const from = date(req.query.from, 'ตั้งแต่วันที่') || daysAgo(90);
  if (from > to) bad('ช่วงวันที่ไม่ถูกต้อง');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 800) bad('ช่วงวันที่ยาวเกิน 2 ปี : ใช้ช่องค้นหาแทน');
  const raw = str(req.query.q, 60);
  const q = raw ? '%' + raw.replace(/[[%_]/g, c => '[' + c + ']') + '%' : null;
  const r = await (await pool()).request()
    .input('From', sql.Date, from).input('To', sql.Date, to).input('Q', sql.NVarChar(70), q)
    .query('SET NOCOUNT ON;' + k.sql);
  const own = await books.list(req.params.kind, from, to, raw);
  const rows = r.recordset.map(k.map).concat(own).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no)));
  res.json({ ok: true, kind: req.params.kind, from, to, q: raw, rows, more: rows.length >= 5000 });
}));

/* ---------- รายละเอียด ---------- */
const keyOf = req => {
  const v = req.params.no;
  const raw = Array.isArray(v) ? v.join('/') : String(v == null ? '' : v);
  try { return decodeURIComponent(raw).trim(); } catch (e) { return raw.trim(); }
};
const rows = (rs, f) => (rs || []).map(f);
const LINE = r => ({ item: r.ItemNo, desc: t(r.Description), manuf: t(r.Manuf), model: t(r.Model), unit: t(r.Unit), range: t(r.Range),
  qty: Number(r.Qty || 0), discPct: Number(r.DiscPct || 0), price: n(r.UnitPrice), amount: n(r.Amount) });

const DETAIL = {
  iv: {
    sql: `
      SELECT * FROM dbo.v_CL_Invoice WHERE InvoiceNo = @No;
      SELECT * FROM dbo.v_CL_InvoiceLine WHERE InvoiceNo = @No ORDER BY ItemNo;
      SELECT CalID, CertNo, ReceiveNo, QNNo, Description, Manuf, Model, SerialNo, UnitPrice FROM dbo.v_CL_InvoiceInstrument WHERE InvoiceNo = @No ORDER BY CalID;
      SELECT r.ReceiptNo, r.ReceiptDate, r.Grand, r.IsCancelled, x.Src
      FROM dbo.v_CL_TaxInvoiceRef x JOIN dbo.v_CL_TaxInvoice r ON r.ReceiptNo = x.ReceiptNo
      WHERE x.InvoiceNo = @No AND x.ReceiptDate >= DATEADD(DAY, -60, (SELECT InvoiceDate FROM dbo.v_CL_Invoice WHERE InvoiceNo = @No))
      ORDER BY r.ReceiptDate;
      SELECT b.BillNo, b.DocDate, b.BillDate, b.Grand FROM dbo.v_CL_BillLine l JOIN dbo.v_CL_Bill b ON b.BillNo = l.BillNo WHERE l.InvoiceNo = @No;
      SELECT CreditNo, CreditDate, Diff, Vat, Grand FROM dbo.v_CL_CreditNote WHERE RefKind = 'INV' AND RefNo = @No;`,
    map: ([h, l, ins, rv, bl, ct]) => ({
      head: {
        no: t(h.InvoiceNo), date: d(h.InvoiceDate), cid: t(h.CustomerID), cust: t(h.CustomerName), sale: t(h.SaleName), subject: t(h.Subject),
        total: n(h.Total), discount: n(h.Discount), net: n(h.Net), vatPct: h.VatPct, vat: n(h.Vat), whtPct: h.WhtPct, grand: n(h.Grand),
        qn: t(h.QNNo), rn: t(h.ReceiveNo), po: t(h.PONo), payTerm: t(h.PayTerm), due: d(h.DueDate),
        paid: b(h.IsPaid), billed: b(h.IsBilled), billedDate: d(h.BilledDate),
        receiver: t(h.Receiver), deliverer: t(h.Deliverer), comments: t(h.Comments), note: t(h.Note),
      },
      lines: rows(l, LINE),
      instruments: rows(ins, r => ({ calId: t(r.CalID), cert: t(r.CertNo), rn: t(r.ReceiveNo), qn: t(r.QNNo), desc: t(r.Description),
        manuf: t(r.Manuf), model: t(r.Model), serial: t(r.SerialNo), price: n(r.UnitPrice) })),
      links: [
        ...rows(rv, r => ({ kind: 'rv', no: t(r.ReceiptNo), date: d(r.ReceiptDate), amount: n(r.Grand), note: b(r.IsCancelled) ? 'ยกเลิก' : null })),
        ...rows(bl, r => ({ kind: 'bl', no: t(r.BillNo), date: d(r.DocDate), amount: n(r.Grand), note: r.BillDate ? 'วางบิล ' + d(r.BillDate) : null })),
        ...rows(ct, r => ({ kind: 'ct', no: t(r.CreditNo), date: d(r.CreditDate), amount: n(r.Grand), note: 'ลด ' + n(r.Diff).toLocaleString('en-US') })),
      ],
    }),
  },
  rv: {
    sql: `
      SELECT * FROM dbo.v_CL_TaxInvoice WHERE ReceiptNo = @No;
      SELECT * FROM dbo.v_CL_TaxInvoiceLine WHERE ReceiptNo = @No ORDER BY ItemNo;
      SELECT v.InvoiceNo, v.InvoiceDate, v.Grand, x.Src FROM dbo.v_CL_TaxInvoiceRef x JOIN dbo.v_CL_Invoice v ON v.InvoiceNo = x.InvoiceNo
      WHERE x.ReceiptNo = @No AND x.ReceiptDate = (SELECT ReceiptDate FROM dbo.v_CL_TaxInvoice WHERE ReceiptNo = @No);
      SELECT CreditNo, CreditDate, Diff, Vat, Grand FROM dbo.v_CL_CreditNote WHERE RefKind = 'RV' AND RefNo = @No;`,
    map: ([h, l, iv, ct]) => ({
      head: {
        no: t(h.ReceiptNo), date: d(h.ReceiptDate), cid: t(h.CustomerID), cust: t(h.CustomerName), sale: t(h.SaleName), subject: t(h.Subject),
        ref: t(h.RefNo), total: n(h.Total), discount: n(h.Discount), net: n(h.Net), vatPct: h.VatPct, vat: n(h.Vat),
        whtPct: h.WhtPct, wht: n(h.Wht), grand: n(h.Grand),
        pay: t(h.PayMethod), payName: PAY[t(h.PayMethod)] || t(h.PayOther), chequeNo: t(h.ChequeNo), chequeDate: d(h.ChequeDate),
        bank: t(h.BankName), branch: t(h.BranchName), paidAmount: h.PaidAmount == null ? null : n(h.PaidAmount),
        paid: b(h.IsPaid), cancelled: b(h.IsCancelled), sign: t(h.SignBy), note: t(h.Note),
      },
      lines: rows(l, LINE),
      links: [
        ...rows(iv, r => ({ kind: 'iv', no: t(r.InvoiceNo), date: d(r.InvoiceDate), amount: n(r.Grand), note: r.Src === 'ITEM' ? 'จากเครื่องมือในใบ' : null })),
        ...rows(ct, r => ({ kind: 'ct', no: t(r.CreditNo), date: d(r.CreditDate), amount: n(r.Grand), note: 'ลด ' + n(r.Diff).toLocaleString('en-US') })),
      ],
    }),
  },
  bl: {
    sql: `
      SELECT * FROM dbo.v_CL_Bill WHERE BillNo = @No;
      SELECT l.ItemNo, l.InvoiceNo, l.InvoiceDate, l.Description, l.Total, l.Grand, l.WhtPct, v.IsPaid, v.DueDate
      FROM dbo.v_CL_BillLine l LEFT JOIN dbo.v_CL_Invoice v ON v.InvoiceNo = l.InvoiceNo
      WHERE l.BillNo = @No ORDER BY l.ItemNo;`,
    map: ([h, l]) => ({
      head: {
        no: t(h.BillNo), date: d(h.DocDate), billDate: d(h.BillDate), cid: t(h.CustomerID), cust: t(h.CustomerName), by: t(h.BilledBy),
        ref: t(h.RefNo), total: n(h.Total), discount: n(h.Discount), vatPct: h.VatPct, vat: n(h.Vat), grand: n(h.Grand), note: t(h.Note),
      },
      lines: rows(l, r => ({ item: r.ItemNo, iv: t(r.InvoiceNo), ivDate: d(r.InvoiceDate), desc: t(r.Description), total: n(r.Total),
        grand: n(r.Grand), whtPct: r.WhtPct, due: d(r.DueDate), paid: b(r.IsPaid) })),
      links: rows(l, r => ({ kind: 'iv', no: t(r.InvoiceNo), date: d(r.InvoiceDate), amount: n(r.Grand), note: b(r.IsPaid) ? 'จ่ายแล้ว' : null })),
    }),
  },
  ct: {
    sql: `
      SELECT * FROM dbo.v_CL_CreditNote WHERE CreditNo = @No;
      SELECT * FROM dbo.v_CL_CreditNoteLine WHERE CreditNo = @No ORDER BY ItemNo;`,
    map: ([h, l]) => ({
      head: {
        no: t(h.CreditNo), date: d(h.CreditDate), cid: t(h.CustomerID), cust: t(h.CustomerName), subject: t(h.Subject),
        refKind: t(h.RefKind), ref: t(h.RefNo), refDate: d(h.RefDate), refTotal: n(h.RefTotal), newTotal: n(h.NewTotal),
        diff: n(h.Diff), vatPct: h.VatPct, vat: n(h.Vat), grand: n(h.Grand), approvedBy: t(h.ApprovedBy), note: t(h.Note),
      },
      lines: rows(l, r => ({ item: r.ItemNo, desc: t(r.Description), unit: t(r.Unit), qty: Number(r.Qty || 0),
        prev: n(r.PrevUnitPrice), price: n(r.UnitPrice), amount: n(r.Amount) })),
      links: h.RefNo && { INV: 'iv', RV: 'rv', BILL: 'bl' }[t(h.RefKind)]
        ? [{ kind: { INV: 'iv', RV: 'rv', BILL: 'bl' }[t(h.RefKind)], no: t(h.RefNo), date: d(h.RefDate), amount: n(h.RefTotal), note: 'เอกสารที่อ้าง' }] : [],
    }),
  },
  ap: {
    sql: `
      SELECT * FROM dbo.v_CL_Payable WHERE APNo = @No;
      SELECT p.PaymentNo, p.PayDate, p.Grand FROM dbo.v_CL_PaymentVoucher p
      WHERE p.PaymentNo = (SELECT PaymentNo FROM dbo.v_CL_Payable WHERE APNo = @No);`,
    map: ([h, pm]) => ({
      head: {
        no: t(h.APNo), date: d(h.APDate), supInv: t(h.SupInvoiceNo), sid: t(h.SuppID), supp: t(h.SuppName), expCode: t(h.ExpCode), expName: t(h.ExpName),
        po: t(h.PONo), due: d(h.DueDate), total: n(h.Total), discount: n(h.Discount), vatPct: h.VatPct, vat: n(h.Vat),
        whtPct: h.WhtPct, wht: n(h.Wht), grand: n(h.Grand), remarks: t(h.Remarks), paid: b(h.IsPaid), paidDate: d(h.PaidDate),
      },
      lines: [],
      links: rows(pm, r => ({ kind: 'pm', no: t(r.PaymentNo), date: d(r.PayDate), amount: n(r.Grand), note: 'ใบสำคัญจ่าย' })),
    }),
  },
  pm: {
    sql: `
      SELECT * FROM dbo.v_CL_PaymentVoucher WHERE PaymentNo = @No;
      SELECT * FROM dbo.v_CL_PaymentVoucherLine WHERE PaymentNo = @No ORDER BY ItemNo;
      SELECT APNo, APDate, Grand FROM dbo.v_CL_Payable WHERE PaymentNo = @No;`,
    map: ([h, l, ap]) => ({
      head: {
        no: t(h.PaymentNo), date: d(h.PayDate), sid: t(h.SuppID), supp: t(h.SuppName), subject: t(h.Subject), expCode: t(h.ExpCode),
        total: n(h.Total), grand: n(h.Grand), pay: t(h.PayMethod), payName: PAY[t(h.PayMethod)] || t(h.PayOther),
        chequeNo: t(h.ChequeNo), chequeDate: d(h.ChequeDate), bank: t(h.BankName), branch: t(h.BranchName), payTerm: t(h.PayTerm),
      },
      lines: rows(l, r => ({ item: r.ItemNo, po: t(r.PONo), inv: t(r.InvNo), invDate: d(r.InvDate), desc: t(r.Description),
        total: n(r.Total), vatPct: r.VatPct, vat: n(r.Vat), whtPct: r.WhtPct, wht: n(r.Wht), grand: n(r.Grand) })),
      links: rows(ap, r => ({ kind: 'ap', no: t(r.APNo), date: d(r.APDate), amount: n(r.Grand), note: 'ตั้งหนี้ที่จ่ายด้วยใบนี้' })),
    }),
  },
  wh: {
    sql: `SELECT * FROM dbo.v_Ac_WHTaxAll WHERE WHNo = @No;`,
    map: ([h]) => ({
      head: {
        src: t(h.Src), id: h.Id == null ? null : Number(h.Id), no: t(h.WHNo), date: d(h.WHDate), book: t(h.BookNo), doc: t(h.DocNo),
        payee: t(h.PayeeName), taxNo: t(h.TaxNo), addr: t(h.PayeeAddr), income: t(h.IncomeType), form: h.FormNo, formName: t(h.FormName),
        payMode: h.PayMode, base: n(h.Base), pct: h.Pct == null ? null : Number(h.Pct), tax: n(h.Tax),
        status: b(h.IsVoid) ? 'VOID' : 'OK', voidReason: t(h.VoidReason), by: t(h.CreatedBy),
      },
      lines: [],
      links: [],
    }),
  },
};

/* ---------- พิมพ์ A4 (PDF) ---------- */
/* รายละเอียดเอกสาร : ใบที่ออกจากระบบนี้ (books) ก่อน ไม่มีจึงอ่านจากวิวของโปรแกรมเดิม  ใช้ร่วมกับ e-Tax (etax.js) */
async function loadDetail(kind, no) {
  const own = await books.detail(kind, no);
  if (own) return own;
  const k = DETAIL[kind];
  if (!k) return null;
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query('SET NOCOUNT ON;' + k.sql);
  const sets = r.recordsets;
  if (!sets[0] || !sets[0].length) return null;
  sets[0] = sets[0][0];
  return k.map(sets);
}

async function companyHeader() {
  const c = (await (await pool()).request().query(`
    SELECT TaxID, CompanyNameTh, CompanyNameEn, AddressText, TelText FROM dbo.Qt_FormSetting WHERE SettingID = 1`)).recordset[0] || {};
  return { id: t(c.TaxID), name: t(c.CompanyNameTh), nameEn: t(c.CompanyNameEn), address: t(c.AddressText), phone: t(c.TelText) };
}

async function customerParty(cid) {
  if (!cid) return { name: '', id: null, address: '' };
  const r = (await (await pool()).request().input('C', sql.VarChar(20), cid).query(`
    SELECT TOP (1) p.AccountName, p.NameTH, p.CertificateName, p.TaxID, a.AddressText, a.Province, a.PostCode
    FROM dbo.Cus_Party p LEFT JOIN dbo.Cus_Address a ON a.PartyID = p.PartyID AND a.AddrType = 'BILL'
    WHERE p.CustomerNo = @C AND p.IsActive = 1 AND p.MergedInto IS NULL
    ORDER BY CASE WHEN a.IsDefault = 1 THEN 0 ELSE 1 END, a.AddressID`)).recordset[0] || {};
  return { name: t(r.AccountName || r.CertificateName || r.NameTH), id: t(r.TaxID), address: [t(r.AddressText), t(r.Province), t(r.PostCode)].filter(Boolean).join(' ') };
}

/* ต้องมาก่อน /doc/:kind/{*no} : เลขเอกสารมี / (เช่น BL00467/26) จึงใช้ wildcard แล้วตามด้วย /pdf */
router.get('/doc/:kind/*no/pdf', wrap(async (req, res) => {
  const kind = req.params.kind;
  if (!TITLE_PRINT[kind]) bad('ชนิดนี้ยังไม่รองรับการพิมพ์ PDF');
  const no = keyOf(req);
  if (!no || no.length > 30) bad('เลขที่เอกสารไม่ถูกต้อง');
  const detail = await loadDetail(kind, no);
  if (!detail) { res.status(404).json({ ok: false, error: 'ไม่พบเอกสาร' }); return; }
  const h = detail.head || {};
  const co = await companyHeader();
  const party = h.cid ? await customerParty(h.cid) : { name: h.supp || h.cust || '', id: null, address: '' };
  const pdf = await buildDocPdf(kind, detail, { company: co, party });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="' + kind + '-' + String(h.no || 'doc').replace(/[/\\#?&%\s]+/g, '_') + '.pdf"');
  res.send(Buffer.from(pdf));
}));

router.get('/doc/:kind/{*no}', wrap(async (req, res) => {
  const k = DETAIL[req.params.kind];
  if (!k) bad('ไม่รู้จักชนิดเอกสาร');
  const no = keyOf(req);
  if (!no || no.length > 30) bad('เลขที่เอกสารไม่ถูกต้อง');
  const own = await books.detail(req.params.kind, no);
  if (own) { res.json({ ok: true, kind: req.params.kind, ...own }); return; }
  const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query('SET NOCOUNT ON;' + k.sql);
  const sets = r.recordsets;
  if (!sets[0] || !sets[0].length) { res.status(404).json({ ok: false, error: 'ไม่พบเอกสาร' }); return; }
  sets[0] = sets[0][0];
  res.json({ ok: true, kind: req.params.kind, ...k.map(sets) });
}));

/* ---------- ขั้น D : ผู้ออกเอกสาร ---------- */
router.get('/series', wrap(async (req, res) => {
  const r = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT s.Kind, s.NameTh, s.Issuer, s.CanMove, s.OnFrom, s.Note, s.UpdatedBy, s.UpdatedAt, s.NewN, s.LegacyAfter, r.LegacyLast, r.Legacy30, r.Legacy365
    FROM dbo.v_Ac_DocSeries s LEFT JOIN dbo.v_Ac_DocReadiness r ON r.Kind = s.Kind ORDER BY s.CanMove DESC, s.Kind;
    SELECT TOP (50) Kind, OldIssuer, NewIssuer, OnFrom, Note, UpdatedBy, UpdatedAt FROM dbo.Ac_DocSeriesHist ORDER BY HistId DESC;`);
  res.json({
    ok: true,
    rows: r.recordsets[0].map(x => ({ kind: t(x.Kind), name: t(x.NameTh), issuer: t(x.Issuer), canMove: b(x.CanMove), onFrom: d(x.OnFrom),
      note: t(x.Note), by: t(x.UpdatedBy), at: x.UpdatedAt, newN: Number(x.NewN || 0), legacyAfter: Number(x.LegacyAfter || 0),
      legacyLast: d(x.LegacyLast), legacy30: Number(x.Legacy30 || 0), legacy365: Number(x.Legacy365 || 0) })),
    hist: r.recordsets[1].map(x => ({ kind: t(x.Kind), from: t(x.OldIssuer), to: t(x.NewIssuer), onFrom: d(x.OnFrom), note: t(x.Note), by: t(x.UpdatedBy), at: x.UpdatedAt })),
  });
}));

router.post('/series', wrap(async (req, res) => {
  const x = req.body || {};
  await (await pool()).request()
    .input('Kind', sql.VarChar(4), str(x.kind, 4))
    .input('Issuer', sql.VarChar(6), str(x.issuer, 6))
    .input('OnFrom', sql.Date, date(x.onFrom, 'วันเริ่ม'))
    .input('Note', sql.NVarChar(300), str(x.note, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_SetDocIssuer');
  res.json({ ok: true });
}));

router.get('/expcodes', wrap(async (req, res) => {
  const r = await (await pool()).request().query('SET NOCOUNT ON; SELECT ExpCode, ExpName, MainName FROM dbo.v_CL_ExpCode ORDER BY ExpCode;');
  res.json({ ok: true, rows: r.recordset.map(x => ({ code: t(x.ExpCode), name: t(x.ExpName), main: t(x.MainName) })) });
}));

router.post('/expense-doc', wrap(async (req, res) => {
  const x = req.body || {};
  const id = reqNum(x.id, 'รายจ่าย', 1);
  if (id == null) bad('กรุณาระบุรายจ่าย');
  await require('./assist').needAttach(null, 'EXP', [id], 'รายจ่าย');
  const r = await (await pool()).request()
    .input('ExpenseId', sql.Int, id)
    .input('ExpCode', sql.NVarChar(15), str(x.expCode, 15))
    .input('SupInvoiceNo', sql.NVarChar(30), str(x.supInv, 30))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('DocNo', sql.NVarChar(12))
    .execute('dbo.sp_Ac_IssueExpenseDoc');
  /* วันที่ใบกำกับผู้ขาย (Account_Tools.sql) : ใช้ตรวจสิทธิ์ภาษีซื้อ 6 เดือนและรายงานภาษีซื้อ */
  const supDate = date(x.supDate, 'วันที่ใบกำกับผู้ขาย');
  if (supDate) await (await pool()).request().input('I', sql.Int, id).input('D', sql.Date, supDate)
    .query("IF COL_LENGTH('dbo.Ac_Expense', 'SupInvoiceDate') IS NOT NULL EXEC sp_executesql N'UPDATE dbo.Ac_Expense SET SupInvoiceDate=@D WHERE ExpenseId=@I', N'@I INT, @D DATE', @I, @D");
  res.json({ ok: true, no: r.output.DocNo });
}));

router.post('/wht', wrap(async (req, res) => {
  const x = req.body || {};
  const r = await (await pool()).request()
    .input('WHDate', sql.Date, date(x.date, 'วันที่จ่าย'))
    .input('PayeeName', sql.NVarChar(250), str(x.payee, 250))
    .input('TaxNo', sql.VarChar(20), str(x.taxNo, 20))
    .input('PayeeAddr', sql.NVarChar(400), str(x.addr, 400))
    .input('IncomeType', sql.NVarChar(100), str(x.income, 100))
    .input('PayMode', sql.TinyInt, reqNum(x.payMode, 'ผู้จ่ายเงิน', 1, 4) || 1)
    .input('Base', sql.Decimal(18, 2), reqNum(x.base, 'จำนวนเงินที่จ่าย', 0))
    .input('Pct', sql.Decimal(5, 2), reqNum(x.pct, 'อัตราภาษี', 0, 100))
    .input('SrcKind', sql.VarChar(6), str(x.srcKind, 6))
    .input('SrcRef', sql.NVarChar(30), str(x.srcRef, 30))
    .input('Note', sql.NVarChar(400), str(x.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('WHCertId', sql.Int)
    .output('WHNo', sql.NVarChar(12))
    .execute('dbo.sp_Ac_SaveWHCert');
  res.json({ ok: true, id: r.output.WHCertId, no: r.output.WHNo });
}));

router.post('/wht-void', wrap(async (req, res) => {
  const x = req.body || {};
  const id = reqNum(x.id, 'หนังสือรับรอง', 1);
  if (id == null) bad('กรุณาระบุหนังสือรับรอง');
  await (await pool()).request()
    .input('WHCertId', sql.Int, id)
    .input('Reason', sql.NVarChar(300), str(x.reason, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Ac_VoidWHCert');
  res.json({ ok: true });
}));

/* พิมพ์ 50 ทวิ : ข้อมูลผู้จ่าย (บริษัท) จากตั้งค่าแบบฟอร์มใบเสนอราคา */
router.get('/wht-cert/:id', wrap(async (req, res) => {
  const id = reqNum(req.params.id, 'หนังสือรับรอง', 1);
  const r = await (await pool()).request().input('Id', sql.Int, id).query(`
    SET NOCOUNT ON;
    SELECT * FROM dbo.v_Ac_WHTaxAll WHERE Src = 'SALES' AND Id = @Id;
    SELECT CompanyNameTh, AddressText, TaxID FROM dbo.Qt_FormSetting WHERE SettingID = 1;`);
  const [[h], [co]] = r.recordsets;
  if (!h) { res.status(404).json({ ok: false, error: 'ไม่พบหนังสือรับรอง' }); return; }
  res.json({
    ok: true,
    payer: co ? { name: t(co.CompanyNameTh), addr: t(co.AddressText), taxNo: t(co.TaxID) } : null,
    cert: { no: t(h.WHNo), date: d(h.WHDate), payee: t(h.PayeeName), taxNo: t(h.TaxNo), addr: t(h.PayeeAddr), income: t(h.IncomeType),
      form: h.FormNo, formName: t(h.FormName), payMode: h.PayMode, base: n(h.Base), pct: Number(h.Pct), tax: n(h.Tax),
      status: b(h.IsVoid) ? 'VOID' : 'OK', voidReason: t(h.VoidReason), doc: t(h.DocNo) },
  });
}));

module.exports = router;
module.exports.loadDetail = loadDetail;
