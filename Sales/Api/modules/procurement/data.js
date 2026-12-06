/* จัดซื้อของระบบขาย : ผู้ขาย รายการที่ควรสั่ง ใบสั่งซื้อ (ร่าง → อนุมัติ → ส่ง → รับ) เจ้าหนี้ ผลงานผู้ขาย ความต้องการจากใบเสนอราคา
   ตาราง / view / procedure ดู Database/Procurement_Workflow.sql */
const { sql, pool } = require('../../db');
const { bad, userOf, str, num, date } = require('../../routes/util');
const { has } = require('../../routes/auth');
const { scopeOf, saleKey } = require('../crm/scope');

const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const r2 = v => Math.round(n(v) * 100) / 100;

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

const supplierOf = s => ({
  code: s.SupplierCode, name: s.SupplierName, lead: n(s.LeadDays), taxId: t(s.TaxId), contact: t(s.ContactName),
  tel: t(s.Tel), email: t(s.Email), term: t(s.PaymentTerm), payDays: n(s.PaymentDays), address: t(s.Address), active: !!s.Active,
});

const orderOf = r => ({
  no: r.VendorPONo, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), date: d(r.PODate), eta: d(r.ETA),
  st: t(r.Status), by: t(r.CreatedBy), remark: t(r.Remark), currency: t(r.Currency) || 'THB', fx: n(r.FxEst),
  level: r.ApproveLevel == null ? null : n(r.ApproveLevel), submitAt: r.SubmitAt ? d(r.SubmitAt) : null,
  approved1: t(r.Approved1By), approved1At: d(r.Approved1At), approved2: t(r.Approved2By), approved2At: d(r.Approved2At),
  reject: t(r.RejectNote), sent: d(r.SentDate), sentBy: t(r.SentBy),
  cancel: t(r.CancelReason), cancelBy: t(r.CancelBy), cancelAt: d(r.CancelAt),
  qty: n(r.Qty), received: n(r.Received), open: n(r.OpenQty), amount: r2(r.Amount), amountThb: r2(r.AmountThb),
  receipts: n(r.Receipts), lastReceipt: d(r.LastReceipt), landed: r2(r.Landed),
  late: !!r.IsLate, daysLate: n(r.DaysLate), lines: [],
});

const PO_COLS = `p.VendorPONo, p.SupplierCode, p.SupplierName, p.PODate, p.ETA, p.Status, p.Remark, p.CreatedBy, p.Currency, p.FxEst,
  p.ApproveLevel, p.SubmitAt, p.Approved1By, p.Approved1At, p.Approved2By, p.Approved2At, p.RejectNote, p.SentDate, p.SentBy,
  p.CancelReason, p.CancelBy, p.CancelAt, p.Qty, p.Received, p.OpenQty, p.Amount, p.AmountThb, p.Receipts, p.LastReceipt, p.Landed,
  p.IsLate, p.DaysLate`;

