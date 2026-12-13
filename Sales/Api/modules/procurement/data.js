/* จัดซื้อของระบบขาย : ผู้ขาย รายการที่ควรสั่ง ใบสั่งซื้อ (ร่าง → อนุมัติ → ส่ง → รับ) เจ้าหนี้ ผลงานผู้ขาย ความต้องการจากใบเสนอราคา
   ตาราง / view / procedure ดู Database/Procurement_Workflow.sql */
const { sql, pool } = require('../../db');
const { bad, userOf, str, num, date, inTran } = require('../../routes/util');
const { has, MANAGERS } = require('../../routes/auth');
const { scopeOf, saleKey } = require('../../routes/scope');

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
  cancel: t(r.CancelReason), cancelBy: t(r.CancelBy), cancelAt: d(r.CancelAt), qn: t(r.QNNo),
  qty: n(r.Qty), received: n(r.Received), open: n(r.OpenQty), amount: r2(r.Amount), amountThb: r2(r.AmountThb),
  receipts: n(r.Receipts), lastReceipt: d(r.LastReceipt), landed: r2(r.Landed),
  late: !!r.IsLate, daysLate: n(r.DaysLate), lines: [],
});

const PO_COLS = `p.VendorPONo, p.SupplierCode, p.SupplierName, p.PODate, p.ETA, p.Status, p.Remark, p.CreatedBy, p.Currency, p.FxEst,
  p.ApproveLevel, p.SubmitAt, p.Approved1By, p.Approved1At, p.Approved2By, p.Approved2At, p.RejectNote, p.SentDate, p.SentBy,
  p.CancelReason, p.CancelBy, p.CancelAt, p.QNNo, p.Qty, p.Received, p.OpenQty, p.Amount, p.AmountThb, p.Receipts, p.LastReceipt, p.Landed,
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
    SELECT l.VendorPONo, l.[LineNo], l.ProductId, p.Sku, p.ProductName, p.Unit, l.Qty, l.UnitCost, l.OrderCost, l.QtyReceived, c.DutyPct,
           l.LineKind, l.Description
    FROM dbo.Pd_PurchaseOrderLine l
    JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY l.VendorPONo DESC, l.[LineNo];
    SELECT r.ReceiptId, r.VendorPONo, D = CONVERT(CHAR(10), r.ReceiptDate, 23), r.DocNo, r.FxRate,
           r.Freight, r.Insurance, r.Clearance, r.OtherCost, r.GoodsThb, r.DutyThb, r.LandedThb, h.SupplierCode,
           Due = CONVERT(CHAR(10), r.DueDate, 23), Paid = CONVERT(CHAR(10), r.PaidDate, 23), r.SupInvoiceNo
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    WHERE r.Status = 'OK'
    ORDER BY r.ReceiptId DESC;
    SELECT Approve1Amt, Approve2Amt, CostVarPct, RfqMinAmt FROM dbo.Pd_PurchaseSetting WHERE Id = 1;
  `);
  const orders = q.recordsets[2].map(orderOf);
  const byNo = new Map(orders.map(o => [o.no, o]));
  for (const r of q.recordsets[3]) {
    const o = byNo.get(r.VendorPONo);
    if (!o) continue;
    o.lines.push({
      line: r.LineNo, id: r.ProductId, sku: r.Sku, name: t(r.ProductName), unit: t(r.Unit), qty: n(r.Qty),
      cost: n(r.UnitCost), orderCost: r.OrderCost == null ? n(r.UnitCost) : n(r.OrderCost), received: n(r.QtyReceived), duty: n(r.DutyPct),
      kind: t(r.LineKind) || 'S', desc: t(r.Description),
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
    settings: { approve1: n(st.Approve1Amt || 50000), approve2: n(st.Approve2Amt || 200000), costVar: n(st.CostVarPct || 5), rfqMin: n(st.RfqMinAmt || 200000) },
  };
}

async function stock() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT p.ProductId, p.Sku, p.ProductName, p.Unit, p.OnHand, p.Reserved, p.Available, p.AvgCost, p.SupplierCode
    FROM dbo.Pd_Product p
    WHERE p.Active = 1
    ORDER BY p.Sku;
  `);
  return q.recordset.map(p => ({
    id: p.ProductId, sku: p.Sku, name: p.ProductName, unit: p.Unit, supplier: t(p.SupplierCode),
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
  if (saleOnly(req)) for (const r of rows) r.supplier = null;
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
    kind: t(r.Kind) || 'GOODS',
    date: d(r.ReceiptDate), doc: t(r.DocNo), invoice: t(r.SupInvoiceNo), amount: r2(r.Amount), importCost: r2(r.ImportCost),
    due: d(r.DueDate), paid: d(r.PaidDate), ref: t(r.PayRef), paidBy: t(r.PaidBy),
    isPaid: !!r.IsPaid, over: !!r.IsOver, daysOver: n(r.DaysOver), paidAmt: r2(r.PaidAmt),
  }));
}

/* ใบสั่งใบเดียวสำหรับพิมพ์ ไม่ดึงใบสั่งทั้งระบบ */
async function printData(no) {
  const rows = await loadOrders('WHERE p.VendorPONo = @No', rq => rq.input('No', sql.VarChar(20), no));
  const o = rows[0];
  if (!o) return null;
  const s = await (await pool()).request().input('Code', sql.VarChar(10), o.supplier)
    .query('SET NOCOUNT ON; SELECT * FROM dbo.Pd_Supplier WHERE SupplierCode = @Code');
  return { ...o, supplierInfo: s.recordset[0] ? supplierOf(s.recordset[0]) : null };
}

const HIDE = ['cost', 'orderCost', 'amount', 'amountThb', 'landed', 'freight', 'insurance', 'clearance', 'other', 'goods', 'duty', 'spend', 'priceVar', 'repairCost', 'taxId'];
function saleOnly(req) {
  return has(req && req.user, 'SALE') && !has(req.user, 'STAFF', 'ACCOUNT', 'ADMIN', 'SALES_MGR', 'GM', 'MD', 'TECH');
}
function present(req, data) {
  if (!saleOnly(req) || data == null) return data;
  if (Array.isArray(data)) return data.map(x => present(req, x));
  if (typeof data !== 'object') return data;
  const x = { ...data };
  for (const k of HIDE) if (k in x) x[k] = null;
  if ('taxId' in x || 'priceVar' in x || 'spend' in x) if ('name' in x) x.name = null;
  if ('supplierName' in x) x.supplierName = null;
  for (const k of ['lines', 'rows', 'orders', 'receipts', 'suppliers', 'allSuppliers', 'suggest', 'recent', 'supplierInfo', 'wait', 'lateRows', 'demand', 'due', 'holds', 'prices']) {
    if (x[k]) x[k] = present(req, x[k]);
  }
  return x;
}

async function loadOrders(whereSql, bind) {
  const rq = (await pool()).request();
  if (bind) bind(rq);
  const q = await rq.query(`
    SET NOCOUNT ON;
    SELECT ${PO_COLS} FROM dbo.v_Pd_POStatus p ${whereSql || ''} ORDER BY p.VendorPONo DESC;
    SELECT l.VendorPONo, l.[LineNo], l.ProductId, p.Sku, p.ProductName, p.Unit, l.Qty, l.UnitCost, l.OrderCost, l.QtyReceived, c.DutyPct,
           l.LineKind, l.Description
    FROM dbo.Pd_PurchaseOrderLine l
    JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    WHERE l.VendorPONo IN (SELECT p.VendorPONo FROM dbo.v_Pd_POStatus p ${whereSql || ''})
    ORDER BY l.VendorPONo DESC, l.[LineNo];
  `);
  const orders = q.recordsets[0].map(orderOf);
  const byNo = new Map(orders.map(o => [o.no, o]));
  for (const r of q.recordsets[1]) {
    const o = byNo.get(r.VendorPONo);
    if (!o) continue;
    o.lines.push({
      line: r.LineNo, id: r.ProductId, sku: r.Sku, name: t(r.ProductName), unit: t(r.Unit), qty: n(r.Qty),
      cost: n(r.UnitCost), orderCost: r.OrderCost == null ? n(r.UnitCost) : n(r.OrderCost), received: n(r.QtyReceived), duty: n(r.DutyPct),
      kind: t(r.LineKind) || 'S', desc: t(r.Description),
    });
  }
  return orders;
}

async function loadReceipts() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT r.ReceiptId, r.VendorPONo, D = CONVERT(CHAR(10), r.ReceiptDate, 23), r.DocNo, r.FxRate,
           r.Freight, r.Insurance, r.Clearance, r.OtherCost, r.GoodsThb, r.DutyThb, r.LandedThb, h.SupplierCode,
           Due = CONVERT(CHAR(10), r.DueDate, 23), Paid = CONVERT(CHAR(10), r.PaidDate, 23), r.SupInvoiceNo, r.Status
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    WHERE r.Status = 'OK'
    ORDER BY r.ReceiptId DESC;
  `);
  return q.recordset.map(r => ({
    id: r.ReceiptId, no: r.VendorPONo, date: t(r.D), doc: t(r.DocNo), supplier: t(r.SupplierCode),
    fx: n(r.FxRate), freight: n(r.Freight), insurance: n(r.Insurance), clearance: n(r.Clearance), other: n(r.OtherCost),
    goods: n(r.GoodsThb), duty: n(r.DutyThb), landed: n(r.LandedThb), due: t(r.Due), paid: t(r.Paid), invoice: t(r.SupInvoiceNo),
    status: t(r.Status),
  }));
}

