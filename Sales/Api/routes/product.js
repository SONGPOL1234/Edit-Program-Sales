/* API สินค้ากลุ่ม 2 : สต็อก รับเข้า จ่ายออก ปรับยอด ตรวจ GP
   อ่าน Pd_Product / Pd_StockMove / Pd_SaleLine  เขียนผ่าน sp_Pd_* ใน Product_Stock.sql */
const express = require('express');
const { sql, pool } = require('../db');
const { bad, userOf, str, num, wrap } = require('./util');

const router = express.Router();

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}

router.get('/data', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT CategoryId, CategoryName, MinGPPct FROM dbo.Pd_Category ORDER BY CategoryId;
    SELECT SupplierCode, SupplierName FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierName;

    SELECT p.ProductId, p.Sku, p.ProductName, p.Brand, p.Model, p.CategoryId, c.CategoryName, p.Unit,
           p.SupplierCode, p.OnHand, p.Reserved, p.Available, p.ReorderPoint, p.AvgCost, p.ListPrice, c.MinGPPct, p.Active,
           OnOrder = ISNULL((SELECT SUM(l.Qty - l.QtyReceived)
                             FROM dbo.Pd_PurchaseOrderLine l
                             JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo
                             WHERE l.ProductId = p.ProductId AND h.Status IN ('DRAFT','SENT','PARTIAL')), 0)
    FROM dbo.Pd_Product p
    JOIN dbo.Pd_Category c ON c.CategoryId = p.CategoryId
    ORDER BY p.Sku;

    SELECT TOP (400) m.MoveId, D = CONVERT(CHAR(10), m.MoveDate, 23), m.MoveType, m.ProductId, p.Sku,
           m.Qty, m.UnitCost, m.DocNo, m.CustomerId, m.Note, m.CreatedBy
    FROM dbo.Pd_StockMove m JOIN dbo.Pd_Product p ON p.ProductId = m.ProductId
    ORDER BY m.MoveId DESC;

    SELECT TOP (400) s.SaleLineId, D = CONVERT(CHAR(10), s.InvoiceDate, 23), s.InvoiceNo, s.QuotationNo,
           s.CustomerId, s.SaleName, s.ProductId, p.Sku, s.Qty, s.UnitPrice, s.UnitCostAtSale, s.GPPct
    FROM dbo.Pd_SaleLine s JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    ORDER BY s.SaleLineId DESC;
  `);
  const n = v => v == null ? 0 : Number(v);
  const t = v => v == null ? null : String(v).trim() || null;
  res.json({
    asof: t(q.recordsets[0][0].AsOf),
    categories: q.recordsets[1].map(c => ({ id: c.CategoryId, name: c.CategoryName, minGp: n(c.MinGPPct) })),
    suppliers: q.recordsets[2].map(s => ({ code: s.SupplierCode, name: s.SupplierName })),
    products: q.recordsets[3].map(p => ({
      id: p.ProductId, sku: p.Sku, name: p.ProductName, brand: t(p.Brand), model: t(p.Model),
      categoryId: p.CategoryId, category: p.CategoryName, unit: p.Unit, supplier: t(p.SupplierCode),
      onHand: n(p.OnHand), reserved: n(p.Reserved), available: n(p.Available), onOrder: n(p.OnOrder),
      rop: n(p.ReorderPoint), cost: n(p.AvgCost), price: n(p.ListPrice), minGp: n(p.MinGPPct), active: !!p.Active,
    })),
    moves: q.recordsets[4].map(m => ({
      id: Number(m.MoveId), date: t(m.D), type: t(m.MoveType), productId: m.ProductId, sku: m.Sku,
      qty: n(m.Qty), cost: n(m.UnitCost), doc: t(m.DocNo), customer: t(m.CustomerId), note: t(m.Note), by: t(m.CreatedBy),
    })),
    sales: q.recordsets[5].map(s => ({
      id: Number(s.SaleLineId), date: t(s.D), invoice: s.InvoiceNo, qn: t(s.QuotationNo), customer: s.CustomerId,
      sale: t(s.SaleName), productId: s.ProductId, sku: s.Sku, qty: n(s.Qty), price: n(s.UnitPrice),
      cost: n(s.UnitCostAtSale), gp: s.GPPct == null ? null : n(s.GPPct),
    })),
  });
}));

router.post('/product', wrap(async (req, res) => {
  const b = req.body || {};
  const sku = str(b.sku, 20);
  const name = str(b.name, 200);
  const categoryId = num(b.categoryId, 'หมวด', 0, 255);
  if (!sku || !name) bad('ต้องมีรหัสและชื่อสินค้า');
  if (categoryId == null || !Number.isInteger(categoryId)) bad('หมวดสินค้าไม่ถูกต้อง');
  const r = await (await pool()).request()
    .input('Sku', sql.VarChar(20), sku)
    .input('ProductName', sql.NVarChar(200), name)
    .input('CategoryId', sql.TinyInt, categoryId)
    .input('Brand', sql.NVarChar(100), str(b.brand, 100))
    .input('Model', sql.NVarChar(100), str(b.model, 100))
    .input('Unit', sql.NVarChar(20), str(b.unit, 20))
    .input('SupplierCode', sql.VarChar(10), str(b.supplier, 10))
    .input('ListPrice', sql.Decimal(14, 2), num(b.price, 'ราคา', 0) || 0)
    .input('ReorderPoint', sql.Decimal(12, 2), num(b.rop, 'จุดสั่งซื้อ', 0) || 0)
    .input('UsageCycleDays', sql.SmallInt, num(b.cycle, 'รอบใช้งาน', 0, 30000) || 0)
    .input('Active', sql.Bit, b.active === false ? 0 : 1)
    .execute('dbo.sp_Pd_SaveProduct');
  const row = r.recordset && r.recordset[0];
  res.json({ ok: true, id: row && row.ProductId, sku: row && row.Sku });
}));

router.post('/receive', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const qty = num(b.qty, 'จำนวน', 0.01);
  const cost = num(b.cost, 'ต้นทุน', 0);
  if (!id || !qty || cost == null) bad('ต้องระบุสินค้า จำนวน และต้นทุน');
  await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('Qty', sql.Decimal(12, 2), qty)
    .input('UnitCost', sql.Decimal(14, 4), cost)
    .input('DocNo', sql.VarChar(30), str(b.doc, 30))
    .input('Note', sql.NVarChar(300), str(b.note, 300))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_Receive');
  res.json({ ok: true });
}));

router.post('/issue', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const qty = num(b.qty, 'จำนวน', 0.01);
  const invoice = str(b.invoice, 30);
  const customer = str(b.customer, 20);
  const price = num(b.price, 'ราคา', 0);
  if (!id || !qty || !invoice || !customer || price == null) bad('ต้องระบุสินค้า จำนวน เลขใบแจ้งหนี้ ลูกค้า และราคา');
  await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('Qty', sql.Decimal(12, 2), qty)
    .input('InvoiceNo', sql.VarChar(30), invoice)
    .input('CustomerId', sql.VarChar(20), customer)
    .input('UnitPrice', sql.Decimal(14, 2), price)
    .input('SaleName', sql.NVarChar(100), str(b.sale, 100))
    .input('QuotationNo', sql.VarChar(20), str(b.qn, 20))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_Issue');
  res.json({ ok: true });
}));

router.post('/adjust', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const qty = num(b.qty, 'จำนวน');
  const note = str(b.note, 300);
  if (!id || qty == null || qty === 0) bad('ต้องระบุสินค้าและจำนวนที่ปรับ');
  if (!note) bad('การปรับยอดต้องมีหมายเหตุ');
  await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('Qty', sql.Decimal(12, 2), qty)
    .input('Note', sql.NVarChar(300), note)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_Adjust');
  res.json({ ok: true });
}));

router.post('/gp', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const price = num(b.price, 'ราคา', 0);
  const qty = num(b.qty, 'จำนวน', 0.01) || 1;
  if (!id || price == null) bad('ต้องระบุสินค้าและราคา');
  const r = await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('UnitPrice', sql.Decimal(14, 2), price)
    .input('Qty', sql.Decimal(12, 2), qty)
    .execute('dbo.sp_Pd_CheckGP');
  const row = r.recordset && r.recordset[0];
  if (!row) bad('ไม่พบสินค้า');
  res.json({
    ok: true, sku: row.Sku, name: row.ProductName, cost: Number(row.AvgCost), price: Number(row.UnitPrice),
    gp: row.GPPct == null ? null : Number(row.GPPct), minGp: Number(row.MinGPPct),
    floor: Number(row.FloorPrice), needApproval: !!row.NeedApproval, available: Number(row.Available), short: !!row.ShortStock,
  });
}));

module.exports = router;