async function snapshot() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT * FROM dbo.Pd_Supplier ORDER BY Active DESC, SupplierName;
    SELECT s.ProductId, s.Sku, s.ProductName, s.SupplierCode, s.SupplierName, s.Available, s.OnOrder, s.ReorderPoint, s.SuggestQty, s.AvgCost,
           c.DutyPct, s.DemandQty, s.DemandQuotes, s.Urgent, s.ShortQty
    FROM dbo.v_Pd_ReorderSuggest s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY s.Urgent DESC, s.SupplierCode, s.Sku;
    SELECT ${PO_COLS} FROM dbo.v_Pd_POStatus p ORDER BY p.VendorPONo DESC;
    SELECT l.VendorPONo, l.[LineNo], l.ProductId, p.Sku, p.ProductName, p.Unit, l.Qty, l.UnitCost, l.OrderCost, l.QtyReceived, c.DutyPct
    FROM dbo.Pd_PurchaseOrderLine l
    JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY l.VendorPONo DESC, l.[LineNo];
    SELECT r.ReceiptId, r.VendorPONo, D = CONVERT(CHAR(10), r.ReceiptDate, 23), r.DocNo, r.FxRate,
           r.Freight, r.Insurance, r.Clearance, r.OtherCost, r.GoodsThb, r.DutyThb, r.LandedThb, h.SupplierCode,
           Due = CONVERT(CHAR(10), r.DueDate, 23), Paid = CONVERT(CHAR(10), r.PaidDate, 23), r.SupInvoiceNo
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    ORDER BY r.ReceiptId DESC;
    SELECT Approve1Amt, Approve2Amt FROM dbo.Pd_PurchaseSetting WHERE Id = 1;
  `);
  const orders = q.recordsets[2].map(orderOf);
  const byNo = new Map(orders.map(o => [o.no, o]));
  for (const r of q.recordsets[3]) {
    const o = byNo.get(r.VendorPONo);
    if (!o) continue;
    o.lines.push({
      line: r.LineNo, id: r.ProductId, sku: r.Sku, name: t(r.ProductName), unit: t(r.Unit), qty: n(r.Qty),
      cost: n(r.UnitCost), orderCost: r.OrderCost == null ? n(r.UnitCost) : n(r.OrderCost), received: n(r.QtyReceived), duty: n(r.DutyPct),
    });
  }
  const all = q.recordsets[0].map(supplierOf);
  const st = q.recordsets[5][0] || {};
  return {
    suppliers: all.filter(s => s.active),
    allSuppliers: all,
    suggest: q.recordsets[1].map(s => ({
      id: s.ProductId, sku: s.Sku, name: s.ProductName, supplier: t(s.SupplierCode), supplierName: t(s.SupplierName),
      available: n(s.Available), onOrder: n(s.OnOrder), rop: n(s.ReorderPoint), suggest: n(s.SuggestQty), cost: n(s.AvgCost),
      duty: n(s.DutyPct), demand: n(s.DemandQty), quotes: n(s.DemandQuotes), urgent: !!s.Urgent, short: n(s.ShortQty),
    })),
    orders,
    receipts: q.recordsets[4].map(r => ({
      id: r.ReceiptId, no: r.VendorPONo, date: t(r.D), doc: t(r.DocNo), supplier: t(r.SupplierCode),
      fx: n(r.FxRate), freight: n(r.Freight), insurance: n(r.Insurance), clearance: n(r.Clearance), other: n(r.OtherCost),
      goods: n(r.GoodsThb), duty: n(r.DutyThb), landed: n(r.LandedThb), due: t(r.Due), paid: t(r.Paid), invoice: t(r.SupInvoiceNo),
    })),
    settings: { approve1: n(st.Approve1Amt || 50000), approve2: n(st.Approve2Amt || 200000) },
  };
}

async function stock() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT p.Sku, p.ProductName, p.Unit, p.OnHand, p.Reserved, p.Available, p.AvgCost, p.SupplierCode
    FROM dbo.Pd_Product p
    WHERE p.Active = 1
    ORDER BY p.Sku;
  `);
  return q.recordset.map(p => ({
    sku: p.Sku, name: p.ProductName, unit: p.Unit, supplier: t(p.SupplierCode),
    onHand: n(p.OnHand), reserved: n(p.Reserved), available: n(p.Available), cost: n(p.AvgCost),
  }));
}