async function settingRow() {
  const q = await (await pool()).request().query(`SET NOCOUNT ON; SELECT Approve1Amt, Approve2Amt, CostVarPct, RfqMinAmt FROM dbo.Pd_PurchaseSetting WHERE Id = 1`);
  const st = q.recordset[0] || {};
  return { approve1: n(st.Approve1Amt || 50000), approve2: n(st.Approve2Amt || 200000), costVar: n(st.CostVarPct || 5), rfqMin: n(st.RfqMinAmt || 200000) };
}

async function counts() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT
      suppliers = (SELECT COUNT(*) FROM dbo.Pd_Supplier WHERE Active = 1),
      suggest = (SELECT COUNT(*) FROM dbo.v_Pd_ReorderSuggest),
      urgent = (SELECT COUNT(*) FROM dbo.v_Pd_ReorderSuggest WHERE Urgent = 1),
      orders = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder),
      [open] = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE Status NOT IN ('RECEIVED','CANCEL','CLOSED')),
      receipts = (SELECT COUNT(*) FROM dbo.Pd_PoReceipt WHERE Status = 'OK'),
      landed = (SELECT ISNULL(SUM(LandedThb), 0) FROM dbo.Pd_PoReceipt WHERE Status = 'OK'),
      waitApprove = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE Status = 'WAITAPP'),
      late = (SELECT COUNT(*) FROM dbo.v_Pd_POStatus WHERE IsLate = 1);
  `);
  const r = q.recordset[0] || {};
  return {
    suppliers: n(r.suppliers), suggest: n(r.suggest), urgent: n(r.urgent), orders: n(r.orders), open: n(r.open),
    receipts: n(r.receipts), landed: r2(r.landed), waitApprove: n(r.waitApprove), late: n(r.late),
    settings: await settingRow(),
  };
}

async function suggestRows() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT s.ProductId, s.Sku, s.ProductName, s.SupplierCode, s.SupplierName, s.Available, s.OnOrder, s.ReorderPoint, s.SuggestQty, s.AvgCost,
           c.DutyPct, s.DemandQty, s.DemandQuotes, s.Urgent, s.ShortQty
    FROM dbo.v_Pd_ReorderSuggest s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY s.Urgent DESC, s.SupplierCode, s.Sku;
  `);
  return q.recordset.map(s => ({
    id: s.ProductId, sku: s.Sku, name: s.ProductName, supplier: t(s.SupplierCode), supplierName: t(s.SupplierName),
    available: n(s.Available), onOrder: n(s.OnOrder), rop: n(s.ReorderPoint), suggest: n(s.SuggestQty), cost: n(s.AvgCost),
    duty: n(s.DutyPct), demand: n(s.DemandQty), quotes: n(s.DemandQuotes), urgent: !!s.Urgent, short: n(s.ShortQty),
  }));
}

