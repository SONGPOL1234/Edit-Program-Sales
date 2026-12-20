/* เอกสารบัญชีที่ระบบนี้บันทึก : ร่างแก้/ลบได้ ออกแล้วยกเลิกได้ เลข IVN BLN RVN CTN APN PMN
   ไม่เขียนตาราง CalLAB  รายการที่อ่านจากวิวเดิมอยู่ที่ docs.js */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, num, bad, wrap, inTran } = require('../../routes/util');

const router = express.Router();
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const day = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const tx = v => v == null ? null : String(v).trim() || null;
const PAY = { TRANSFER: 'โอน', CHEQUE: 'เช็ค', CASH: 'เงินสด', OTHER: 'อื่น ๆ' };
const PAYS = Object.keys(PAY);
const PREFIX = { iv: 'IVN', bl: 'BLN', rv: 'RVN', ct: 'CTN', ap: 'APN', pm: 'PMN' };

async function run(db, text, pairs) {
  const req = db ? new sql.Request(db) : (await pool()).request();
  for (const [k, type, val] of pairs || []) req.input(k, type, val);
  /* connection ใน pool อาจค้าง SET NOCOUNT ON จากคำสั่งอื่น : ต้องปิดเพื่อให้ rowsAffected นับจริง */
  return req.query('SET NOCOUNT OFF; ' + text);
}
async function openMonth(db, d) {
  await new sql.Request(db).input('D', sql.Date, d).execute('dbo.sp_Ac_AssertOpen');
}
async function custName(db, cid) {
  const r = await run(db, `SELECT AccountName FROM dbo.v_Cus_Master WHERE CustomerNo=@C AND IsActive=1 AND MergedInto IS NULL`, [['C', sql.VarChar(20), cid]]);
  if (!r.recordset[0]) bad('ไม่พบลูกค้าที่ยังใช้งาน');
  return r.recordset[0].AccountName;
}
async function nextNo(db, kind, d) {
  const yy = String(d).slice(2, 4);
  const k = [['K', sql.VarChar(3), kind], ['Y', sql.Char(2), yy]];
  await run(db, `MERGE dbo.Ac_SalesNo WITH (HOLDLOCK) AS t USING (SELECT @K Kind, @Y Yr) s ON t.Kind=s.Kind AND t.Yr=s.Yr WHEN NOT MATCHED THEN INSERT (Kind, Yr, NextNo) VALUES (@K, @Y, 1);`, k);
  const n = (await run(db, `SELECT NextNo n FROM dbo.Ac_SalesNo WITH (UPDLOCK, HOLDLOCK) WHERE Kind=@K AND Yr=@Y`, k)).recordset[0].n;
  await run(db, `UPDATE dbo.Ac_SalesNo SET NextNo=NextNo+1 WHERE Kind=@K AND Yr=@Y`, k);
  return kind + String(n).padStart(n > 9999 ? String(n).length : 4, '0') + '/' + yy;
}
function needNo(v) { const s = str(v, 16); if (s && !/^[A-Z]{2,3}\d+\/\d{2}$/.test(s)) bad('เลขที่เอกสารไม่ถูกต้อง'); return s; }
function reason(v) { const s = str(v, 300); if (!s) bad('กรุณาใส่เหตุผลที่ยกเลิก'); return s; }
function payOf(v) { const s = str(v, 10); if (!PAYS.includes(s)) bad('วิธีรับจ่ายเงินไม่ถูกต้อง'); return s; }
function linesOf(raw) {
  if (!Array.isArray(raw) || !raw.length) bad('กรุณาใส่รายการอย่างน้อย 1 บรรทัด');
  return raw.map((l, i) => {
    const desc = str(l.desc, 255), qty = num(l.qty, 'จำนวน', 0.0001, 1e9), price = num(l.price, 'ราคา', 0, 1e12);
    const disc = num(l.discPct, 'ส่วนลด', 0, 100) || 0;
    if (!desc || qty == null || price == null) bad('รายการต้องมีชื่อ จำนวน และราคา');
    return { n: i + 1, desc, unit: str(l.unit, 20), qty, price, disc, amount: r2(qty * price * (100 - disc) / 100) };
  });
}
function totals(ls, vatPct, discount) {
  const total = r2(ls.reduce((a, l) => a + l.amount, 0));
  if (discount > total) bad('ส่วนลดท้ายใบมากกว่ายอดรายการ');
  const net = r2(total - discount), vat = r2(net * vatPct / 100);
  return { total, net, vat, grand: r2(net + vat) };
}
const ivStat = r => r.Status === 'V' ? 'VOID' : r.Status === 'D' ? 'DRAFT' : r.Paid ? 'PAID' : (day(r.DueDate) && day(r.DueDate) < today() ? 'OVER' : (r.Billed ? 'BILLED' : 'OPEN'));
const docStat = r => r.Status === 'V' ? 'VOID' : r.Status === 'D' ? 'DRAFT' : 'OPEN';

async function hasTable() {
  const r = await run(null, `SELECT id = OBJECT_ID('dbo.Ac_Inv')`);
  return !!r.recordset[0].id;
}