/* ลูกค้าที่รอของ (ส่ง PO แล้ว ยังไม่ออก Invoice) : Sale เห็นชื่อลูกค้าเฉพาะใบของตัวเอง */
async function demand(req) {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT d.QNNo, d.CustomerID, d.CustomerName, d.ControlBy, d.ReferSaleName, d.LineNum, d.Description, d.Model, d.Qty,
           d.PONo, PODate = CONVERT(CHAR(10), d.PODate, 23), d.ProductId, d.Sku, d.ProductName,
           s.Available, s.OnOrder, s.SupplierCode
    FROM dbo.v_Pd_SalesDemand d
    LEFT JOIN dbo.v_Pd_Stock s ON s.ProductId = d.ProductId
    ORDER BY d.PODate, d.QNNo, d.LineNum;
    SELECT Lines = COUNT(*) FROM dbo.Qt_Quotation q JOIN dbo.Qt_QuotationItem i ON i.QNNo = q.QNNo
    WHERE q.QuotationType = 'Product' AND q.QStatus NOT IN ('LOST','CANCELLED','INVOICED','DRAFT')
      AND NULLIF(LTRIM(RTRIM(i.PONo)), N'') IS NOT NULL AND NULLIF(LTRIM(RTRIM(i.InvoiceNo)), N'') IS NULL
      AND ISNULL(i.LineStatus, '') NOT IN ('LOST','INV')
      AND NOT EXISTS (SELECT 1 FROM dbo.Pd_ProductAlias a WHERE a.Description = i.Description AND a.Model = ISNULL(i.Model, N''));
  `);
  const sc = scopeOf(req);
  const rows = q.recordsets[0].map(r => {
    const own = sc.seeAll || saleKey(r.ControlBy) === sc.me || saleKey(r.ReferSaleName) === sc.me;
    return {
      no: own ? r.QNNo : null, cid: own ? t(r.CustomerID) : null, cust: own ? t(r.CustomerName) : 'ลูกค้าของ Sale ท่านอื่น',
      sale: t(r.ControlBy), line: r.LineNum, desc: t(r.Description), model: t(r.Model), qty: n(r.Qty),
      po: own ? t(r.PONo) : null, poDate: t(r.PODate), id: r.ProductId, sku: r.Sku, name: t(r.ProductName),
      available: n(r.Available), onOrder: n(r.OnOrder), supplier: t(r.SupplierCode), mine: own,
    };
  });
  /* รอของได้ครบไหม : ไล่ตามวันที่ลูกค้าส่ง PO ก่อนได้ก่อน */
  const left = new Map();
  for (const r of rows) {
    if (!left.has(r.id)) left.set(r.id, r.available);
    const have = left.get(r.id);
    r.ready = have >= r.qty;
    left.set(r.id, have - r.qty);
  }
  return { rows, unmapped: n((q.recordsets[1][0] || {}).Lines) };
}

async function scores() {
  const q = await (await pool()).request().query('SET NOCOUNT ON; SELECT * FROM dbo.v_Pd_SupplierScore ORDER BY Active DESC, SupplierName;');
  return q.recordset.map(s => ({
    code: s.SupplierCode, name: s.SupplierName, lead: n(s.LeadDays), payDays: n(s.PaymentDays), active: !!s.Active,
    done: n(s.PODone), onTime: n(s.POOnTime), onTimePct: s.OnTimePct == null ? null : n(s.OnTimePct),
    avgLead: s.AvgLead == null ? null : n(s.AvgLead), openPo: n(s.OpenPO), latePo: n(s.LatePO), spend: r2(s.Spend),
    lastPo: d(s.LastPO), priceVar: s.PriceVarPct == null ? null : n(s.PriceVarPct),
    repairSends: n(s.RepairSends), repairBack: n(s.RepairBack), repairDays: s.RepairAvgDays == null ? null : n(s.RepairAvgDays),
    repairOnTimePct: s.RepairOnTimePct == null ? null : n(s.RepairOnTimePct), repairLate: n(s.RepairOpenLate), repairCost: r2(s.RepairCost),
  }));
}

async function payables() {
  const q = await (await pool()).request().query('SET NOCOUNT ON; SELECT * FROM dbo.v_Pd_Payable ORDER BY IsPaid, DueDate, ReceiptId;');
  return q.recordset.map(r => ({
    id: r.ReceiptId, po: r.VendorPONo, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), payDays: n(r.PaymentDays),
    date: d(r.ReceiptDate), doc: t(r.DocNo), invoice: t(r.SupInvoiceNo), amount: r2(r.Amount), importCost: r2(r.ImportCost),
    due: d(r.DueDate), paid: d(r.PaidDate), ref: t(r.PayRef), paidBy: t(r.PaidBy),
    isPaid: !!r.IsPaid, over: !!r.IsOver, daysOver: n(r.DaysOver),
  }));
}

/* ใบสั่งพร้อมผู้ขายสำหรับพิมพ์ */
async function printData(no) {
  const s = await snapshot();
  const o = s.orders.find(x => x.no === no);
  if (!o) return null;
  return { ...o, supplierInfo: s.allSuppliers.find(x => x.code === o.supplier) || null };
}

async function saveSupplier(req) {
  const b = req.body || {};
  const code = str(b.code, 10);
  const name = str(b.name, 200);
  if (!code || !name) bad('ต้องมีรหัสและชื่อผู้ขาย');
  const email = str(b.email, 150);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('อีเมลผู้ขายไม่ถูกต้อง');
  await (await pool()).request()
    .input('SupplierCode', sql.VarChar(10), code)
    .input('SupplierName', sql.NVarChar(200), name)
    .input('LeadDays', sql.SmallInt, num(b.lead, 'ระยะส่ง', 0, 365) || 14)
    .input('TaxId', sql.VarChar(20), str(b.taxId, 20))
    .input('ContactName', sql.NVarChar(100), str(b.contact, 100))
    .input('Tel', sql.VarChar(50), str(b.tel, 50))
    .input('Email', sql.VarChar(150), email)
    .input('PaymentTerm', sql.NVarChar(50), str(b.term, 50))
    .input('PaymentDays', sql.SmallInt, num(b.payDays, 'เครดิต (วัน)', 0, 365))
    .input('Address', sql.NVarChar(400), str(b.address, 400))
    .input('Active', sql.Bit, b.active === false || b.active === 0 || b.active === '0' ? 0 : 1)
    .execute('dbo.sp_Pd_SaveSupplier');
  return code;
}

function lineList(v, withCost) {
  if (!Array.isArray(v)) return null;
  return v.map(l => {
    const o = { id: num(l.id, 'สินค้า', 1), qty: num(l.qty, 'จำนวน', 0) || 0 };
    if (withCost || (l.cost !== '' && l.cost != null)) o.cost = num(l.cost, 'ราคา', 0);
    return o;
  }).filter(l => l.id && l.qty > 0);
}

async function createPo(req) {
  const b = req.body || {};
  const code = str(b.supplier, 10);
  if (!code) bad('ต้องระบุผู้ขาย');
  const lines = lineList(b.lines, false);
  const reqst = (await pool()).request()
    .input('SupplierCode', sql.VarChar(10), code)
    .input('User', sql.NVarChar(50), user50(req))
    .output('VendorPONo', sql.VarChar(20));
  if (lines) reqst.input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines));
  const r = await reqst.execute('dbo.sp_Pd_CreatePOFromSuggest');
  if (!r.output.VendorPONo) bad('ไม่มีรายการที่ควรสั่งของผู้ขายนี้');
  return r.output.VendorPONo;
}

const poNo = b => { const v = str((b || {}).no, 20); if (!v) bad('ต้องระบุเลขใบสั่ง'); return v; };

async function savePo(req) {
  const b = req.body || {};
  const lines = lineList(b.lines, true);
  if (lines && lines.some(l => l.cost == null)) bad('ต้องใส่ราคาทุกรายการ');
  const cur = (str(b.currency, 3) || 'THB').toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) bad('สกุลเงินต้องเป็นรหัส 3 ตัว เช่น THB USD');
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('ETA', sql.Date, date(b.eta, 'วันนัดส่ง'))
    .input('Remark', sql.NVarChar(300), str(b.remark, 300))
    .input('Currency', sql.Char(3), cur)
    .input('FxEst', sql.Decimal(12, 6), cur === 'THB' ? 1 : (num(b.fx, 'อัตราแลกเปลี่ยน', 0.000001, 100000) || bad('สกุลต่างประเทศต้องใส่อัตราแลกเปลี่ยนโดยประมาณ')))
    .input('Lines', sql.NVarChar(sql.MAX), lines ? JSON.stringify(lines) : null)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SavePO');
}

async function submitPo(req) {
  const r = await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(req.body))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SubmitPO');
  const x = r.recordset[0] || {};
  return { st: t(x.Status), level: n(x.ApproveLevel), amount: r2(x.Amount) };
}

async function approvePo(req) {
  const b = req.body || {};
  const approve = !(b.approve === false || b.decision === 'R');
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Top', sql.Bit, has(req.user, 'GM', 'MD') ? 1 : 0)
    .input('Approve', sql.Bit, approve ? 1 : 0)
    .input('Note', sql.NVarChar(300), str(b.note, 300))
    .execute('dbo.sp_Pd_ApprovePO');
}

async function sendPo(req) {
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(req.body))
    .input('User', sql.NVarChar(50), user50(req))
    .input('SentDate', sql.Date, date((req.body || {}).date, 'วันส่ง'))
    .execute('dbo.sp_Pd_SendPO');
}

async function cancelPo(req) {
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(req.body))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), str((req.body || {}).reason, 300))
    .execute('dbo.sp_Pd_CancelPO');
}

async function receivePo(req) {
  const b = req.body || {};
  const no = str(b.no, 20);
  const lines = Array.isArray(b.lines) ? b.lines.map(l => ({
    line: num(l.line, 'บรรทัด', 1), qty: num(l.qty, 'จำนวน', 0), cost: num(l.cost, 'ต้นทุน', 0),
    duty: num(l.duty, 'ภาษีนำเข้า', 0, 100) || 0,
  })).filter(l => l.line && l.qty) : [];
  if (!no || !lines.length) bad('ต้องมีเลขใบสั่งและจำนวนที่รับ');
  const r = await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), no)
    .input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines))
    .input('DocNo', sql.VarChar(30), str(b.doc, 30))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Fx', sql.Decimal(12, 6), num(b.fx, 'อัตราแลกเปลี่ยน', 0))
    .input('Freight', sql.Decimal(14, 2), num(b.freight, 'ค่าขนส่ง', 0) || 0)
    .input('Insurance', sql.Decimal(14, 2), num(b.insurance, 'ค่าประกัน', 0) || 0)
    .input('Clearance', sql.Decimal(14, 2), num(b.clearance, 'ค่าพิธีการ', 0) || 0)
    .input('Other', sql.Decimal(14, 2), num(b.other, 'ค่าใช้จ่ายอื่น', 0) || 0)
    .input('ReceiptDate', sql.Date, date(b.date, 'วันที่รับ'))
    .input('SupInvoiceNo', sql.VarChar(30), str(b.invoice, 30))
    .output('ReceiptId', sql.Int)
    .execute('dbo.sp_Pd_ReceivePO');
  return r.output.ReceiptId;
}

async function payReceipt(req) {
  const b = req.body || {};
  const id = num(b.id, 'ใบรับของ', 1);
  if (!id) bad('ต้องระบุใบรับของ');
  await (await pool()).request()
    .input('ReceiptId', sql.Int, id)
    .input('SupInvoiceNo', sql.VarChar(30), str(b.invoice, 30))
    .input('DueDate', sql.Date, date(b.due, 'วันครบกำหนด'))
    .input('PaidDate', sql.Date, date(b.paid, 'วันจ่าย'))
    .input('PayRef', sql.NVarChar(60), str(b.ref, 60))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_PayReceipt');
}

async function saveSetting(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('Approve1Amt', sql.Decimal(14, 2), num(b.approve1, 'วงเงินขั้น 1', 0))
    .input('Approve2Amt', sql.Decimal(14, 2), num(b.approve2, 'วงเงินขั้น 2', 0))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SavePurchaseSetting');
}

module.exports = {
  snapshot, stock, demand, scores, payables, printData,
  saveSupplier, createPo, savePo, submitPo, approvePo, sendPo, cancelPo, receivePo, payReceipt, saveSetting,
};