async function suppliers() {
  const q = await (await pool()).request().query('SET NOCOUNT ON; SELECT * FROM dbo.Pd_Supplier ORDER BY Active DESC, SupplierName');
  return q.recordset.map(supplierOf);
}

async function quotes() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT p.ProductId, p.Sku, p.ProductName, sp.SupplierCode, s.SupplierName, sp.Price, sp.Note,
           Preferred = CASE WHEN p.SupplierCode = sp.SupplierCode THEN 1 ELSE 0 END
    FROM dbo.Pd_SupplierPrice sp
    JOIN dbo.Pd_Product p ON p.ProductId = sp.ProductId
    JOIN dbo.Pd_Supplier s ON s.SupplierCode = sp.SupplierCode
    ORDER BY p.Sku, sp.Price;
  `);
  return q.recordset.map(r => ({
    id: r.ProductId, sku: r.Sku, name: t(r.ProductName), supplier: t(r.SupplierCode), supplierName: t(r.SupplierName),
    price: n(r.Price), note: t(r.Note), preferred: !!r.Preferred,
  }));
}

async function today(req) {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT p.VendorPONo, p.SupplierCode, p.SupplierName, p.AmountThb, D = CONVERT(CHAR(10), p.PODate, 23)
    FROM dbo.v_Pd_POStatus p WHERE p.Status = 'WAITAPP' ORDER BY p.PODate;
    SELECT p.VendorPONo, p.SupplierCode, p.SupplierName, E = CONVERT(CHAR(10), p.ETA, 23), p.DaysLate
    FROM dbo.v_Pd_POStatus p WHERE p.IsLate = 1 ORDER BY p.DaysLate DESC;
    SELECT TOP 50 d.QNNo, d.Sku, d.ProductName, d.Qty, d.CustomerName, d.ControlBy, d.ReferSaleName, s.SupplierCode, d.ProductId
    FROM dbo.v_Pd_SalesDemand d
    LEFT JOIN dbo.v_Pd_Stock s ON s.ProductId = d.ProductId
    WHERE ISNULL(s.OnOrder, 0) = 0
    ORDER BY d.PODate;
    SELECT TOP 50 ReceiptId, VendorPONo, SupplierCode, SupplierName, Amount, Due = CONVERT(CHAR(10), DueDate, 23), DaysOver, Kind
    FROM dbo.v_Pd_Payable
    WHERE IsPaid = 0 AND DueDate <= DATEADD(DAY, 7, @today)
    ORDER BY DueDate;
    SELECT r.ReceiptId, r.VendorPONo, r.DocNo, h.SupplierCode
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    WHERE r.Status = 'HOLD'
    ORDER BY r.ReceiptId DESC;
    SELECT PrId, Description, Qty, QNNo, Need = CONVERT(CHAR(10), NeedBy, 23), RequestedBy, ProductId
    FROM dbo.Pd_PurchaseRequest WHERE Status = 'OPEN' ORDER BY PrId DESC;
  `);
  const sc = scopeOf(req);
  return {
    wait: q.recordsets[0].map(r => ({ no: r.VendorPONo, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), amount: r2(r.AmountThb), date: t(r.D) })),
    lateRows: q.recordsets[1].map(r => ({ no: r.VendorPONo, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), eta: t(r.E), daysLate: n(r.DaysLate) })),
    demand: q.recordsets[2].map(r => {
      const own = sc.seeAll || saleKey(r.ControlBy) === sc.me || saleKey(r.ReferSaleName) === sc.me;
      return {
        no: own ? r.QNNo : null, sku: r.Sku, name: t(r.ProductName), qty: n(r.Qty),
        cust: own ? t(r.CustomerName) : 'ลูกค้าของ Sale ท่านอื่น', supplier: saleOnly(req) ? null : t(r.SupplierCode),
        id: r.ProductId,
      };
    }),
    due: q.recordsets[3].map(r => ({ id: r.ReceiptId, no: r.VendorPONo, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), amount: r2(r.Amount), due: t(r.Due), daysOver: n(r.DaysOver), kind: t(r.Kind) })),
    holds: q.recordsets[4].map(r => ({ id: r.ReceiptId, no: r.VendorPONo, doc: t(r.DocNo), supplier: t(r.SupplierCode) })),
    requests: q.recordsets[5].map(r => ({ id: r.PrId, desc: t(r.Description), qty: n(r.Qty), qn: t(r.QNNo), need: t(r.Need), by: t(r.RequestedBy), product: r.ProductId,
      canEdit: prAll(req) || t(r.RequestedBy) === user50(req) })),
  };
}

