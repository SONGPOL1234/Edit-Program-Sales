/* API สินค้ากลุ่ม 2 : สต็อก รับเข้า จ่ายออก ปรับยอด ตรวจ GP งานวันนี้ จับคู่ชื่อ ส่งของตัดสต็อก
   อ่าน Pd_Product / Pd_StockMove / Pd_SaleLine  เขียนผ่าน sp_Pd_* ใน Product_Stock.sql
   ผู้ขาย ใบสั่งซื้อ และรับของตามใบสั่งอยู่ที่ modules/procurement  หน้าจอสต็อกอยู่ที่ /product/ */
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, num, inTran, wrap } = require('../../routes/util');
const { demand } = require('../procurement/data');

const router = express.Router();

function user50(req) {
  const u = userOf(req);
  return u ? u.slice(0, 50) : null;
}
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);

router.get('/data', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    SELECT CategoryId, CategoryName, MinGPPct, DutyPct FROM dbo.Pd_Category ORDER BY CategoryId;
    SELECT SupplierCode, SupplierName FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierName;

    SELECT p.ProductId, p.Sku, p.ProductName, p.Brand, p.Model, p.CategoryId, c.CategoryName, p.Unit,
           p.SupplierCode, p.OnHand, p.Reserved, p.Available, p.ReorderPoint, p.AvgCost, p.ListPrice, c.MinGPPct, p.Active,
           p.UsageCycleDays,
           LastSale = CONVERT(CHAR(10), (SELECT MAX(s.InvoiceDate) FROM dbo.Pd_SaleLine s WHERE s.ProductId = p.ProductId), 23),
           OnOrder = ISNULL((SELECT SUM(l.Qty - l.QtyReceived)
                             FROM dbo.Pd_PurchaseOrderLine l
                             JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo
                             WHERE l.ProductId = p.ProductId AND h.Status IN ('DRAFT','SENT','PARTIAL')), 0),
           /* ใบขอซื้อที่ยังไม่เป็น PO (ขอซื้อจากของต่ำกว่าจุดสั่งซ้ำไม่ได้) */
           OpenPr = ISNULL((SELECT SUM(r.Qty) FROM dbo.Pd_PurchaseRequest r
                             WHERE r.ProductId = p.ProductId AND r.Status NOT IN ('PO', 'CANCEL')), 0)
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

    SELECT Ym = CONVERT(CHAR(7), InvoiceDate, 23),
           SalesAmt = SUM(Qty * UnitPrice),
           GpAmt = SUM(Qty * (UnitPrice - UnitCostAtSale))
    FROM dbo.Pd_SaleLine
    WHERE InvoiceDate >= DATEADD(MONTH, -11, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
    GROUP BY CONVERT(CHAR(7), InvoiceDate, 23);

    SELECT TOP (8) p.Sku, p.ProductName,
           Amt = SUM(s.Qty * s.UnitPrice),
           Gp = SUM(s.Qty * (s.UnitPrice - s.UnitCostAtSale))
    FROM dbo.Pd_SaleLine s
    JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId
    WHERE s.InvoiceDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE))
    GROUP BY p.Sku, p.ProductName
    ORDER BY Amt DESC;
  `);
  const n = v => v == null ? 0 : Number(v);
  const t = v => v == null ? null : String(v).trim() || null;
  res.json({
    asof: t(q.recordsets[0][0].AsOf),
    categories: q.recordsets[1].map(c => ({ id: c.CategoryId, name: c.CategoryName, minGp: n(c.MinGPPct), duty: n(c.DutyPct) })),
    suppliers: q.recordsets[2].map(s => ({ code: s.SupplierCode, name: s.SupplierName })),
    products: q.recordsets[3].map(p => ({
      id: p.ProductId, sku: p.Sku, name: p.ProductName, brand: t(p.Brand), model: t(p.Model),
      categoryId: p.CategoryId, category: p.CategoryName, unit: p.Unit, supplier: t(p.SupplierCode),
      onHand: n(p.OnHand), reserved: n(p.Reserved), available: n(p.Available), onOrder: n(p.OnOrder), openPr: n(p.OpenPr),
      rop: n(p.ReorderPoint), cost: n(p.AvgCost), price: n(p.ListPrice), minGp: n(p.MinGPPct), active: !!p.Active,
      cycle: n(p.UsageCycleDays), lastSale: t(p.LastSale),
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
    months: q.recordsets[6].map(m => ({ ym: t(m.Ym), sales: n(m.SalesAmt), gp: n(m.GpAmt) })),
    top: q.recordsets[7].map(m => ({ sku: m.Sku, name: m.ProductName, amt: n(m.Amt), gp: n(m.Gp) })),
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
  /* รับเข้าตรงไม่ผ่านใบสั่ง (ไม่เกิดเจ้าหนี้ ไม่นับผลงานผู้ขาย) : ต้องบอกเหตุผล เช่น ของแถม ยืมคืน ยอดยกมา */
  if (!str(b.note, 300)) bad('รับเข้าโดยไม่มีใบสั่งซื้อต้องใส่เหตุผลในหมายเหตุ (ของที่สั่งซื้อให้รับที่หน้าใบสั่งซื้อ)');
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
  /* ใบเดียวกันที่ซิงก์จาก CalLAB แล้ว (ตัดสต็อกแล้ว) หรือบันทึกไปแล้ว ไม่ตัดซ้ำ */
  const dup = await (await pool()).request().input('I', sql.VarChar(30), invoice).input('P', sql.Int, id)
    .query('SELECT n = COUNT(*) FROM dbo.Pd_SaleLine WHERE InvoiceNo = @I AND ProductId = @P');
  if (dup.recordset[0].n) bad('ใบแจ้งหนี้นี้ของสินค้านี้บันทึกขายแล้ว (อาจซิงก์จาก CalLAB) ไม่ตัดสต็อกซ้ำ');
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

router.get('/gp-queue', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT a.ApprovalId, a.QuotationNo, a.InvoiceNo, a.ProductId, p.Sku, p.ProductName,
           a.ProposedPrice, a.GPPct, a.MinGPPct, a.Status, a.Reason, a.RequestedBy, a.ApprovedBy
    FROM dbo.Pd_GpApproval a JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
    ORDER BY a.ApprovalId DESC;
    SELECT TOP (100) SaleLineId, InvoiceNo, Sku, ProductName, Qty, UnitPrice, GPPct, MinGPPct, ApprovalStatus
    FROM dbo.v_Pd_LowGP ORDER BY SaleLineId DESC;
    SELECT c.CategoryId, c.CategoryName, c.MinGPPct, c.DutyPct,
           SalesAmt = ISNULL(SUM(CASE WHEN s.InvoiceDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE)) THEN s.Qty * s.UnitPrice END), 0),
           GpAmt = ISNULL(SUM(CASE WHEN s.InvoiceDate > DATEADD(DAY, -365, CAST(GETDATE() AS DATE)) THEN s.Qty * (s.UnitPrice - s.UnitCostAtSale) END), 0)
    FROM dbo.Pd_Category c
    LEFT JOIN dbo.Pd_Product p ON p.CategoryId = c.CategoryId
    LEFT JOIN dbo.Pd_SaleLine s ON s.ProductId = p.ProductId
    GROUP BY c.CategoryId, c.CategoryName, c.MinGPPct, c.DutyPct
    ORDER BY c.CategoryId;
  `);
  const n = v => Number(v);
  const t = v => v == null ? null : String(v).trim() || null;
  res.json({
    queue: q.recordsets[0].map(r => ({
      id: r.ApprovalId, qn: t(r.QuotationNo), invoice: t(r.InvoiceNo), productId: r.ProductId, sku: r.Sku, name: r.ProductName,
      price: n(r.ProposedPrice), gp: n(r.GPPct), minGp: n(r.MinGPPct), st: t(r.Status), reason: t(r.Reason),
      by: t(r.RequestedBy), approvedBy: t(r.ApprovedBy),
    })),
    low: q.recordsets[1].map(r => ({
      id: Number(r.SaleLineId), invoice: r.InvoiceNo, sku: r.Sku, name: r.ProductName, qty: n(r.Qty),
      price: n(r.UnitPrice), gp: n(r.GPPct), minGp: n(r.MinGPPct), approval: t(r.ApprovalStatus),
    })),
    categories: q.recordsets[2].map(c => ({
      id: c.CategoryId, name: c.CategoryName, minGp: n(c.MinGPPct), duty: n(c.DutyPct),
      sales: n(c.SalesAmt), gpAmt: n(c.GpAmt),
      gp: n(c.SalesAmt) > 0 ? Math.round(n(c.GpAmt) / n(c.SalesAmt) * 1000) / 10 : null,
    })),
  });
}));