async function list(kind, from, to, raw) {
  if (!PREFIX[kind] || !(await hasTable())) return [];
  const q = raw ? '%' + String(raw).replace(/[[%_]/g, c => '[' + c + ']') + '%' : null;
  const bind = [['From', sql.Date, from], ['To', sql.Date, to], ['Q', sql.NVarChar(70), q]];
  if (kind === 'iv') {
    const r = await run(null, `SELECT i.InvNo no, i.Status, i.InvDate dt, i.CustomerNo cid, i.CustomerName cust, i.Subject subject, i.Net net, i.Vat vat, i.Grand grand,
      i.DueDate due, i.PayTerm payTerm, i.QNNo qn, i.PONo po, i.Billed billed, i.Paid paid,
      cn = (SELECT SUM(c.Diff) FROM dbo.Ac_Ct c WHERE c.Status<>'V' AND ((c.RefKind='INV' AND c.RefId=i.InvId) OR (c.RefKind='RV' AND c.RefId IN (SELECT RvId FROM dbo.Ac_Rv WHERE InvId=i.InvId AND Status<>'V')))),
      rv = (SELECT TOP 1 RvNo FROM dbo.Ac_Rv WHERE InvId=i.InvId AND Status='O' ORDER BY RvId),
      rvDate = (SELECT TOP 1 RvDate FROM dbo.Ac_Rv WHERE InvId=i.InvId AND Status='O' ORDER BY RvId)
      FROM dbo.Ac_Inv i WHERE (@Q IS NULL AND i.InvDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (i.InvNo LIKE @Q OR i.CustomerNo LIKE @Q OR i.CustomerName LIKE @Q OR ISNULL(i.Subject,N'') LIKE @Q OR ISNULL(i.PONo,N'') LIKE @Q OR ISNULL(i.QNNo,N'') LIKE @Q))`, bind);
    return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), cid: tx(x.cid), cust: tx(x.cust), sale: null, subject: tx(x.subject), net: r2(x.net), vat: r2(x.vat), grand: r2(x.grand), cn: r2(x.cn), due: day(x.due), payTerm: tx(x.payTerm), qn: tx(x.qn), rn: null, po: tx(x.po), billed: !!x.billed, billedDate: null, rv: tx(x.rv), rvDate: day(x.rvDate), status: ivStat(x) }));
  }
  if (kind === 'bl') {
    const r = await run(null, `SELECT b.BillNo no, b.Status, b.DocDate dt, b.BillDate bd, b.CustomerNo cid, b.CustomerName cust, b.Total total, b.Vat vat, b.Grand grand,
      ref = STUFF((SELECT N', ' + i.InvNo FROM dbo.Ac_BillLine l JOIN dbo.Ac_Inv i ON i.InvId=l.InvId WHERE l.BillId=b.BillId ORDER BY l.Ln FOR XML PATH(''), TYPE).value('.','NVARCHAR(MAX)'),1,2,N''),
      lines = (SELECT COUNT(*) FROM dbo.Ac_BillLine l WHERE l.BillId=b.BillId)
      FROM dbo.Ac_Bill b WHERE (@Q IS NULL AND b.DocDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (b.BillNo LIKE @Q OR b.CustomerNo LIKE @Q OR b.CustomerName LIKE @Q OR EXISTS (SELECT 1 FROM dbo.Ac_BillLine l JOIN dbo.Ac_Inv i ON i.InvId=l.InvId WHERE l.BillId=b.BillId AND i.InvNo LIKE @Q)))`, bind);
    return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), billDate: day(x.bd), cid: tx(x.cid), cust: tx(x.cust), by: null, ref: tx(x.ref), lines: Number(x.lines || 0), total: r2(x.total), vat: r2(x.vat), grand: r2(x.grand), status: docStat(x) }));
  }
  if (kind === 'rv') {
    const r = await run(null, `SELECT r.RvNo no, r.Status, r.RvDate dt, i.CustomerNo cid, i.CustomerName cust, i.Subject subject, i.InvNo ref, r.Net net, r.Vat vat, r.WhtPct whtPct, r.Wht wht, r.Grand grand, r.PayMethod pay, r.BankName bank
      FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId=r.InvId
      WHERE (@Q IS NULL AND r.RvDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (r.RvNo LIKE @Q OR i.InvNo LIKE @Q OR i.CustomerNo LIKE @Q OR i.CustomerName LIKE @Q))`, bind);
    return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), cid: tx(x.cid), cust: tx(x.cust), sale: null, subject: tx(x.subject), ref: tx(x.ref), net: r2(x.net), vat: r2(x.vat), whtPct: Number(x.whtPct), wht: r2(x.wht), grand: r2(x.grand), pay: tx(x.pay), payName: PAY[tx(x.pay)] || null, bank: tx(x.bank), chequeNo: null, chequeDate: null, sign: null, status: x.Status === 'V' ? 'CANCEL' : x.Status === 'D' ? 'DRAFT' : 'PAID' }));
  }
  if (kind === 'ct') {
    const r = await run(null, `SELECT CtNo no, Status, CtDate dt, CustomerNo cid, CustomerName cust, RefKind refKind, RefNo ref, RefTotal refTotal, NewTotal newTotal, Diff diff, Vat vat, Grand grand
      FROM dbo.Ac_Ct WHERE (@Q IS NULL AND CtDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (CtNo LIKE @Q OR RefNo LIKE @Q OR CustomerNo LIKE @Q OR CustomerName LIKE @Q))`, bind);
    return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), cid: tx(x.cid), cust: tx(x.cust), refKind: tx(x.refKind), ref: tx(x.ref), refTotal: r2(x.refTotal), newTotal: r2(x.newTotal), diff: r2(x.diff), vat: r2(x.vat), grand: r2(x.grand), approvedBy: null, status: docStat(x) }));
  }
  if (kind === 'ap') {
    const r = await run(null, `SELECT a.ApNo no, a.Status, a.ApDate dt, a.SupplierName supp, a.SupInvoiceNo supInv, a.PONo po, a.ExpCode expCode, a.Net net, a.Vat vat, a.Wht wht, a.Grand grand, a.DueDate due, a.Paid paid, p.PmNo pm
      FROM dbo.Ac_Ap a LEFT JOIN dbo.Ac_Pm p ON p.PmId=a.PmId AND p.Status='O'
      WHERE (@Q IS NULL AND a.ApDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (a.ApNo LIKE @Q OR a.SupplierName LIKE @Q OR ISNULL(a.SupInvoiceNo,N'') LIKE @Q OR ISNULL(a.PONo,N'') LIKE @Q))`, bind);
    return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), sid: null, supp: tx(x.supp), supInv: tx(x.supInv), po: tx(x.po), expCode: tx(x.expCode), net: r2(x.net), vat: r2(x.vat), wht: r2(x.wht), grand: r2(x.grand), due: day(x.due), pm: tx(x.pm), status: x.Status === 'V' ? 'VOID' : x.Status === 'D' ? 'DRAFT' : (x.paid ? 'PAID' : (day(x.due) && day(x.due) < today() ? 'OVER' : 'OPEN')) }));
  }
  const r = await run(null, `SELECT PmNo no, Status, PayDate dt, SupplierName supp, Note subject, Total total, Grand grand, PayMethod pay, BankName bank, ChequeNo chequeNo,
    lines = (SELECT COUNT(*) FROM dbo.Ac_PmLine l WHERE l.PmId=dbo.Ac_Pm.PmId), wht = (SELECT SUM(a.Wht) FROM dbo.Ac_PmLine l JOIN dbo.Ac_Ap a ON a.ApId=l.ApId WHERE l.PmId=dbo.Ac_Pm.PmId)
    FROM dbo.Ac_Pm WHERE (@Q IS NULL AND PayDate BETWEEN @From AND @To) OR (@Q IS NOT NULL AND (PmNo LIKE @Q OR SupplierName LIKE @Q OR ISNULL(Note,N'') LIKE @Q))`, bind);
  return r.recordset.map(x => ({ src: 'SALES', no: tx(x.no), date: day(x.dt), sid: null, supp: tx(x.supp), subject: tx(x.subject), lines: Number(x.lines || 0), total: r2(x.total), wht: r2(x.wht), grand: r2(x.grand), pay: tx(x.pay), payName: PAY[tx(x.pay)] || null, bank: tx(x.bank), chequeNo: tx(x.chequeNo), status: docStat(x) }));
}