/* mode : new = สร้าง (รหัสซ้ำไม่ทับ)  edit = แก้ของเดิม  auto = เส้นทางเดิม /api/product/supplier (มีอยู่แล้ว = แก้)
   ปิดใช้งานผู้ขายที่มีใบสั่งค้างต้องส่ง force */
async function saveSupplier(req, mode) {
  const b = req.body || {};
  const code = str(b.code, 10);
  const name = str(b.name, 200);
  if (!code || !name) bad('ต้องมีรหัสและชื่อผู้ขาย');
  const email = str(b.email, 150);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('อีเมลผู้ขายไม่ถูกต้อง');
  let isNew = mode === 'new' ? 1 : 0;
  if (mode === 'auto') {
    const x = await (await pool()).request().input('C', sql.VarChar(10), code).query('SET NOCOUNT ON; SELECT 1 AS X FROM dbo.Pd_Supplier WHERE SupplierCode = @C');
    isNew = x.recordset.length ? 0 : 1;
  }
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
    .input('IsNew', sql.Bit, isNew)
    .input('Force', sql.Bit, b.force ? 1 : 0)
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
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

/* พารามิเตอร์ของ sp_Pd_ReceivePO จาก body (ใช้ทั้งรับของและแก้ใบรับ) */
function receiveRequest(rq, req, b, no) {
  const lines = Array.isArray(b.lines) ? b.lines.map(l => ({
    line: num(l.line, 'บรรทัด', 1), qty: num(l.qty, 'จำนวน', 0), cost: num(l.cost, 'ต้นทุน', 0),
    duty: num(l.duty, 'ภาษีนำเข้า', 0, 100) || 0,
  })).filter(l => l.line && l.qty) : [];
  if (!no || !lines.length) bad('ต้องมีเลขใบสั่งและจำนวนที่รับ');
  const accept = b.acceptVar && has(req.user, 'SALES_MGR', 'GM', 'MD') ? 1 : 0;
  return rq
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
    .input('AcceptVar', sql.Bit, accept)
    .input('VatAmt', sql.Decimal(14, 2), num(b.vat, 'ภาษีมูลค่าเพิ่ม', 0) || 0)
    .input('WhtAmt', sql.Decimal(14, 2), num(b.wht, 'หัก ณ ที่จ่าย', 0) || 0)
    .input('FreightPayee', sql.NVarChar(200), str(b.freightPayee, 200))
    .input('DutyPayee', sql.NVarChar(200), str(b.dutyPayee, 200))
    .input('ClearPayee', sql.NVarChar(200), str(b.clearPayee, 200))
    .output('ReceiptId', sql.Int);
}

async function receivePo(req) {
  const b = req.body || {};
  const r = await receiveRequest((await pool()).request(), req, b, str(b.no, 20)).execute('dbo.sp_Pd_ReceivePO');
  const row = (r.recordset && r.recordset[0]) || {};
  return { id: r.output.ReceiptId || row.ReceiptId, hold: !!row.Hold };
}

/* แก้วันที่ อัตราแลกเปลี่ยน จำนวน หรือราคาของใบรับ = ยกเลิกใบเดิมแล้วรับใหม่ในธุรกรรมเดียว (พลาดขั้นไหน ใบเดิมยังอยู่)
   body { id, reason, ...เหมือนรับของ (lines doc date fx freight ...) } · กติกาเดียวกับยกเลิก + รับ (จ่ายแล้ว / เดือนปิด ทำไม่ได้)
   ใบใหม่เก็บเลขใบเดิมใน Pd_EditHist (Action REDO) */
async function redoReceipt(req) {
  const b = req.body || {};
  const id = num(b.id, 'ใบรับของ', 1);
  if (!id) bad('ต้องระบุใบรับของ');
  const why = str(b.reason, 300) || bad('แก้ใบรับต้องใส่เหตุผล');
  let out;
  await inTran(async tx => {
    const old = (await new sql.Request(tx).input('Id', sql.Int, id)
      .query('SELECT VendorPONo, Status FROM dbo.Pd_PoReceipt WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptId = @Id')).recordset[0];
    if (!old) bad('ไม่พบใบรับของ');
    await new sql.Request(tx).input('ReceiptId', sql.Int, id).input('User', sql.NVarChar(50), user50(req))
      .input('Reason', sql.NVarChar(300), 'แก้ใบรับ : ' + why).execute('dbo.sp_Pd_VoidReceipt');
    const r = await receiveRequest(new sql.Request(tx), req, b, String(old.VendorPONo).trim()).execute('dbo.sp_Pd_ReceivePO');
    const row = (r.recordset && r.recordset[0]) || {};
    out = { id: r.output.ReceiptId || row.ReceiptId, hold: !!row.Hold, from: id };
    await new sql.Request(tx).input('Row', sql.NVarChar(30), String(out.id)).input('Old', sql.NVarChar(sql.MAX), JSON.stringify({ from: id }))
      .input('Why', sql.NVarChar(300), why).input('By', sql.NVarChar(100), user50(req))
      .query(`INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy) VALUES ('RECEIPT', @Row, 'REDO', @Old, @Why, @By)`);
  });
  return out;
}

async function payReceipt(req) {
  const b = req.body || {};
  /* id ติดลบ = ค่าขนส่ง / อากร / พิธีการ (ChargeId ใน v_Pd_Payable) */
  const idOf = x => { const v = num(x, 'ใบรับของ'); if (v != null && (!Number.isInteger(v) || v === 0)) bad('ใบรับของ ไม่ถูกต้อง'); return v; };
  const ids = Array.isArray(b.ids) && b.ids.length ? b.ids.map(idOf).filter(x => x) : [idOf(b.id)];
  if (!ids.length || ids[0] == null) bad('ต้องระบุใบรับของ');
  const batch = ids.length > 1 ? require('crypto').randomUUID() : null;
  const isVoid = b.void === true || b.void === 1 || b.void === '1';
  if (isVoid && !str(b.reason, 300)) bad('ยกเลิกการจ่ายต้องใส่เหตุผล');
  await inTran(async tx => { for (const id of ids) {
    await new sql.Request(tx)
      .input('ReceiptId', sql.Int, id)
      .input('SupInvoiceNo', sql.VarChar(30), str(b.invoice, 30))
      .input('DueDate', sql.Date, date(b.due, 'วันครบกำหนด'))
      .input('PaidDate', sql.Date, date(b.paid, 'วันจ่าย'))
      .input('PayRef', sql.NVarChar(60), str(b.ref, 60))
      .input('User', sql.NVarChar(50), user50(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .input('InvoiceAmt', sql.Decimal(14, 2), num(b.amount, 'ยอดตามใบแจ้งหนี้', 0))
      .input('PayAmt', sql.Decimal(14, 2), num(b.pay, 'ยอดที่จ่าย', 0))
      .input('PayBatch', sql.VarChar(40), batch)
      .input('Void', sql.Bit, isVoid ? 1 : 0)
      .execute('dbo.sp_Pd_PayReceipt');
  } });
}

async function postHold(req) {
  const id = num((req.body || {}).id, 'ใบรับของ', 1);
  if (!id) bad('ต้องระบุใบรับของ');
  await (await pool()).request()
    .input('ReceiptId', sql.Int, id)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_PostHold');
}

async function voidReceipt(req) {
  const b = req.body || {};
  const id = num(b.id, 'ใบรับของ', 1);
  if (!id) bad('ต้องระบุใบรับของ');
  await (await pool()).request()
    .input('ReceiptId', sql.Int, id)
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .execute('dbo.sp_Pd_VoidReceipt');
}

async function returnVendor(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('ReceiptId', sql.Int, num(b.id, 'ใบรับของ', 1))
    .input('LineNo', sql.SmallInt, num(b.line, 'บรรทัด', 1) || 1)
    .input('Qty', sql.Decimal(12, 2), num(b.qty, 'จำนวน', 0))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .execute('dbo.sp_Pd_ReturnVendor');
}

async function addExpense(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('Description', sql.NVarChar(200), str(b.desc, 200))
    .input('Qty', sql.Decimal(12, 2), num(b.qty, 'จำนวน', 0))
    .input('Cost', sql.Decimal(14, 4), num(b.cost, 'ราคา', 0))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_AddExpenseLine');
}

async function savePrice(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('ProductId', sql.Int, num(b.id, 'สินค้า', 1))
    .input('SupplierCode', sql.VarChar(10), str(b.supplier, 10))
    .input('Price', sql.Decimal(14, 4), num(b.price, 'ราคา', 0))
    .input('Note', sql.NVarChar(200), str(b.note, 200))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SaveSupplierPrice');
}

/* ใบขอซื้อ : เจ้าหน้าที่จัดซื้อและผู้จัดการแก้ / ยกเลิกได้ทุกใบ ผู้ขอคนอื่นได้เฉพาะใบของตัวเอง (ตรวจใน proc) */
const prAll = req => has(req.user, 'ADMIN', 'STAFF', ...MANAGERS);

async function savePr(req) {
  const b = req.body || {};
  const id = num(b.prId, 'ใบขอซื้อ', 1);
  const r = await (await pool()).request()
    .input('Description', sql.NVarChar(200), str(b.desc, 200))
    .input('Qty', sql.Decimal(12, 2), num(b.qty, 'จำนวน', 0))
    .input('ProductId', sql.Int, num(b.id, 'สินค้า', 1))
    .input('NeedBy', sql.Date, date(b.need, 'วันที่ต้องการ'))
    .input('QNNo', sql.NVarChar(30), str(b.qn, 30))
    .input('User', sql.NVarChar(50), user50(req))
    .input('CanAll', sql.Bit, prAll(req) ? 1 : 0)
    .output('PrId', sql.Int, id)
    .execute('dbo.sp_Pd_SavePR');
  return r.output.PrId;
}

async function cancelPr(req) {
  const b = req.body || {};
  const id = num(b.id, 'ใบขอซื้อ', 1);
  if (!id) bad('ต้องระบุใบขอซื้อ');
  await (await pool()).request()
    .input('PrId', sql.Int, id)
    .input('Reason', sql.NVarChar(200), str(b.reason, 200))
    .input('User', sql.NVarChar(50), user50(req))
    .input('CanAll', sql.Bit, prAll(req) ? 1 : 0)
    .execute('dbo.sp_Pd_CancelPR');
  return id;
}

async function takePr(req) {
  const r = await (await pool()).request()
    .input('PrId', sql.Int, num((req.body || {}).id, 'ใบขอซื้อ', 1))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_TakePR');
  return (r.recordset[0] || {}).VendorPONo || null;
}

/* เปิดใบสั่งจากลูกค้าที่รอของ : สร้างใบและผูกเลขใบเสนอราคาในธุรกรรมเดียว */
async function orderDemand(req) {
  const b = req.body || {};
  const code = str(b.supplier, 10);
  if (!code) bad('ต้องระบุผู้ขาย');
  const lines = lineList([{ id: b.id, qty: b.qty, cost: b.cost }], false);
  if (!lines.length) bad('ต้องระบุสินค้าและจำนวน');
  const qn = str(b.qn, 30);
  return inTran(async tx => {
    const r = await new sql.Request(tx)
      .input('SupplierCode', sql.VarChar(10), code)
      .input('User', sql.NVarChar(50), user50(req))
      .input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines))
      .output('VendorPONo', sql.VarChar(20))
      .execute('dbo.sp_Pd_CreatePOFromSuggest');
    const no = r.output.VendorPONo;
    if (!no) bad('สินค้านี้ไม่ได้ผูกกับผู้ขายรายนี้');
    if (qn) {
      await new sql.Request(tx)
        .input('No', sql.VarChar(20), no)
        .input('Q', sql.NVarChar(30), qn)
        .query('SET NOCOUNT ON; UPDATE dbo.Pd_PurchaseOrder SET QNNo = @Q WHERE VendorPONo = @No');
    }
    return no;
  });
}

async function saveSetting(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('Approve1Amt', sql.Decimal(14, 2), num(b.approve1, 'วงเงินขั้น 1', 0))
    .input('Approve2Amt', sql.Decimal(14, 2), num(b.approve2, 'วงเงินขั้น 2', 0))
    .input('CostVarPct', sql.Decimal(6, 2), num(b.costVar, '% ราคาต่าง', 0, 100))
    .input('RfqMinAmt', sql.Decimal(14, 2), num(b.rfqMin, 'วงเงินขอราคา 3 ราย', 0))
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SavePurchaseSetting');
}

/* ---------- แก้ / ถอย / ลบ (Procurement_Edit.sql) ---------- */
const reasonOf = (b, msg) => str((b || {}).reason, 300) || bad(msg);

async function recallPo(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), reasonOf(b, 'ถอนคำขออนุมัติต้องใส่เหตุผล'))
    .input('CanAll', sql.Bit, has(req.user, ...MANAGERS) ? 1 : 0)
    .execute('dbo.sp_Pd_RecallPO');
}