router.post('/category', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'หมวด', 0, 255);
  const minGp = num(b.minGp, 'GP ขั้นต่ำ', 0, 99.99);
  const duty = num(b.duty, 'ภาษีนำเข้า', 0, 100);
  if (id == null || !Number.isInteger(id) || minGp == null || duty == null) bad('ต้องระบุหมวด เกณฑ์กำไร และภาษี');
  await (await pool()).request()
    .input('CategoryId', sql.TinyInt, id)
    .input('MinGPPct', sql.Decimal(5, 2), minGp)
    .input('DutyPct', sql.Decimal(5, 2), duty)
    .execute('dbo.sp_Pd_SetCategory');
  res.json({ ok: true });
}));

router.post('/gp-request', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'สินค้า', 1);
  const price = num(b.price, 'ราคา', 0);
  if (!id || price == null) bad('ต้องระบุสินค้าและราคา');
  const r = await (await pool()).request()
    .input('ProductId', sql.Int, id)
    .input('UnitPrice', sql.Decimal(14, 2), price)
    .input('InvoiceNo', sql.VarChar(30), str(b.invoice, 30))
    .input('QuotationNo', sql.VarChar(20), str(b.qn, 20))
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_RequestGP');
  res.json({ ok: true, id: r.recordset && r.recordset[0] && Number(r.recordset[0].ApprovalId) });
}));

