/* จัดซื้อของระบบขาย : ผู้ขาย รายการที่ควรสั่ง ใบสั่งซื้อ และการรับของพร้อมต้นทุนนำเข้า
   เขียนผ่าน sp_Pd_SaveSupplier, sp_Pd_CreatePOFromSuggest, sp_Pd_ReceivePO */
const { sql, pool } = require('../../db');
const { bad, userOf, str, num } = require('../../routes/util');

const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

async function snapshot() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT SupplierCode, SupplierName, LeadDays FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierName;
    SELECT s.ProductId, s.Sku, s.ProductName, s.SupplierCode, s.SupplierName, s.Available, s.OnOrder, s.ReorderPoint, s.SuggestQty, s.AvgCost, c.DutyPct
    FROM dbo.v_Pd_ReorderSuggest s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY s.SupplierCode, s.Sku;
    SELECT h.VendorPONo, h.SupplierCode, PODate = CONVERT(CHAR(10), h.PODate, 23),
           ETA = CONVERT(CHAR(10), h.ETA, 23), h.Status, h.CreatedBy,
           l.[LineNo], l.ProductId, p.Sku, l.Qty, l.UnitCost, l.QtyReceived, c.DutyPct
    FROM dbo.Pd_PurchaseOrder h
    JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = h.VendorPONo
    JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY h.VendorPONo DESC, l.[LineNo];
    SELECT r.ReceiptId, r.VendorPONo, D = CONVERT(CHAR(10), r.ReceiptDate, 23), r.DocNo, r.FxRate,
           r.Freight, r.Insurance, r.Clearance, r.OtherCost, r.GoodsThb, r.DutyThb, r.LandedThb, h.SupplierCode
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    ORDER BY r.ReceiptId DESC;
  `);
  const orders = [];
  for (const r of q.recordsets[2]) {
    let o = orders.find(x => x.no === r.VendorPONo);
    if (!o) {
      o = { no: r.VendorPONo, supplier: t(r.SupplierCode), date: t(r.PODate), eta: t(r.ETA), st: t(r.Status), by: t(r.CreatedBy), lines: [] };
      orders.push(o);
    }
    o.lines.push({ line: r.LineNo, id: r.ProductId, sku: r.Sku, qty: n(r.Qty), cost: n(r.UnitCost), received: n(r.QtyReceived), duty: n(r.DutyPct) });
  }
  return {
    suppliers: q.recordsets[0].map(s => ({ code: s.SupplierCode, name: s.SupplierName, lead: n(s.LeadDays) })),
    suggest: q.recordsets[1].map(s => ({
      id: s.ProductId, sku: s.Sku, name: s.ProductName, supplier: t(s.SupplierCode), supplierName: t(s.SupplierName),
      available: n(s.Available), onOrder: n(s.OnOrder), rop: n(s.ReorderPoint), suggest: n(s.SuggestQty), cost: n(s.AvgCost),
      duty: n(s.DutyPct),
    })),
    orders,
    receipts: q.recordsets[3].map(r => ({
      id: r.ReceiptId, no: r.VendorPONo, date: t(r.D), doc: t(r.DocNo), supplier: t(r.SupplierCode),
      fx: n(r.FxRate), freight: n(r.Freight), insurance: n(r.Insurance), clearance: n(r.Clearance), other: n(r.OtherCost),
      goods: n(r.GoodsThb), duty: n(r.DutyThb), landed: n(r.LandedThb),
    })),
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

async function saveSupplier(req) {
  const b = req.body || {};
  const code = str(b.code, 10);
  const name = str(b.name, 200);
  if (!code || !name) bad('ต้องมีรหัสและชื่อผู้ขาย');
  await (await pool()).request()
    .input('SupplierCode', sql.VarChar(10), code)
    .input('SupplierName', sql.NVarChar(200), name)
    .input('LeadDays', sql.SmallInt, num(b.lead, 'ระยะส่ง', 0, 365) || 14)
    .execute('dbo.sp_Pd_SaveSupplier');
  return code;
}

async function createPo(req) {
  const b = req.body || {};
  const code = str(b.supplier, 10);
  if (!code) bad('ต้องระบุผู้ขาย');
  const lines = Array.isArray(b.lines)
    ? b.lines.map(l => ({ id: num(l.id, 'สินค้า', 1), qty: num(l.qty, 'จำนวน', 0) || 0 })).filter(l => l.id && l.qty > 0)
    : null;
  const reqst = (await pool()).request()
    .input('SupplierCode', sql.VarChar(10), code)
    .input('User', sql.NVarChar(50), user50(req))
    .output('VendorPONo', sql.VarChar(20));
  if (lines) reqst.input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines));
  const r = await reqst.execute('dbo.sp_Pd_CreatePOFromSuggest');
  if (!r.output.VendorPONo) bad('ไม่มีรายการที่ควรสั่งของผู้ขายนี้');
  return r.output.VendorPONo;
}

async function receivePo(req) {
  const b = req.body || {};
  const no = str(b.no, 20);
  const lines = Array.isArray(b.lines) ? b.lines.map(l => ({
    line: num(l.line, 'บรรทัด', 1), qty: num(l.qty, 'จำนวน', 0.01), cost: num(l.cost, 'ต้นทุน', 0),
    duty: num(l.duty, 'ภาษีนำเข้า', 0, 100) || 0,
  })).filter(l => l.line && l.qty) : [];
  if (!no || !lines.length) bad('ต้องมีเลขใบสั่งและจำนวนที่รับ');
  await (await pool()).request()
    .input('VendorPONo', sql.VarChar(20), no)
    .input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines))
    .input('DocNo', sql.VarChar(30), str(b.doc, 30))
    .input('User', sql.NVarChar(50), user50(req))
    .input('Fx', sql.Decimal(12, 6), num(b.fx, 'อัตราแลกเปลี่ยน', 0))
    .input('Freight', sql.Decimal(14, 2), num(b.freight, 'ค่าขนส่ง', 0) || 0)
    .input('Insurance', sql.Decimal(14, 2), num(b.insurance, 'ค่าประกัน', 0) || 0)
    .input('Clearance', sql.Decimal(14, 2), num(b.clearance, 'ค่าพิธีการ', 0) || 0)
    .input('Other', sql.Decimal(14, 2), num(b.other, 'ค่าใช้จ่ายอื่น', 0) || 0)
    .execute('dbo.sp_Pd_ReceivePO');
}

module.exports = { snapshot, stock, saveSupplier, createPo, receivePo };