async function reopenPo(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), reasonOf(b, 'ถอยใบสั่งกลับเป็นร่างต้องใส่เหตุผล'))
    .execute('dbo.sp_Pd_ReopenPO');
}

async function deletePo(req) {
  const b = req.body || {};
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .execute('dbo.sp_Pd_DeleteDraftPO');
}

async function deleteExpense(req) {
  const b = req.body || {};
  const line = num(b.line, 'บรรทัด', 1, 32767);
  if (!line) bad('ต้องระบุบรรทัด');
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), poNo(b))
    .input('LineNo', sql.SmallInt, line)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_DeleteExpenseLine');
}

async function editReceipt(req) {
  const b = req.body || {};
  const id = num(b.id, 'ใบรับของ', 1);
  if (!id) bad('ต้องระบุใบรับของ');
  await (await pool()).request()
    .input('ReceiptId', sql.Int, id)
    .input('DocNo', sql.VarChar(30), str(b.doc, 30))
    .input('SupInvoiceNo', sql.VarChar(30), str(b.invoice, 30))
    .input('DueDate', sql.Date, date(b.due, 'วันครบกำหนด'))
    .input('VatAmt', sql.Decimal(14, 2), num(b.vat, 'ภาษีมูลค่าเพิ่ม', 0) || 0)
    .input('WhtAmt', sql.Decimal(14, 2), num(b.wht, 'หัก ณ ที่จ่าย', 0) || 0)
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_EditReceipt');
}