router.post('/gp-decide', wrap(async (req, res) => {
  const b = req.body || {};
  const id = num(b.id, 'รายการ', 1);
  const decision = str(b.decision, 1);
  if (!id || (decision !== 'A' && decision !== 'R')) bad('ให้เลือกอนุมัติหรือปฏิเสธ');
  await (await pool()).request()
    .input('ApprovalId', sql.Int, id)
    .input('Decision', sql.Char(1), decision)
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_DecideGP');
  res.json({ ok: true });
}));

router.get('/reorder', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SELECT CustomerId, ProductId, Sku, ProductName, UsageCycleDays, InvoiceNo,
           LastBuy = CONVERT(CHAR(10), LastBuy, 23), Qty, UnitPrice, SaleName,
           DueDate = CONVERT(CHAR(10), DueDate, 23), DaysToDue, FollowStatus, Note
    FROM dbo.v_Pd_CustomerReorderDue
    ORDER BY DueDate;
  `);
  const n = v => Number(v);
  const t = v => v == null ? null : String(v).trim() || null;
  res.json({
    rows: q.recordset.map(r => ({
      cid: t(r.CustomerId), id: r.ProductId, sku: r.Sku, name: r.ProductName, cycle: n(r.UsageCycleDays),
      invoice: t(r.InvoiceNo), last: t(r.LastBuy), qty: n(r.Qty), price: n(r.UnitPrice), sale: t(r.SaleName),
      due: t(r.DueDate), days: n(r.DaysToDue), follow: t(r.FollowStatus), note: t(r.Note),
    })),
  });
}));

router.post('/reorder', wrap(async (req, res) => {
  const b = req.body || {};
  const cid = str(b.customer, 20);
  const id = num(b.id, 'สินค้า', 1);
  const last = str(b.last, 10);
  const status = str(b.status, 1);
  if (!cid || !id || !last || !status) bad('ต้องมีลูกค้า สินค้า วันที่ซื้อล่าสุด และสถานะ');
  await (await pool()).request()
    .input('CustomerId', sql.VarChar(20), cid)
    .input('ProductId', sql.Int, id)
    .input('LastInvoiceDate', sql.Date, last)
    .input('Status', sql.Char(1), status)
    .input('Note', sql.NVarChar(300), str(b.note, 300))
    .input('User', sql.NVarChar(50), user50(req))
    .execute('dbo.sp_Pd_SetReorderFollow');
  res.json({ ok: true });
}));

/* งานวันนี้ : ใกล้ ROP, ค้างขอ GP, ของเข้าพอส่ง, ยอดผิดปกติ */
router.get('/today', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT ProductId, Sku, ProductName, Available, OnOrder, ReorderPoint, StockStatus
    FROM dbo.v_Pd_Stock
    WHERE StockStatus IN ('OUT', 'LOW', 'INCOMING')
    ORDER BY CASE StockStatus WHEN 'OUT' THEN 0 WHEN 'LOW' THEN 1 ELSE 2 END, Available, Sku;
    SELECT a.ApprovalId, a.ProductId, p.Sku, p.ProductName, a.ProposedPrice, a.GPPct, a.MinGPPct,
           a.QuotationNo, a.RequestedBy
    FROM dbo.Pd_GpApproval a
    JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
    WHERE a.Status = 'P'
    ORDER BY a.ApprovalId;
    SELECT ProductId, Sku, ProductName, OnHand, Reserved, Available
    FROM dbo.v_Pd_Stock
    WHERE OnHand < 0 OR Available < 0
    ORDER BY Available, Sku;
    SELECT TOP 30 m.MoveId, D = CONVERT(CHAR(10), m.MoveDate, 23), m.ProductId, p.Sku, p.ProductName,
           m.Qty, m.Note, m.CreatedBy
    FROM dbo.Pd_StockMove m
    JOIN dbo.Pd_Product p ON p.ProductId = m.ProductId
    WHERE m.MoveType = 'AD' AND m.MoveDate >= DATEADD(DAY, -14, CAST(GETDATE() AS DATE))
    ORDER BY m.MoveId DESC;
  `);
  const dem = await demand(req);
  const ready = dem.rows.filter(r => r.ready);
  res.json({
    asOf: new Date().toISOString().slice(0, 10),
    rop: q.recordsets[0].map(r => ({
      id: r.ProductId, sku: r.Sku, name: t(r.ProductName), available: n(r.Available),
      onOrder: n(r.OnOrder), rop: n(r.ReorderPoint), st: t(r.StockStatus),
    })),
    gp: q.recordsets[1].map(r => ({
      id: r.ApprovalId, productId: r.ProductId, sku: r.Sku, name: t(r.ProductName),
      price: n(r.ProposedPrice), gp: n(r.GPPct), minGp: n(r.MinGPPct),
      qn: t(r.QuotationNo), by: t(r.RequestedBy),
    })),
    ready: ready.map(r => ({
      no: r.no, cid: r.cid, cust: r.cust, sale: r.sale, line: r.line, desc: r.desc, model: r.model,
      qty: r.qty, po: r.po, poDate: r.poDate, id: r.id, sku: r.sku, name: r.name,
      available: r.available, mine: r.mine,
    })),
    odd: q.recordsets[2].map(r => ({
      id: r.ProductId, sku: r.Sku, name: t(r.ProductName),
      onHand: n(r.OnHand), reserved: n(r.Reserved), available: n(r.Available),
    })),
    adjusts: q.recordsets[3].map(r => ({
      id: Number(r.MoveId), date: t(r.D), productId: r.ProductId, sku: r.Sku, name: t(r.ProductName),
      qty: n(r.Qty), note: t(r.Note), by: t(r.CreatedBy),
    })),
    unmapped: dem.unmapped,
  });
}));