async function detail(kind, no) {
  if (!PREFIX[kind] || !String(no).startsWith(PREFIX[kind]) || !(await hasTable())) return null;
  if (kind === 'iv') {
    const h = (await run(null, `SELECT * FROM dbo.Ac_Inv WHERE InvNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!h) return null;
    const lines = (await run(null, `SELECT * FROM dbo.Ac_InvLine WHERE InvId=@I ORDER BY Ln`, [['I', sql.Int, h.InvId]])).recordset;
    const rv = (await run(null, `SELECT RvNo, RvDate, Grand, Status FROM dbo.Ac_Rv WHERE InvId=@I`, [['I', sql.Int, h.InvId]])).recordset;
    const bl = (await run(null, `SELECT b.BillNo, b.DocDate, b.BillDate, b.Grand, b.Status FROM dbo.Ac_BillLine l JOIN dbo.Ac_Bill b ON b.BillId=l.BillId WHERE l.InvId=@I`, [['I', sql.Int, h.InvId]])).recordset;
    const ct = (await run(null, `SELECT CtNo, CtDate, Diff, Grand, Status FROM dbo.Ac_Ct WHERE Status<>'X' AND ((RefKind='INV' AND RefId=@I) OR (RefKind='RV' AND RefId IN (SELECT RvId FROM dbo.Ac_Rv WHERE InvId=@I)))`, [['I', sql.Int, h.InvId]])).recordset;
    return { head: { src: 'SALES', id: h.InvId, book: h.Status, no: tx(h.InvNo), date: day(h.InvDate), cid: tx(h.CustomerNo), cust: tx(h.CustomerName), sale: null, subject: tx(h.Subject), total: r2(h.Total), discount: r2(h.Discount), net: r2(h.Net), vatPct: Number(h.VatPct), vat: r2(h.Vat), whtPct: null, grand: r2(h.Grand), qn: tx(h.QNNo), rn: null, po: tx(h.PONo), payTerm: tx(h.PayTerm), due: day(h.DueDate), paid: !!h.Paid, billed: !!h.Billed, billedDate: null, receiver: null, deliverer: null, comments: null, note: tx(h.Note) || tx(h.VoidReason) },
      lines: lines.map(l => ({ item: l.Ln, desc: tx(l.Description), manuf: null, model: null, unit: tx(l.Unit), range: null, qty: Number(l.Qty), discPct: Number(l.DiscPct), price: r2(l.UnitPrice), amount: r2(l.Amount) })),
      instruments: [], links: [...rv.map(x => ({ kind: 'rv', no: tx(x.RvNo), date: day(x.RvDate), amount: r2(x.Grand), note: x.Status === 'V' ? 'ยกเลิก' : x.Status === 'D' ? 'ร่าง' : null })), ...bl.map(x => ({ kind: 'bl', no: tx(x.BillNo), date: day(x.DocDate), amount: r2(x.Grand), note: x.Status === 'V' ? 'ยกเลิก' : 'วางบิล' })), ...ct.map(x => ({ kind: 'ct', no: tx(x.CtNo), date: day(x.CtDate), amount: r2(x.Grand), note: x.Status === 'V' ? 'ยกเลิก' : 'ลด ' + r2(x.Diff) }))] };
  }
  if (kind === 'bl') {
    const h = (await run(null, `SELECT * FROM dbo.Ac_Bill WHERE BillNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!h) return null;
    const lines = (await run(null, `SELECT l.Ln, i.InvNo, i.InvDate, i.Subject, i.Net, i.Grand, i.DueDate, i.Paid FROM dbo.Ac_BillLine l JOIN dbo.Ac_Inv i ON i.InvId=l.InvId WHERE l.BillId=@I ORDER BY l.Ln`, [['I', sql.Int, h.BillId]])).recordset;
    return { head: { src: 'SALES', id: h.BillId, book: h.Status, no: tx(h.BillNo), date: day(h.DocDate), billDate: day(h.BillDate), cid: tx(h.CustomerNo), cust: tx(h.CustomerName), by: tx(h.CreatedBy), ref: lines.map(l => l.InvNo).join(', '), total: r2(h.Total), discount: 0, vatPct: null, vat: r2(h.Vat), grand: r2(h.Grand), note: tx(h.Note) || tx(h.VoidReason) },
      lines: lines.map(l => ({ item: l.Ln, iv: tx(l.InvNo), ivDate: day(l.InvDate), desc: tx(l.Subject), total: r2(l.Net), grand: r2(l.Grand), due: day(l.DueDate), paid: !!l.Paid })),
      links: lines.map(l => ({ kind: 'iv', no: tx(l.InvNo), date: day(l.InvDate), amount: r2(l.Grand), note: l.Paid ? 'จ่ายแล้ว' : null })) };
  }
  if (kind === 'rv') {
    const h = (await run(null, `SELECT r.*, i.CustomerNo, i.CustomerName, i.Subject, i.InvNo, i.VatPct FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId=r.InvId WHERE r.RvNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!h) return null;
    const lines = (await run(null, `SELECT * FROM dbo.Ac_InvLine WHERE InvId=@I ORDER BY Ln`, [['I', sql.Int, h.InvId]])).recordset;
    const ct = (await run(null, `SELECT CtNo, CtDate, Diff, Grand, Status FROM dbo.Ac_Ct WHERE RefKind='RV' AND RefId=@I`, [['I', sql.Int, h.RvId]])).recordset;
    return { head: { src: 'SALES', id: h.RvId, book: h.Status, no: tx(h.RvNo), date: day(h.RvDate), cid: tx(h.CustomerNo), cust: tx(h.CustomerName), sale: null, subject: tx(h.Subject), ref: tx(h.InvNo), invNo: tx(h.InvNo), total: r2(h.Net), discount: 0, net: r2(h.Net), vatPct: Number(h.VatPct), vat: r2(h.Vat), whtPct: Number(h.WhtPct), wht: r2(h.Wht), grand: r2(h.Grand), pay: tx(h.PayMethod), payName: PAY[tx(h.PayMethod)], chequeNo: tx(h.ChequeNo), chequeDate: day(h.ChequeDate), bank: tx(h.BankName), branch: tx(h.BranchName), paidAmount: h.Status === 'O' ? r2(h.Grand) : null, paid: h.Status === 'O', cancelled: h.Status === 'V', sign: null, note: tx(h.Note) || tx(h.VoidReason) },
      lines: lines.map(l => ({ item: l.Ln, desc: tx(l.Description), manuf: null, model: null, qty: Number(l.Qty), discPct: Number(l.DiscPct), price: r2(l.UnitPrice), amount: r2(l.Amount) })),
      links: [{ kind: 'iv', no: tx(h.InvNo), date: null, amount: r2(h.Net) + r2(h.Vat), note: 'ใบแจ้งหนี้' }, ...ct.map(x => ({ kind: 'ct', no: tx(x.CtNo), date: day(x.CtDate), amount: r2(x.Grand), note: x.Status === 'V' ? 'ยกเลิก' : 'ลด ' + r2(x.Diff) }))] };
  }
  if (kind === 'ct') {
    const h = (await run(null, `SELECT * FROM dbo.Ac_Ct WHERE CtNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!h) return null;
    const lines = (await run(null, `SELECT * FROM dbo.Ac_CtLine WHERE CtId=@I ORDER BY Ln`, [['I', sql.Int, h.CtId]])).recordset;
    return { head: { src: 'SALES', id: h.CtId, book: h.Status, no: tx(h.CtNo), date: day(h.CtDate), cid: tx(h.CustomerNo), cust: tx(h.CustomerName), subject: tx(h.Subject), refKind: tx(h.RefKind), ref: tx(h.RefNo), refDate: null, refTotal: r2(h.RefTotal), newTotal: r2(h.NewTotal), diff: r2(h.Diff), vatPct: Number(h.VatPct), vat: r2(h.Vat), grand: r2(h.Grand), approvedBy: tx(h.CreatedBy), note: tx(h.Note) || tx(h.VoidReason) },
      lines: lines.map(l => ({ item: l.Ln, desc: tx(l.Description), unit: tx(l.Unit), qty: Number(l.Qty), prev: r2(l.PrevPrice), price: r2(l.UnitPrice), amount: r2(l.Amount) })),
      links: [{ kind: h.RefKind === 'RV' ? 'rv' : 'iv', no: tx(h.RefNo), date: null, amount: r2(h.RefTotal), note: 'เอกสารที่อ้าง' }] };
  }
  if (kind === 'ap') {
    const h = (await run(null, `SELECT a.*, p.PmNo, p.PayDate FROM dbo.Ac_Ap a LEFT JOIN dbo.Ac_Pm p ON p.PmId=a.PmId WHERE a.ApNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!h) return null;
    return { head: { src: 'SALES', id: h.ApId, book: h.Status, no: tx(h.ApNo), date: day(h.ApDate), supInv: tx(h.SupInvoiceNo), supDate: day(h.SupInvoiceDate), sid: null, supp: tx(h.SupplierName), expCode: tx(h.ExpCode), expName: null, po: tx(h.PONo), due: day(h.DueDate), total: r2(h.Net), discount: 0, vatPct: Number(h.VatPct), vat: r2(h.Vat), whtPct: Number(h.WhtPct), wht: r2(h.Wht), grand: r2(h.Grand), remarks: tx(h.Note) || tx(h.VoidReason), paid: !!h.Paid, paidDate: day(h.PayDate) },
      lines: [], links: h.PmNo ? [{ kind: 'pm', no: tx(h.PmNo), date: day(h.PayDate), amount: r2(h.Grand), note: 'ใบสำคัญจ่าย' }] : [] };
  }
  const h = (await run(null, `SELECT * FROM dbo.Ac_Pm WHERE PmNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
  if (!h) return null;
  const lines = (await run(null, `SELECT l.Ln, a.ApNo, a.ApDate, a.SupInvoiceNo, a.PONo, a.Note, a.Net, a.VatPct, a.Vat, a.WhtPct, a.Wht, a.Grand FROM dbo.Ac_PmLine l JOIN dbo.Ac_Ap a ON a.ApId=l.ApId WHERE l.PmId=@I ORDER BY l.Ln`, [['I', sql.Int, h.PmId]])).recordset;
  return { head: { src: 'SALES', id: h.PmId, book: h.Status, no: tx(h.PmNo), date: day(h.PayDate), sid: null, supp: tx(h.SupplierName), subject: tx(h.Note), expCode: null, total: r2(h.Total), grand: r2(h.Grand), pay: tx(h.PayMethod), payName: PAY[tx(h.PayMethod)], chequeNo: tx(h.ChequeNo), chequeDate: day(h.ChequeDate), bank: tx(h.BankName), branch: tx(h.BranchName), payTerm: null },
    lines: lines.map(l => ({ item: l.Ln, po: tx(l.PONo), inv: tx(l.SupInvoiceNo) || tx(l.ApNo), invDate: day(l.ApDate), desc: tx(l.Note), total: r2(l.Net), vatPct: Number(l.VatPct), vat: r2(l.Vat), whtPct: Number(l.WhtPct), wht: r2(l.Wht), grand: r2(l.Grand) })),
    links: lines.map(l => ({ kind: 'ap', no: tx(l.ApNo), date: day(l.ApDate), amount: r2(l.Grand), note: 'ตั้งหนี้' })) };
}

async function saveInv(b, user) {
  const d0 = date(b.date, 'วันที่'); if (!d0) bad('กรุณาระบุวันที่');
  const cid = str(b.cid, 20); if (!cid) bad('กรุณาระบุลูกค้า');
  const vatPct = num(b.vatPct, 'VAT', 0, 10); if (vatPct == null) bad('กรุณาระบุ VAT');
  const discount = num(b.discount, 'ส่วนลด', 0, 1e12) || 0;
  const ls = linesOf(b.lines), sum = totals(ls, vatPct, discount);
  const no = needNo(b.no);
  return inTran(async db => {
    await openMonth(db, d0);
    const name = await custName(db, cid);
    const qn = str(b.qn, 30);
    if (qn && !(await run(db, `SELECT 1 ok FROM dbo.Qt_Quotation WHERE QNNo=@Q`, [['Q', sql.NVarChar(30), qn]])).recordset[0]) bad('ไม่พบใบเสนอราคา');
    let out = no;
    if (!out) out = await nextNo(db, 'IVN', d0);
    else {
      const cur = (await run(db, `SELECT InvId, Status FROM dbo.Ac_Inv WITH (UPDLOCK, HOLDLOCK) WHERE InvNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0];
      if (!cur) bad('ไม่พบใบแจ้งหนี้'); if (cur.Status !== 'D') bad('แก้ได้เฉพาะฉบับร่าง');
      await run(db, `DELETE dbo.Ac_InvLine WHERE InvId=@I`, [['I', sql.Int, cur.InvId]]);
    }
    if (!no) await run(db, `INSERT dbo.Ac_Inv (InvNo,Status,InvDate,CustomerNo,CustomerName,Subject,PayTerm,DueDate,QNNo,PONo,VatPct,Discount,Note,Total,Net,Vat,Grand,CreatedBy)
      VALUES (@N,'D',@D,@C,@CN,@S,@P,@Due,@Q,@PO,@V,@Disc,@Note,@T,@Net,@Vat,@G,@U)`,
      [['N', sql.NVarChar(16), out], ['D', sql.Date, d0], ['C', sql.VarChar(20), cid], ['CN', sql.NVarChar(200), name], ['S', sql.NVarChar(200), str(b.subject, 200)], ['P', sql.NVarChar(80), str(b.payTerm, 80)], ['Due', sql.Date, date(b.due, 'ครบกำหนด')], ['Q', sql.NVarChar(30), qn], ['PO', sql.NVarChar(40), str(b.po, 40)], ['V', sql.Decimal(5, 2), vatPct], ['Disc', sql.Decimal(18, 2), discount], ['Note', sql.NVarChar(400), str(b.note, 400)], ['T', sql.Decimal(18, 2), sum.total], ['Net', sql.Decimal(18, 2), sum.net], ['Vat', sql.Decimal(18, 2), sum.vat], ['G', sql.Decimal(18, 2), sum.grand], ['U', sql.NVarChar(100), user]]);
    else await run(db, `UPDATE dbo.Ac_Inv SET InvDate=@D,CustomerNo=@C,CustomerName=@CN,Subject=@S,PayTerm=@P,DueDate=@Due,QNNo=@Q,PONo=@PO,VatPct=@V,Discount=@Disc,Note=@Note,Total=@T,Net=@Net,Vat=@Vat,Grand=@G,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE InvNo=@N`,
      [['N', sql.NVarChar(16), out], ['D', sql.Date, d0], ['C', sql.VarChar(20), cid], ['CN', sql.NVarChar(200), name], ['S', sql.NVarChar(200), str(b.subject, 200)], ['P', sql.NVarChar(80), str(b.payTerm, 80)], ['Due', sql.Date, date(b.due, 'ครบกำหนด')], ['Q', sql.NVarChar(30), qn], ['PO', sql.NVarChar(40), str(b.po, 40)], ['V', sql.Decimal(5, 2), vatPct], ['Disc', sql.Decimal(18, 2), discount], ['Note', sql.NVarChar(400), str(b.note, 400)], ['T', sql.Decimal(18, 2), sum.total], ['Net', sql.Decimal(18, 2), sum.net], ['Vat', sql.Decimal(18, 2), sum.vat], ['G', sql.Decimal(18, 2), sum.grand], ['U', sql.NVarChar(100), user]]);
    const id = (await run(db, `SELECT InvId id FROM dbo.Ac_Inv WHERE InvNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0].id;
    for (const l of ls) await run(db, `INSERT dbo.Ac_InvLine (InvId,Ln,Description,Unit,Qty,UnitPrice,DiscPct,Amount) VALUES (@I,@N,@D,@U,@Q,@P,@C,@A)`,
      [['I', sql.Int, id], ['N', sql.Int, l.n], ['D', sql.NVarChar(255), l.desc], ['U', sql.NVarChar(20), l.unit], ['Q', sql.Decimal(18, 2), l.qty], ['P', sql.Decimal(18, 2), l.price], ['C', sql.Decimal(5, 2), l.disc], ['A', sql.Decimal(18, 2), l.amount]]);
    return out;
  });
}

function nos(raw) {
  if (!Array.isArray(raw) || !raw.length) bad('กรุณาเลือกรายการ');
  return [...new Set(raw.map(x => needNo(x)).filter(Boolean))];
}

async function saveBill(b, user) {
  const d0 = date(b.date, 'วันที่ใบ'), bd = date(b.billDate, 'วันวางบิล') || d0;
  if (!d0) bad('กรุณาระบุวันที่');
  const cid = str(b.cid, 20); if (!cid) bad('กรุณาระบุลูกค้า');
  const pick = nos(b.invoices), no = needNo(b.no);
  return inTran(async db => {
    await openMonth(db, d0);
    const name = await custName(db, cid);
    const rows = (await run(db, `SELECT InvId, InvNo, Net, Vat, Grand, Status, CustomerNo, Billed FROM dbo.Ac_Inv WHERE InvNo IN (SELECT value FROM OPENJSON(@J))`, [['J', sql.NVarChar(sql.MAX), JSON.stringify(pick)]])).recordset;
    if (rows.length !== pick.length || rows.some(x => x.Status !== 'O' || tx(x.CustomerNo) !== cid || x.Billed)) bad('เลือกได้เฉพาะใบแจ้งหนี้ของระบบนี้ที่ออกแล้ว เป็นลูกค้าเดียวกัน และยังไม่วางบิล');
    let out = no, id;
    if (!out) { out = await nextNo(db, 'BLN', d0); }
    else {
      const cur = (await run(db, `SELECT BillId, Status FROM dbo.Ac_Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0];
      if (!cur || cur.Status !== 'D') bad('แก้ได้เฉพาะฉบับร่าง');
      id = cur.BillId;
      await run(db, `DELETE dbo.Ac_BillLine WHERE BillId=@I`, [['I', sql.Int, id]]);
    }
    const total = r2(rows.reduce((a, x) => a + Number(x.Net), 0)), vat = r2(rows.reduce((a, x) => a + Number(x.Vat), 0)), grand = r2(rows.reduce((a, x) => a + Number(x.Grand), 0));
    if (!no) {
      await run(db, `INSERT dbo.Ac_Bill (BillNo,Status,DocDate,BillDate,CustomerNo,CustomerName,Note,Total,Vat,Grand,CreatedBy) VALUES (@N,'D',@D,@B,@C,@CN,@Note,@T,@V,@G,@U)`,
        [['N', sql.NVarChar(16), out], ['D', sql.Date, d0], ['B', sql.Date, bd], ['C', sql.VarChar(20), cid], ['CN', sql.NVarChar(200), name], ['Note', sql.NVarChar(400), str(b.note, 400)], ['T', sql.Decimal(18, 2), total], ['V', sql.Decimal(18, 2), vat], ['G', sql.Decimal(18, 2), grand], ['U', sql.NVarChar(100), user]]);
      id = (await run(db, `SELECT BillId id FROM dbo.Ac_Bill WHERE BillNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0].id;
    } else await run(db, `UPDATE dbo.Ac_Bill SET DocDate=@D,BillDate=@B,CustomerNo=@C,CustomerName=@CN,Note=@Note,Total=@T,Vat=@V,Grand=@G,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE BillId=@I`,
      [['I', sql.Int, id], ['D', sql.Date, d0], ['B', sql.Date, bd], ['C', sql.VarChar(20), cid], ['CN', sql.NVarChar(200), name], ['Note', sql.NVarChar(400), str(b.note, 400)], ['T', sql.Decimal(18, 2), total], ['V', sql.Decimal(18, 2), vat], ['G', sql.Decimal(18, 2), grand], ['U', sql.NVarChar(100), user]]);
    let n = 1;
    for (const row of rows.sort((a, c) => String(a.InvNo).localeCompare(String(c.InvNo)))) {
      await run(db, `INSERT dbo.Ac_BillLine (BillId,Ln,InvId) VALUES (@B,@N,@I)`, [['B', sql.Int, id], ['N', sql.Int, n++], ['I', sql.Int, row.InvId]]);
    }
    return out;
  });
}

async function saveRv(b, user) {
  const d0 = date(b.date, 'วันที่'); if (!d0) bad('กรุณาระบุวันที่');
  const invNo = needNo(b.invNo); if (!invNo) bad('กรุณาเลือกใบแจ้งหนี้');
  const whtPct = num(b.whtPct, 'หัก ณ ที่จ่าย', 0, 15); if (whtPct == null) bad('กรุณาระบุหัก ณ ที่จ่าย');
  const pay = payOf(b.pay), no = needNo(b.no);
  return inTran(async db => {
    await openMonth(db, d0);
    const inv = (await run(db, `SELECT * FROM dbo.Ac_Inv WHERE InvNo=@N AND Status='O'`, [['N', sql.NVarChar(16), invNo]])).recordset[0];
    if (!inv) bad('เลือกใบแจ้งหนี้ที่ออกแล้วในระบบนี้');
    /* ใบลดหนี้ที่อ้างใบแจ้งหนี้ (ออกแล้ว) ลดฐานของใบกำกับ */
    const cn = Number((await run(db, `SELECT ISNULL(SUM(Diff),0) s FROM dbo.Ac_Ct WHERE Status='O' AND RefKind='INV' AND RefId=@I`, [['I', sql.Int, inv.InvId]])).recordset[0].s);
    const net = r2(Number(inv.Net) - cn), vat = cn ? r2(net * Number(inv.VatPct) / 100) : r2(inv.Vat);
    const wht = r2(net * whtPct / 100), grand = r2(net + vat - wht);
    if (grand < 0) bad('หัก ณ ที่จ่ายมากเกินยอดใบ');
    let out = no;
    if (!out) out = await nextNo(db, 'RVN', d0);
    const clash = (await run(db, `SELECT RvNo FROM dbo.Ac_Rv WHERE InvId=@I AND Status<>'V' AND RvNo<>@N`, [['I', sql.Int, inv.InvId], ['N', sql.NVarChar(16), out || '']])).recordset[0];
    if (clash) bad('ใบแจ้งหนี้นี้มีใบกำกับที่ยังไม่ยกเลิกแล้ว');
    const vals = [['D', sql.Date, d0], ['I', sql.Int, inv.InvId], ['W', sql.Decimal(5, 2), whtPct], ['WA', sql.Decimal(18, 2), wht], ['Net', sql.Decimal(18, 2), net], ['Vat', sql.Decimal(18, 2), vat], ['G', sql.Decimal(18, 2), grand], ['P', sql.VarChar(10), pay], ['Bank', sql.NVarChar(100), str(b.bank, 100)], ['Br', sql.NVarChar(100), str(b.branch, 100)], ['Ch', sql.NVarChar(40), str(b.chequeNo, 40)], ['Cd', sql.Date, date(b.chequeDate, 'วันที่เช็ค')], ['Note', sql.NVarChar(400), str(b.note, 400)], ['U', sql.NVarChar(100), user]];
    if (!no) await run(db, `INSERT dbo.Ac_Rv (RvNo,Status,RvDate,InvId,WhtPct,Wht,Net,Vat,Grand,PayMethod,BankName,BranchName,ChequeNo,ChequeDate,Note,CreatedBy) VALUES (@N,'D',@D,@I,@W,@WA,@Net,@Vat,@G,@P,@Bank,@Br,@Ch,@Cd,@Note,@U)`, [['N', sql.NVarChar(16), out], ...vals]);
    else {
      if (!(await run(db, `SELECT 1 ok FROM dbo.Ac_Rv WHERE RvNo=@N AND Status='D'`, [['N', sql.NVarChar(16), out]])).recordset[0]) bad('แก้ได้เฉพาะฉบับร่าง');
      await run(db, `UPDATE dbo.Ac_Rv SET RvDate=@D,InvId=@I,WhtPct=@W,Wht=@WA,Net=@Net,Vat=@Vat,Grand=@G,PayMethod=@P,BankName=@Bank,BranchName=@Br,ChequeNo=@Ch,ChequeDate=@Cd,Note=@Note,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE RvNo=@N`, [['N', sql.NVarChar(16), out], ...vals]);
    }
    return out;
  });
}

async function saveCt(b, user) {
  const d0 = date(b.date, 'วันที่'); if (!d0) bad('กรุณาระบุวันที่');
  const refKind = str(b.refKind, 3); if (!['INV', 'RV'].includes(refKind)) bad('อ้างได้เฉพาะใบแจ้งหนี้หรือใบกำกับ');
  const refNo = needNo(b.refNo); if (!refNo) bad('กรุณาเลือกเอกสารที่อ้าง');
  const no = needNo(b.no);
  if (!Array.isArray(b.lines) || !b.lines.length) bad('กรุณาใส่ราคาใหม่');
  return inTran(async db => {
    await openMonth(db, d0);
    let refId, invId, cust, cname, subject, pct, srcNet;
    if (refKind === 'INV') {
      const inv = (await run(db, `SELECT * FROM dbo.Ac_Inv WHERE InvNo=@N AND Status='O'`, [['N', sql.NVarChar(16), refNo]])).recordset[0];
      if (!inv) bad('ไม่พบใบแจ้งหนี้ที่ออกแล้ว');
      refId = inv.InvId; invId = inv.InvId; cust = inv.CustomerNo; cname = inv.CustomerName; subject = inv.Subject; pct = Number(inv.VatPct); srcNet = Number(inv.Net);
    } else {
      const rv = (await run(db, `SELECT r.RvId, i.InvId, i.CustomerNo, i.CustomerName, i.Subject, i.VatPct, i.Net FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId=r.InvId WHERE r.RvNo=@N AND r.Status='O'`, [['N', sql.NVarChar(16), refNo]])).recordset[0];
      if (!rv) bad('ไม่พบใบกำกับที่ออกแล้ว');
      refId = rv.RvId; invId = rv.InvId; cust = rv.CustomerNo; cname = rv.CustomerName; subject = rv.Subject; pct = Number(rv.VatPct); srcNet = Number(rv.Net);
    }
    const self = no ? (await run(db, `SELECT CtId id FROM dbo.Ac_Ct WHERE CtNo=@N`, [['N', sql.NVarChar(16), no]])).recordset[0] : null;
    /* ราคาเดิม = ราคาล่าสุดของบรรทัด (หลังใบลดหนี้ที่ยังไม่ยกเลิกใบก่อน ๆ ของใบแจ้งหนี้เดียวกัน) */
    const src = (await run(db, `SELECT l.Ln, l.Description, l.Unit, l.Qty, l.DiscPct,
        UnitPrice = ISNULL((SELECT TOP 1 x.UnitPrice FROM dbo.Ac_CtLine x JOIN dbo.Ac_Ct c ON c.CtId=x.CtId
                            WHERE x.Ln=l.Ln AND c.Status<>'V' AND (@S IS NULL OR c.CtId<>@S)
                              AND ((c.RefKind='INV' AND c.RefId=l.InvId) OR (c.RefKind='RV' AND c.RefId IN (SELECT RvId FROM dbo.Ac_Rv WHERE InvId=l.InvId)))
                            ORDER BY c.CtId DESC), l.UnitPrice),
        Amount = ISNULL((SELECT TOP 1 x.Amount FROM dbo.Ac_CtLine x JOIN dbo.Ac_Ct c ON c.CtId=x.CtId
                            WHERE x.Ln=l.Ln AND c.Status<>'V' AND (@S IS NULL OR c.CtId<>@S)
                              AND ((c.RefKind='INV' AND c.RefId=l.InvId) OR (c.RefKind='RV' AND c.RefId IN (SELECT RvId FROM dbo.Ac_Rv WHERE InvId=l.InvId)))
                            ORDER BY c.CtId DESC), l.Amount)
      FROM dbo.Ac_InvLine l WHERE l.InvId=@I ORDER BY l.Ln`, [['I', sql.Int, invId], ['S', sql.Int, self ? self.id : null]])).recordset;
    const price = new Map(b.lines.map(l => [Number(l.item), num(l.price, 'ราคาใหม่', 0, 1e12)]));
    if (src.length !== price.size || src.some(l => !price.has(l.Ln) || price.get(l.Ln) == null)) bad('ต้องใส่ราคาใหม่ครบทุกรายการ');
    const ln = src.map(l => {
      const p = price.get(l.Ln);
      if (p > Number(l.UnitPrice)) bad('ราคาใหม่ต้องไม่เกินราคาเดิม');
      const amount = r2(Number(l.Qty) * p * (100 - Number(l.DiscPct)) / 100);
      return { n: l.Ln, desc: l.Description, unit: l.Unit, qty: Number(l.Qty), disc: Number(l.DiscPct), prev: r2(l.UnitPrice), price: p, prevAmt: r2(l.Amount), amount };
    });
    const prev = r2(ln.reduce((a, l) => a + l.prevAmt, 0)), neu = r2(ln.reduce((a, l) => a + l.amount, 0)), diff = r2(prev - neu);
    if (diff <= 0) bad('ใบลดหนี้ต้องทำให้ยอดลดลง');
    const used = Number((await run(db, `SELECT ISNULL(SUM(Diff),0) s FROM dbo.Ac_Ct WHERE Status<>'V' AND (@S IS NULL OR CtId<>@S) AND ((RefKind='INV' AND RefId=@I) OR (RefKind='RV' AND RefId IN (SELECT RvId FROM dbo.Ac_Rv WHERE InvId=@I AND Status<>'V')))`, [['I', sql.Int, invId], ['S', sql.Int, self ? self.id : null]])).recordset[0].s);
    if (r2(used + diff) > r2(srcNet)) bad('ยอดที่ลดเกินยอดคงเหลือของเอกสารที่อ้าง');
    const vat = r2(diff * pct / 100);
    let out = no, id = self && self.id;
    if (!out) out = await nextNo(db, 'CTN', d0);
    else if (!self || (await run(db, `SELECT Status FROM dbo.Ac_Ct WHERE CtId=@I`, [['I', sql.Int, id]])).recordset[0].Status !== 'D') bad('แก้ได้เฉพาะฉบับร่าง');
    const common = [['D', sql.Date, d0], ['K', sql.VarChar(3), refKind], ['R', sql.Int, refId], ['RN', sql.NVarChar(16), refNo], ['C', sql.VarChar(20), cust], ['CN', sql.NVarChar(200), cname], ['S', sql.NVarChar(200), subject], ['P', sql.Decimal(5, 2), pct], ['RT', sql.Decimal(18, 2), prev], ['NT', sql.Decimal(18, 2), neu], ['DF', sql.Decimal(18, 2), diff], ['V', sql.Decimal(18, 2), vat], ['G', sql.Decimal(18, 2), r2(diff + vat)], ['Note', sql.NVarChar(400), str(b.note, 400)], ['U', sql.NVarChar(100), user]];
    if (!no) {
      await run(db, `INSERT dbo.Ac_Ct (CtNo,Status,CtDate,RefKind,RefId,RefNo,CustomerNo,CustomerName,Subject,VatPct,RefTotal,NewTotal,Diff,Vat,Grand,Note,CreatedBy) VALUES (@N,'D',@D,@K,@R,@RN,@C,@CN,@S,@P,@RT,@NT,@DF,@V,@G,@Note,@U)`, [['N', sql.NVarChar(16), out], ...common]);
      id = (await run(db, `SELECT CtId id FROM dbo.Ac_Ct WHERE CtNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0].id;
    } else {
      await run(db, `UPDATE dbo.Ac_Ct SET CtDate=@D,RefKind=@K,RefId=@R,RefNo=@RN,CustomerNo=@C,CustomerName=@CN,Subject=@S,VatPct=@P,RefTotal=@RT,NewTotal=@NT,Diff=@DF,Vat=@V,Grand=@G,Note=@Note,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE CtId=@I`, [['I', sql.Int, id], ...common]);
      await run(db, `DELETE dbo.Ac_CtLine WHERE CtId=@I`, [['I', sql.Int, id]]);
    }
    for (const l of ln) await run(db, `INSERT dbo.Ac_CtLine (CtId,Ln,Description,Unit,Qty,DiscPct,PrevPrice,UnitPrice,PrevAmount,Amount) VALUES (@I,@N,@D,@U,@Q,@C,@PP,@P,@PA,@A)`,
      [['I', sql.Int, id], ['N', sql.Int, l.n], ['D', sql.NVarChar(255), l.desc], ['U', sql.NVarChar(20), l.unit], ['Q', sql.Decimal(18, 2), l.qty], ['C', sql.Decimal(5, 2), l.disc], ['PP', sql.Decimal(18, 2), l.prev], ['P', sql.Decimal(18, 2), l.price], ['PA', sql.Decimal(18, 2), l.prevAmt], ['A', sql.Decimal(18, 2), l.amount]]);
    return out;
  });
}

async function saveAp(b, user) {
  const d0 = date(b.date, 'วันที่'); if (!d0) bad('กรุณาระบุวันที่');
  const supplier = str(b.supplier, 200); if (!supplier) bad('กรุณาระบุผู้ขาย');
  const net = num(b.net, 'ยอดก่อน VAT', 0.01, 1e12); if (net == null) bad('ยอดก่อน VAT ต้องมากกว่า 0');
  const vatPct = num(b.vatPct, 'VAT', 0, 10), whtPct = num(b.whtPct, 'หัก ณ ที่จ่าย', 0, 15);
  if (vatPct == null || whtPct == null) bad('กรุณาระบุ VAT และหัก ณ ที่จ่าย');
  const vat = r2(net * vatPct / 100), wht = r2(net * whtPct / 100), grand = r2(net + vat - wht);
  if (grand < 0) bad('หัก ณ ที่จ่ายมากเกินยอด');
  const code = str(b.expCode, 15), no = needNo(b.no);
  return inTran(async db => {
    await openMonth(db, d0);
    if (code && !(await run(db, `SELECT 1 ok FROM dbo.tblExpData WHERE LTRIM(RTRIM(ExpCode))=@C`, [['C', sql.NVarChar(15), code]])).recordset[0]) bad('ไม่พบรหัสค่าใช้จ่าย');
    let out = no;
    const vals = [['D', sql.Date, d0], ['S', sql.NVarChar(200), supplier], ['SI', sql.NVarChar(30), str(b.supInv, 30)], ['SID', sql.Date, date(b.supDate, 'วันที่ใบกำกับผู้ขาย')], ['PO', sql.NVarChar(40), str(b.po, 40)], ['E', sql.NVarChar(15), code], ['Due', sql.Date, date(b.due, 'ครบกำหนด')], ['Net', sql.Decimal(18, 2), net], ['VP', sql.Decimal(5, 2), vatPct], ['V', sql.Decimal(18, 2), vat], ['WP', sql.Decimal(5, 2), whtPct], ['W', sql.Decimal(18, 2), wht], ['G', sql.Decimal(18, 2), grand], ['Note', sql.NVarChar(400), str(b.note, 400)], ['U', sql.NVarChar(100), user]];
    if (!out) { out = await nextNo(db, 'APN', d0); await run(db, `INSERT dbo.Ac_Ap (ApNo,Status,ApDate,SupplierName,SupInvoiceNo,SupInvoiceDate,PONo,ExpCode,DueDate,Net,VatPct,Vat,WhtPct,Wht,Grand,Note,CreatedBy) VALUES (@N,'D',@D,@S,@SI,@SID,@PO,@E,@Due,@Net,@VP,@V,@WP,@W,@G,@Note,@U)`, [['N', sql.NVarChar(16), out], ...vals]); }
    else {
      if (!(await run(db, `SELECT 1 ok FROM dbo.Ac_Ap WHERE ApNo=@N AND Status='D'`, [['N', sql.NVarChar(16), out]])).recordset[0]) bad('แก้ได้เฉพาะฉบับร่าง');
      await run(db, `UPDATE dbo.Ac_Ap SET ApDate=@D,SupplierName=@S,SupInvoiceNo=@SI,SupInvoiceDate=@SID,PONo=@PO,ExpCode=@E,DueDate=@Due,Net=@Net,VatPct=@VP,Vat=@V,WhtPct=@WP,Wht=@W,Grand=@G,Note=@Note,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE ApNo=@N`, [['N', sql.NVarChar(16), out], ...vals]);
    }
    return out;
  });
}

async function savePm(b, user) {
  const d0 = date(b.date, 'วันที่'); if (!d0) bad('กรุณาระบุวันที่');
  const pay = payOf(b.pay), pick = nos(b.aps), no = needNo(b.no);
  return inTran(async db => {
    await openMonth(db, d0);
    const rows = (await run(db, `SELECT * FROM dbo.Ac_Ap WHERE ApNo IN (SELECT value FROM OPENJSON(@J))`, [['J', sql.NVarChar(sql.MAX), JSON.stringify(pick)]])).recordset;
    if (rows.length !== pick.length || rows.some(x => x.Status !== 'O' || x.Paid) || new Set(rows.map(x => tx(x.SupplierName))).size !== 1) bad('เลือกใบตั้งหนี้ที่ออกแล้ว ยังไม่จ่าย และเป็นผู้ขายเดียวกัน');
    let out = no, id;
    const sup = rows[0].SupplierName, total = r2(rows.reduce((a, x) => a + Number(x.Net), 0)), grand = r2(rows.reduce((a, x) => a + Number(x.Grand), 0));
    if (!out) out = await nextNo(db, 'PMN', d0);
    else {
      const cur = (await run(db, `SELECT PmId, Status FROM dbo.Ac_Pm WITH (UPDLOCK, HOLDLOCK) WHERE PmNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0];
      if (!cur || cur.Status !== 'D') bad('แก้ได้เฉพาะฉบับร่าง');
      id = cur.PmId;
      await run(db, `DELETE dbo.Ac_PmLine WHERE PmId=@I`, [['I', sql.Int, id]]);
    }
    const vals = [['D', sql.Date, d0], ['S', sql.NVarChar(200), sup], ['P', sql.VarChar(10), pay], ['Bank', sql.NVarChar(100), str(b.bank, 100)], ['Br', sql.NVarChar(100), str(b.branch, 100)], ['Ch', sql.NVarChar(40), str(b.chequeNo, 40)], ['Cd', sql.Date, date(b.chequeDate, 'วันที่เช็ค')], ['Note', sql.NVarChar(400), str(b.note, 400)], ['T', sql.Decimal(18, 2), total], ['G', sql.Decimal(18, 2), grand], ['U', sql.NVarChar(100), user]];
    if (!no) {
      await run(db, `INSERT dbo.Ac_Pm (PmNo,Status,PayDate,SupplierName,PayMethod,BankName,BranchName,ChequeNo,ChequeDate,Note,Total,Grand,CreatedBy) VALUES (@N,'D',@D,@S,@P,@Bank,@Br,@Ch,@Cd,@Note,@T,@G,@U)`, [['N', sql.NVarChar(16), out], ...vals]);
      id = (await run(db, `SELECT PmId id FROM dbo.Ac_Pm WHERE PmNo=@N`, [['N', sql.NVarChar(16), out]])).recordset[0].id;
    } else await run(db, `UPDATE dbo.Ac_Pm SET PayDate=@D,SupplierName=@S,PayMethod=@P,BankName=@Bank,BranchName=@Br,ChequeNo=@Ch,ChequeDate=@Cd,Note=@Note,Total=@T,Grand=@G,UpdatedBy=@U,UpdatedAt=SYSDATETIME() WHERE PmId=@I`, [['I', sql.Int, id], ...vals]);
    let n = 1;
    for (const row of rows.sort((a, c) => String(a.ApNo).localeCompare(String(c.ApNo)))) await run(db, `INSERT dbo.Ac_PmLine (PmId,Ln,ApId) VALUES (@P,@N,@A)`, [['P', sql.Int, id], ['N', sql.Int, n++], ['A', sql.Int, row.ApId]]);
    return out;
  });
}

const DOC = { iv: ['Ac_Inv', 'InvNo', 'InvDate'], bl: ['Ac_Bill', 'BillNo', 'DocDate'], rv: ['Ac_Rv', 'RvNo', 'RvDate'], ct: ['Ac_Ct', 'CtNo', 'CtDate'], ap: ['Ac_Ap', 'ApNo', 'ApDate'], pm: ['Ac_Pm', 'PmNo', 'PayDate'] };
const SAVE = { iv: saveInv, bl: saveBill, rv: saveRv, ct: saveCt, ap: saveAp, pm: savePm };

async function act(kind, action, b, user) {
  const no = needNo(b.no);
  if (action === 'save') return SAVE[kind](b, user);
  if (!no) bad('กรุณาระบุเลขที่');
  if (action === 'delete') {
    await inTran(async db => {
      if (kind === 'iv') {
        const id = (await run(db, `SELECT InvId id FROM dbo.Ac_Inv WHERE InvNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
        if (!id) bad('ลบได้เฉพาะฉบับร่าง');
        await run(db, `DELETE dbo.Ac_InvLine WHERE InvId=@I; DELETE dbo.Ac_Inv WHERE InvId=@I`, [['I', sql.Int, id.id]]);
      } else if (kind === 'bl') {
        const id = (await run(db, `SELECT BillId id FROM dbo.Ac_Bill WHERE BillNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
        if (!id) bad('ลบได้เฉพาะฉบับร่าง');
        await run(db, `DELETE dbo.Ac_BillLine WHERE BillId=@I; DELETE dbo.Ac_Bill WHERE BillId=@I`, [['I', sql.Int, id.id]]);
      } else if (kind === 'ct') {
        const id = (await run(db, `SELECT CtId id FROM dbo.Ac_Ct WHERE CtNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
        if (!id) bad('ลบได้เฉพาะฉบับร่าง');
        await run(db, `DELETE dbo.Ac_CtLine WHERE CtId=@I; DELETE dbo.Ac_Ct WHERE CtId=@I`, [['I', sql.Int, id.id]]);
      } else if (kind === 'pm') {
        const id = (await run(db, `SELECT PmId id FROM dbo.Ac_Pm WHERE PmNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
        if (!id) bad('ลบได้เฉพาะฉบับร่าง');
        await run(db, `DELETE dbo.Ac_PmLine WHERE PmId=@I; DELETE dbo.Ac_Pm WHERE PmId=@I`, [['I', sql.Int, id.id]]);
      } else if (kind === 'rv') {
        const n = (await run(db, `DELETE dbo.Ac_Rv WHERE RvNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).rowsAffected[0];
        if (!n) bad('ลบได้เฉพาะฉบับร่าง');
      } else {
        const n = (await run(db, `DELETE dbo.Ac_Ap WHERE ApNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).rowsAffected[0];
        if (!n) bad('ลบได้เฉพาะฉบับร่าง');
      }
    });
    return no;
  }
  const why = action === 'void' ? reason(b.reason) : null;
  await inTran(async db => {
    /* ออกเลข / ยกเลิก ต้องอยู่ในเดือนที่ยังไม่ปิดงวด (ตามวันที่ของเอกสาร) */
    const [tb, col, dc] = DOC[kind];
    const cur0 = (await run(db, `SELECT d = ${dc} FROM dbo.${tb} WHERE ${col}=@N`, [['N', sql.NVarChar(16), no]])).recordset[0];
    if (!cur0) bad('ไม่พบเอกสาร');
    await openMonth(db, cur0.d);
    if (action === 'issue' && kind === 'iv') { const n = (await run(db, `UPDATE dbo.Ac_Inv SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE InvNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no], ['U', sql.NVarChar(100), user]])).rowsAffected[0]; if (!n) bad('ออกเลขได้เฉพาะฉบับร่าง'); }
    else if (action === 'void' && kind === 'iv') {
      if ((await run(db, `SELECT 1 ok FROM dbo.Ac_BillLine l JOIN dbo.Ac_Bill b ON b.BillId=l.BillId JOIN dbo.Ac_Inv i ON i.InvId=l.InvId WHERE i.InvNo=@N AND b.Status<>'V'`, [['N', sql.NVarChar(16), no]])).recordset[0]) bad('ใบนี้อยู่ในใบวางบิล');
      if ((await run(db, `SELECT 1 ok FROM dbo.Ac_Ct c JOIN dbo.Ac_Inv i ON c.RefKind='INV' AND c.RefId=i.InvId WHERE i.InvNo=@N AND c.Status<>'V'`, [['N', sql.NVarChar(16), no]])).recordset[0]) bad('มีใบลดหนี้ของใบนี้');
      const n = (await run(db, `UPDATE dbo.Ac_Inv SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE InvNo=@N AND Status='O' AND Billed=0 AND Paid=0`, [['N', sql.NVarChar(16), no], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]])).rowsAffected[0];
      if (!n) bad('ยกเลิกได้เมื่อออกแล้ว และยังไม่วางบิลหรือรับเงิน');
    } else if (action === 'issue' && kind === 'bl') {
      const cur = (await run(db, `SELECT BillId id FROM dbo.Ac_Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ออกเลขได้เฉพาะฉบับร่าง');
      if ((await run(db, `SELECT 1 ok FROM dbo.Ac_BillLine l JOIN dbo.Ac_Inv i ON i.InvId=l.InvId WHERE l.BillId=@I AND (i.Status<>'O' OR i.Billed=1)`, [['I', sql.Int, cur.id]])).recordset[0]) bad('มีใบแจ้งหนี้ที่วางบิลหรือยกเลิกไปแล้ว');
      await run(db, `UPDATE i SET Billed=1 FROM dbo.Ac_Inv i JOIN dbo.Ac_BillLine l ON l.InvId=i.InvId WHERE l.BillId=@I; UPDATE dbo.Ac_Bill SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE BillId=@I`, [['I', sql.Int, cur.id], ['U', sql.NVarChar(100), user]]);
    } else if (action === 'void' && kind === 'bl') {
      const cur = (await run(db, `SELECT BillId id FROM dbo.Ac_Bill WITH (UPDLOCK, HOLDLOCK) WHERE BillNo=@N AND Status='O'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ยกเลิกได้เฉพาะใบที่ออกแล้ว');
      await run(db, `UPDATE i SET Billed=0 FROM dbo.Ac_Inv i JOIN dbo.Ac_BillLine l ON l.InvId=i.InvId AND l.BillId=@I WHERE NOT EXISTS (SELECT 1 FROM dbo.Ac_BillLine l2 JOIN dbo.Ac_Bill b ON b.BillId=l2.BillId WHERE l2.InvId=i.InvId AND b.Status='O' AND b.BillId<>@I);
        UPDATE dbo.Ac_Bill SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE BillId=@I`, [['I', sql.Int, cur.id], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]]);
    } else if (action === 'issue' && kind === 'rv') {
      const cur = (await run(db, `SELECT InvId id FROM dbo.Ac_Rv WITH (UPDLOCK, HOLDLOCK) WHERE RvNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ออกเลขได้เฉพาะฉบับร่าง');
      const n = (await run(db, `UPDATE dbo.Ac_Inv SET Paid=1 WHERE InvId=@I AND Status='O' AND Paid=0`, [['I', sql.Int, cur.id]])).rowsAffected[0];
      if (!n) bad('ใบแจ้งหนี้ถูกรับเงินหรือยกเลิกไปแล้ว');
      await run(db, `UPDATE dbo.Ac_Rv SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE RvNo=@N`, [['N', sql.NVarChar(16), no], ['U', sql.NVarChar(100), user]]);
    } else if (action === 'void' && kind === 'rv') {
      const cur = (await run(db, `SELECT RvId id, InvId inv FROM dbo.Ac_Rv WITH (UPDLOCK, HOLDLOCK) WHERE RvNo=@N AND Status='O'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ยกเลิกได้เฉพาะใบที่ออกแล้ว');
      if ((await run(db, `SELECT 1 ok FROM dbo.Ac_Ct WHERE RefKind='RV' AND RefId=@I AND Status<>'V'`, [['I', sql.Int, cur.id]])).recordset[0]) bad('มีใบลดหนี้ของใบนี้');
      await run(db, `UPDATE dbo.Ac_Inv SET Paid=0 WHERE InvId=@V AND NOT EXISTS (SELECT 1 FROM dbo.Ac_Rv WHERE InvId=@V AND Status='O' AND RvId<>@I);
        UPDATE dbo.Ac_Rv SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE RvId=@I`, [['V', sql.Int, cur.inv], ['I', sql.Int, cur.id], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]]);
    } else if (action === 'issue' && kind === 'ct') {
      const n = (await run(db, `UPDATE dbo.Ac_Ct SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE CtNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no], ['U', sql.NVarChar(100), user]])).rowsAffected[0];
      if (!n) bad('ออกเลขได้เฉพาะฉบับร่าง');
    } else if (action === 'void' && kind === 'ct') {
      const n = (await run(db, `UPDATE dbo.Ac_Ct SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE CtNo=@N AND Status='O'`, [['N', sql.NVarChar(16), no], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]])).rowsAffected[0];
      if (!n) bad('ยกเลิกได้เฉพาะใบที่ออกแล้ว');
    } else if (action === 'issue' && kind === 'ap') {
      const n = (await run(db, `UPDATE dbo.Ac_Ap SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE ApNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no], ['U', sql.NVarChar(100), user]])).rowsAffected[0];
      if (!n) bad('ออกเลขได้เฉพาะฉบับร่าง');
    } else if (action === 'void' && kind === 'ap') {
      const n = (await run(db, `UPDATE dbo.Ac_Ap SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE ApNo=@N AND Status='O' AND Paid=0`, [['N', sql.NVarChar(16), no], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]])).rowsAffected[0];
      if (!n) bad('ยกเลิกได้เมื่อออกแล้วและยังไม่จ่าย');
    } else if (action === 'issue' && kind === 'pm') {
      const cur = (await run(db, `SELECT PmId id FROM dbo.Ac_Pm WITH (UPDLOCK, HOLDLOCK) WHERE PmNo=@N AND Status='D'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ออกเลขได้เฉพาะฉบับร่าง');
      const n = (await run(db, `SELECT COUNT(*) n FROM dbo.Ac_PmLine WHERE PmId=@I`, [['I', sql.Int, cur.id]])).recordset[0].n;
      const upd = (await run(db, `UPDATE a SET Paid=1, PmId=@I FROM dbo.Ac_Ap a JOIN dbo.Ac_PmLine l ON l.ApId=a.ApId WHERE l.PmId=@I AND a.Status='O' AND a.Paid=0`, [['I', sql.Int, cur.id]])).rowsAffected[0];
      if (upd !== n) bad('มีใบตั้งหนี้ที่จ่ายหรือยกเลิกไปแล้ว');
      await run(db, `UPDATE dbo.Ac_Pm SET Status='O', UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE PmId=@I`, [['I', sql.Int, cur.id], ['U', sql.NVarChar(100), user]]);
    } else if (action === 'void' && kind === 'pm') {
      const cur = (await run(db, `SELECT PmId id FROM dbo.Ac_Pm WITH (UPDLOCK, HOLDLOCK) WHERE PmNo=@N AND Status='O'`, [['N', sql.NVarChar(16), no]])).recordset[0];
      if (!cur) bad('ยกเลิกได้เฉพาะใบที่ออกแล้ว');
      await run(db, `UPDATE dbo.Ac_Ap SET Paid=0, PmId=NULL WHERE PmId=@I; UPDATE dbo.Ac_Pm SET Status='V', VoidReason=@R, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE PmId=@I`, [['I', sql.Int, cur.id], ['R', sql.NVarChar(300), why], ['U', sql.NVarChar(100), user]]);
    } else bad('ไม่รู้จักคำสั่ง');
  });
  return no;
}

router.get('/book/customers', wrap(async (req, res) => {
  const raw = str(req.query.q, 60);
  const q = raw ? '%' + raw.replace(/[[%_]/g, c => '[' + c + ']') + '%' : null;
  const r = await run(null, `SELECT TOP (20) CustomerNo cid, AccountName name FROM dbo.v_Cus_Master WHERE IsActive=1 AND MergedInto IS NULL AND (@Q IS NULL OR CustomerNo LIKE @Q OR AccountName LIKE @Q) ORDER BY AccountName`, [['Q', sql.NVarChar(70), q]]);
  res.json({ ok: true, rows: r.recordset.map(x => ({ cid: tx(x.cid), name: tx(x.name) })) });
}));
router.get('/book/open', wrap(async (req, res) => {
  const kind = str(req.query.kind, 4), cid = str(req.query.cid, 20);
  let rows = [];
  if (kind === 'iv') rows = (await run(null, `SELECT InvNo no, InvDate dt, Subject subject, Grand grand, CustomerNo cid, CustomerName cust FROM dbo.Ac_Inv WHERE Status='O' AND Billed=0 AND Paid=0 AND (@C IS NULL OR CustomerNo=@C) ORDER BY InvNo`, [['C', sql.VarChar(20), cid]])).recordset;
  else if (kind === 'rv') rows = (await run(null, `SELECT r.RvNo no, r.RvDate dt, i.Subject subject, r.Grand grand, i.CustomerName cust FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId=r.InvId WHERE r.Status='O' ORDER BY r.RvNo`, [])).recordset;
  else if (kind === 'ap') rows = (await run(null, `SELECT ApNo no, ApDate dt, SupplierName cust, Grand grand, Note subject FROM dbo.Ac_Ap WHERE Status='O' AND Paid=0 ORDER BY ApNo`, [])).recordset;
  else bad('ไม่รู้จักรายการ');
  res.json({ ok: true, rows: rows.map(x => ({ no: tx(x.no), date: day(x.dt), subject: tx(x.subject), grand: r2(x.grand), cid: tx(x.cid), cust: tx(x.cust) })) });
}));
/* บันทึก / ออกเลข ได้เมื่อผู้จัดการตั้งให้ระบบนี้ออกชนิดนั้น (หน้า ผู้ออกเอกสาร, Ac_DocSeries) และวันที่ไม่ก่อนวันเริ่ม
   ยกเลิก / ลบร่าง ทำได้เสมอ (ต้องยกเลิกให้หมดก่อนย้ายกลับโปรแกรมเดิม) */
async function assertIssuer(kind, d) {
  const r = (await run(null, `SELECT Issuer, OnFrom = CONVERT(CHAR(10), OnFrom, 23) FROM dbo.Ac_DocSeries WHERE Kind=@K`, [['K', sql.VarChar(4), kind.toUpperCase()]])).recordset[0];
  if (!r || r.Issuer !== 'SALES') bad('เอกสารชนิดนี้ยังออกในโปรแกรมเดิม : ผู้จัดการต้องตั้งให้ระบบนี้ออกก่อน (หน้า ผู้ออกเอกสาร)');
  if (d && r.OnFrom && d < r.OnFrom) bad('วันที่เอกสารอยู่ก่อนวันเริ่มออกจากระบบนี้ (' + r.OnFrom + ')');
}
router.post('/book', wrap(async (req, res) => {
  const b = req.body || {}, kind = str(b.kind, 4), action = str(b.action, 10);
  if (!SAVE[kind]) bad('ไม่รู้จักชนิดเอกสาร');
  if (!['save', 'issue', 'void', 'delete'].includes(action)) bad('ไม่รู้จักคำสั่ง');
  if (action === 'save' || action === 'issue') await assertIssuer(kind, action === 'save' ? date(b.date, 'วันที่') : null);
  const no = await act(kind, action, b, userOf(req));
  res.json({ ok: true, no });
}));

/* act / assertIssuer ใช้ซ้ำในรอบจ่ายเจ้าหนี้ (tools.js) : ออก PMN ผ่านกติกาเดียวกับหน้าเอกสาร */
module.exports = { router, list, detail, act, assertIssuer };