async function deletePrice(req) {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const sup = str(b.supplier, 10);
  if (!id || !sup) bad('ต้องระบุสินค้าและผู้ขาย');
  await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('SupplierCode', sql.VarChar(10), sup)
    .input('User', sql.NVarChar(50), user50(req))
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
    .execute('dbo.sp_Pd_DeleteSupplierPrice');
}

/* ใบรับของของใบสั่งหนึ่งใบ (รวมที่รออนุมัติราคาและที่ยกเลิก) พร้อมบรรทัด คืนผู้ขาย และยอดจ่าย */
async function receiptsOf(no) {
  const q = await (await pool()).request().input('No', sql.VarChar(20), no).query(`
    SET NOCOUNT ON;
    SELECT r.ReceiptId, D = CONVERT(CHAR(10), r.ReceiptDate, 23), r.DocNo, r.SupInvoiceNo, Due = CONVERT(CHAR(10), r.DueDate, 23),
           Paid = CONVERT(CHAR(10), r.PaidDate, 23), r.Status, r.GoodsThb, r.VatAmt, r.WhtAmt, r.PaidAmt, r.LandedThb, r.CreatedBy,
           r.FxRate, r.Freight, r.Insurance, r.Clearance, r.OtherCost,
           Credit = ISNULL((SELECT SUM(c.Amount) FROM dbo.Pd_PoCredit c WHERE c.ReceiptId = r.ReceiptId), 0),
           ChargePaid = (SELECT COUNT(*) FROM dbo.Pd_PoCharge c WHERE c.ReceiptId = r.ReceiptId AND c.PaidDate IS NOT NULL)
    FROM dbo.Pd_PoReceipt r WHERE r.VendorPONo = @No ORDER BY r.ReceiptId;
    SELECT rl.ReceiptId, rl.[LineNo], rl.Qty, rl.Cost, p.Sku, p.ProductName, l.Description,
           Back = ISNULL((SELECT SUM(c.Qty) FROM dbo.Pd_PoCredit c WHERE c.ReceiptId = rl.ReceiptId AND c.[LineNo] = rl.[LineNo]), 0)
    FROM dbo.Pd_PoReceiptLine rl
    JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId
    JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = r.VendorPONo AND l.[LineNo] = rl.[LineNo]
    LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
    WHERE r.VendorPONo = @No ORDER BY rl.ReceiptId, rl.[LineNo];
  `);
  const rows = q.recordsets[0].map(r => ({
    id: r.ReceiptId, date: t(r.D), doc: t(r.DocNo), invoice: t(r.SupInvoiceNo), due: t(r.Due), paid: t(r.Paid), st: t(r.Status),
    goods: r2(r.GoodsThb), vat: r2(r.VatAmt), wht: r2(r.WhtAmt), paidAmt: r2(r.PaidAmt), landed: r2(r.LandedThb), credit: r2(r.Credit),
    by: t(r.CreatedBy), chargePaid: n(r.ChargePaid) > 0, lines: [],
    fx: n(r.FxRate) || 1, freight: r2(r.Freight), insurance: r2(r.Insurance), clearance: r2(r.Clearance), other: r2(r.OtherCost),
  }));
  const byId = new Map(rows.map(r => [r.id, r]));
  for (const l of q.recordsets[1]) {
    const r = byId.get(l.ReceiptId);
    if (r) r.lines.push({ line: l.LineNo, qty: n(l.Qty), back: n(l.Back), cost: n(l.Cost), sku: t(l.Sku), name: t(l.Description) || t(l.ProductName) });
  }
  return rows;
}