/* จับคู่ชื่อในใบเสนอราคากับ SKU */
router.get('/alias', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT a.AliasID, a.ProductId, p.Sku, p.ProductName, a.Description, a.Model
    FROM dbo.Pd_ProductAlias a
    JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
    ORDER BY a.Description, a.Model;
    SELECT Description, Model, Lines, Qty,
           LastQN, Last = CONVERT(CHAR(10), LastDate, 23)
    FROM dbo.v_CL_ProductUnmapped
    ORDER BY Lines DESC, Description;
    SELECT ProductId, Sku, ProductName FROM dbo.Pd_Product WHERE Active = 1 ORDER BY Sku;
  `);
  res.json({
    rows: q.recordsets[0].map(r => ({
      id: r.AliasID, productId: r.ProductId, sku: r.Sku, name: t(r.ProductName),
      desc: t(r.Description), model: t(r.Model) || '',
    })),
    unmapped: q.recordsets[1].map(r => ({
      desc: t(r.Description), model: t(r.Model) || '', lines: n(r.Lines), qty: n(r.Qty),
      lastQn: t(r.LastQN), last: t(r.Last),
    })),
    products: q.recordsets[2].map(r => ({ id: r.ProductId, sku: r.Sku, name: t(r.ProductName) })),
  });
}));

router.post('/alias', wrap(async (req, res) => {
  const b = req.body || {};
  const productId = num(b.productId, 'สินค้า', 1);
  const desc = str(b.desc, 150);
  const model = str(b.model, 100) || '';
  if (!productId || !desc) bad('ต้องระบุสินค้าและชื่อในใบเสนอราคา');
  const db = await pool();
  const exists = await db.request().input('D', sql.NVarChar(150), desc).input('M', sql.NVarChar(100), model)
    .query('SELECT AliasID, ProductId FROM dbo.Pd_ProductAlias WHERE Description = @D AND Model = @M');
  if (exists.recordset[0]) {
    const id = exists.recordset[0].AliasID;
    await db.request().input('Id', sql.Int, id).input('P', sql.Int, productId)
      .query('UPDATE dbo.Pd_ProductAlias SET ProductId = @P WHERE AliasID = @Id');
    res.json({ ok: true, id, updated: true });
    return;
  }
  const r = await db.request()
    .input('P', sql.Int, productId).input('D', sql.NVarChar(150), desc).input('M', sql.NVarChar(100), model)
    .query(`INSERT dbo.Pd_ProductAlias (ProductId, Description, Model)
            OUTPUT INSERTED.AliasID AS AliasID
            VALUES (@P, @D, @M)`);
  res.json({ ok: true, id: r.recordset[0].AliasID, updated: false });
}));

router.post('/alias/delete', wrap(async (req, res) => {
  const id = num((req.body || {}).id, 'รายการ', 1);
  if (!id) bad('ต้องระบุรายการ');
  const r = await (await pool()).request().input('Id', sql.Int, id)
    .query('DELETE dbo.Pd_ProductAlias WHERE AliasID = @Id; SELECT n = @@ROWCOUNT');
  if (!n(r.recordset[0].n)) bad('ไม่พบรายการจับคู่');
  res.json({ ok: true });
}));

/* ส่งของ : รายการที่ได้ PO แล้วของพอ → ตัดสต็อก + ใส่เลข Invoice ในใบเสนอราคา */
router.get('/ship', wrap(async (req, res) => {
  const dem = await demand(req);
  const prices = await (await pool()).request().query(`
    SELECT i.QNNo, i.LineNum, UnitPrice = ISNULL(i.UnitPrice, 0), Sale = q.ControlBy
    FROM dbo.Qt_QuotationItem i
    JOIN dbo.Qt_Quotation q ON q.QNNo = i.QNNo
    WHERE q.QuotationType = 'Product'
      AND NULLIF(LTRIM(RTRIM(i.PONo)), N'') IS NOT NULL
      AND NULLIF(LTRIM(RTRIM(i.InvoiceNo)), N'') IS NULL
      AND ISNULL(i.LineStatus, '') NOT IN ('LOST', 'INV')`);
  const priceOf = new Map(prices.recordset.map(r => [`${r.QNNo}|${r.LineNum}`, { price: n(r.UnitPrice), sale: t(r.Sale) }]));
  const rows = dem.rows.filter(r => r.ready && r.no && r.id).map(r => {
    const p = priceOf.get(`${r.no}|${r.line}`) || { price: 0, sale: r.sale };
    return {
      no: r.no, line: r.line, cid: r.cid, cust: r.cust, sale: p.sale || r.sale,
      desc: r.desc, model: r.model, qty: r.qty, po: r.po, poDate: r.poDate,
      id: r.id, sku: r.sku, name: r.name, available: r.available, price: p.price, mine: r.mine,
    };
  });
  res.json({ rows, unmapped: dem.unmapped });
}));

router.post('/ship', wrap(async (req, res) => {
  const b = req.body || {};
  const qn = str(b.qn, 30);
  const line = num(b.line, 'บรรทัด', 1);
  const invoice = str(b.invoice, 30);
  if (!qn || !line || !invoice) bad('ต้องระบุใบเสนอราคา บรรทัด และเลขใบแจ้งหนี้');
  await inTran(async (tx) => {
    const lock = await new sql.Request(tx)
      .input('No', sql.NVarChar(30), qn).input('Ln', sql.Int, line)
      .query(`
        SELECT i.QNNo, i.LineNum, i.Description, Model = ISNULL(i.Model, N''), Qty = CAST(ISNULL(i.Qty, 1) AS DECIMAL(12,2)),
               i.UnitPrice, i.PONo, i.InvoiceNo, i.LineStatus, q.CustomerID, q.CustomerName, q.ControlBy,
               a.ProductId, p.Sku, s.Available
        FROM dbo.Qt_Quotation q WITH (UPDLOCK, ROWLOCK)
        JOIN dbo.Qt_QuotationItem i WITH (UPDLOCK, ROWLOCK) ON i.QNNo = q.QNNo
        JOIN dbo.Pd_ProductAlias a ON a.Description = i.Description AND a.Model = ISNULL(i.Model, N'')
        JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
        LEFT JOIN dbo.v_Pd_Stock s ON s.ProductId = a.ProductId
        WHERE q.QNNo = @No AND i.LineNum = @Ln AND q.QuotationType = 'Product'`);
    const row = lock.recordset[0];
    if (!row) bad('ไม่พบบรรทัดสินค้าที่จับคู่ SKU แล้ว');
    if (!t(row.PONo)) bad('บรรทัดนี้ยังไม่มีเลข PO จากลูกค้า');
    if (t(row.InvoiceNo) || t(row.LineStatus) === 'INV') bad('บรรทัดนี้ออก Invoice แล้ว');
    const qty = n(row.Qty);
    const avail = n(row.Available);
    if (avail < qty) bad(`สต็อกไม่พอ (พร้อมขาย ${avail} ต้องการ ${qty})`);
    const price = n(row.UnitPrice);
    if (price < 0) bad('ราคาขายในใบเสนอราคาไม่ถูกต้อง');
    const productId = row.ProductId;
    const cid = t(row.CustomerID);
    if (!cid) bad('ใบเสนอราคาไม่มีรหัสลูกค้า');
    const dup = await new sql.Request(tx).input('I', sql.VarChar(30), invoice).input('P', sql.Int, productId)
      .query('SELECT n = COUNT(*) FROM dbo.Pd_SaleLine WHERE InvoiceNo = @I AND ProductId = @P');
    if (dup.recordset[0].n) bad('ใบแจ้งหนี้นี้ของสินค้านี้บันทึกขายแล้ว ไม่ตัดสต็อกซ้ำ');
    await new sql.Request(tx)
      .input('ProductId', sql.Int, productId)
      .input('Qty', sql.Decimal(12, 2), qty)
      .input('InvoiceNo', sql.VarChar(30), invoice)
      .input('CustomerId', sql.VarChar(20), cid)
      .input('UnitPrice', sql.Decimal(14, 2), price)
      .input('SaleName', sql.NVarChar(100), t(row.ControlBy))
      .input('QuotationNo', sql.VarChar(20), qn.slice(0, 20))
      .input('User', sql.NVarChar(50), user50(req))
      .execute('dbo.sp_Pd_Issue');
    await new sql.Request(tx)
      .input('No', sql.NVarChar(30), qn).input('Ln', sql.Int, line)
      .input('Inv', sql.NVarChar(30), invoice)
      .query(`UPDATE dbo.Qt_QuotationItem
              SET InvoiceNo = @Inv, InvoiceDate = CAST(GETDATE() AS DATE), LineStatus = 'INV'
              WHERE QNNo = @No AND LineNum = @Ln`);
    await new sql.Request(tx)
      .input('No', sql.NVarChar(30), qn).input('User', sql.NVarChar(100), userOf(req))
      .input('Note', sql.NVarChar(500), `ส่งของตัดสต็อก บรรทัด ${line} ใบแจ้งหนี้ ${invoice}`.slice(0, 500))
      .query(`INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
              SELECT QNNo, QStatus, QStatus, @Note, @User FROM dbo.Qt_Quotation WHERE QNNo = @No`);
    await new sql.Request(tx).input('No', sql.NVarChar(30), qn).query(`
      UPDATE q SET QStatus = 'INVOICED'
      FROM dbo.Qt_Quotation q
      WHERE q.QNNo = @No AND q.QuotationType = 'Product'
        AND q.QStatus NOT IN ('LOST', 'CANCELLED', 'INVOICED')
        AND NOT EXISTS (
          SELECT 1 FROM dbo.Qt_QuotationItem i
          WHERE i.QNNo = q.QNNo AND NULLIF(LTRIM(RTRIM(i.InvoiceNo)), N'') IS NULL
            AND ISNULL(i.LineStatus, '') NOT IN ('LOST', 'INV'))`);
  });
  /* Phase 3 : ปล่อยจองหลังตัดสต็อก */
  try {
    const { syncReserved, logEvent } = require('../crm/workflow');
    await syncReserved();
    await logEvent('STOCK_SHIP', qn, { line, invoice }, userOf(req));
  } catch (_) { /* ข้ามถ้ายังไม่ติดตั้ง */ }
  res.json({ ok: true });
}));

/* Phase 3 · Stock Reservation : รายการจองจาก PO ลูกค้า + ซิงก์ยอด Reserved */
router.get('/reserves', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT ProductId, Sku, ProductName, OnHand, Reserved, Available
    FROM dbo.v_Pd_Stock
    WHERE Reserved > 0
    ORDER BY Reserved DESC, Sku;
    SELECT d.QNNo, d.LineNum, d.CustomerID, d.CustomerName, d.ControlBy, d.Description, d.Model,
           d.Qty, d.PONo, PODate = CONVERT(CHAR(10), d.PODate, 23), d.ProductId, d.Sku, d.ProductName,
           Available = s.Available, OnHand = s.OnHand, Reserved = s.Reserved
    FROM dbo.v_Pd_SalesDemand d
    JOIN dbo.v_Pd_Stock s ON s.ProductId = d.ProductId
    ORDER BY d.PODate, d.QNNo, d.LineNum;`);
  res.json({
    products: q.recordsets[0].map(r => ({
      id: r.ProductId, sku: r.Sku, name: r.ProductName,
      onHand: n(r.OnHand), reserved: n(r.Reserved), available: n(r.Available),
    })),
    rows: q.recordsets[1].map(r => ({
      no: t(r.QNNo), line: n(r.LineNum), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy),
      desc: t(r.Description), model: t(r.Model), qty: n(r.Qty), po: t(r.PONo), poDate: t(r.PODate),
      id: r.ProductId, sku: t(r.Sku), name: t(r.ProductName),
      available: n(r.Available), onHand: n(r.OnHand), reserved: n(r.Reserved),
      short: n(r.Available) < 0,
    })),
  });
}));

router.post('/reserve-sync', wrap(async (req, res) => {
  const { syncReserved, logEvent } = require('../crm/workflow');
  const r = await syncReserved();
  if (r.skipped) bad('ยังไม่ได้ติดตั้ง sp_Pd_SyncReserved — รันขั้น 43 Database/Quotation_Portal.sql');
  await logEvent('STOCK_SYNC', 'ALL', { updated: Number(r.Updated) || 0 }, userOf(req));
  res.json({ ok: true, updated: Number(r.Updated) || 0, reservedTotal: Number(r.ReservedTotal) || 0 });
}));

/* นับสต็อกเป็นรอบ : modules/product/count.js */
require('./count')(router);

module.exports = router;