/* ประวัติแก้ (ค่าเดิม) : tbl = SUPPLIER PRICE RECEIPT PO SETTING */
async function editHist(tbl, id) {
  const T = ['SUPPLIER', 'PRICE', 'RECEIPT', 'PO', 'SETTING'];
  const k = String(tbl || '').toUpperCase();
  if (!T.includes(k)) bad('ไม่รู้จักประเภทประวัติ');
  const rq = (await pool()).request().input('T', sql.VarChar(10), k);
  let where = 'Tbl = @T';
  if (id != null && id !== '') { rq.input('Id', sql.NVarChar(40), String(id).slice(0, 40)); where += ' AND RowId = @Id'; }
  const q = await rq.query(`SET NOCOUNT ON; SELECT TOP 200 HistId, Tbl, RowId, Action, OldJson, Reason, ChangedBy, At = CONVERT(CHAR(16), ChangedAt, 120)
    FROM dbo.Pd_EditHist WHERE ${where} ORDER BY HistId DESC`);
  return q.recordset.map(r => {
    let old = null;
    try { old = r.OldJson ? JSON.parse(r.OldJson) : null; } catch (_) { old = r.OldJson; }
    return { id: r.HistId, tbl: r.Tbl, row: r.RowId, action: r.Action, old, reason: t(r.Reason), by: t(r.ChangedBy), at: t(r.At) };
  });
}

module.exports = {
  snapshot, stock, demand, scores, payables, printData, present, saleOnly,
  loadOrders, loadReceipts, settingRow, counts, suggestRows, suppliers, quotes, today,
  saveSupplier, createPo, savePo, submitPo, approvePo, sendPo, cancelPo, receivePo, payReceipt, saveSetting,
  postHold, voidReceipt, redoReceipt, returnVendor, addExpense, savePrice, savePr, cancelPr, takePr, orderDemand,
  recallPo, reopenPo, deletePo, deleteExpense, editReceipt, deletePrice, receiptsOf, editHist,
};
