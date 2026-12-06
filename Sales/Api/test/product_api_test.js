require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ API สินค้ากับฐานทดสอบ แล้วลบสินค้าที่สร้างทิ้ง */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/product/';
const USER = 'API Test';
const SKU = 'SKU-API-TEST';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body) {
  const h = { 'X-User': encodeURIComponent(USER) };
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  const cid = (await p.request().query(`SELECT TOP 1 CustomerID FROM dbo.St_ItemTrack WHERE CustomerID IS NOT NULL`)).recordset[0].CustomerID;

  async function wipe() {
    const id = (await p.request().input('s', sql.VarChar(20), SKU).query(`SELECT ProductId FROM dbo.Pd_Product WHERE Sku = @s`)).recordset[0];
    if (!id) return;
    await p.request().input('id', sql.Int, id.ProductId).query(`
      DELETE dbo.Pd_GpApproval WHERE ProductId = @id;
      DELETE dbo.Pd_ReorderFollow WHERE ProductId = @id;
      DELETE dbo.Pd_SaleLine WHERE ProductId = @id;
      DELETE dbo.Pd_StockMove WHERE ProductId = @id;
      DECLARE @pos TABLE(VendorPONo VARCHAR(20));
      INSERT @pos SELECT DISTINCT VendorPONo FROM dbo.Pd_PurchaseOrderLine WHERE ProductId = @id;
      DELETE rc FROM dbo.Pd_PoReceipt rc
        JOIN @pos po ON po.VendorPONo = rc.VendorPONo
        WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo = rc.VendorPONo AND l.ProductId <> @id);
      DELETE dbo.Pd_PurchaseOrderLine WHERE ProductId = @id;
      DELETE h FROM dbo.Pd_PurchaseOrder h
        JOIN @pos po ON po.VendorPONo = h.VendorPONo
        WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo = h.VendorPONo);
      DELETE dbo.Pd_Product WHERE ProductId = @id;`);
  }
  await wipe();
  try {
    let r = await call('data');
    ok(r.status === 200 && r.body.categories.length >= 1 && Array.isArray(r.body.months) && typeof r.body.categories[0].duty === 'number', 'GET data มีหมวด ภาษี และยอดรายเดือน', r.body.categories && r.body.categories.length);
    r = await call('product', { sku: SKU, name: 'สินค้าทดสอบ API', categoryId: 0, price: 200, rop: 2, unit: 'ชิ้น' });
    ok(r.status === 200 && r.body.sku === SKU, 'สร้างสินค้า', r.body);
    const id = r.body.id;
    r = await call('receive', { id, qty: 5, cost: 100, doc: 'GR-API', note: 'ยอดยกมา' });
    ok(r.status === 200, 'รับเข้า 5 ชิ้น', r.body);
    let d = (await call('data')).body;
    let prod = d.products.find(x => x.sku === SKU);
    ok(prod && prod.onHand === 5 && prod.cost === 100 && prod.cycle === 0, 'คงเหลือ 5 ทุนเฉลี่ย 100', prod && { onHand: prod.onHand, cost: prod.cost, cycle: prod.cycle });
    r = await call('issue', { id, qty: 2, price: 250, invoice: 'IV-API-TEST', customer: cid, sale: USER });
    ok(r.status === 200, 'ขาย 2 ชิ้น', r.body);
    d = (await call('data')).body;
    prod = d.products.find(x => x.sku === SKU);
    const sale = d.sales.find(x => x.invoice === 'IV-API-TEST');
    ok(prod.onHand === 3 && sale && sale.gp > 0, 'คงเหลือ 3 และมีบรรทัดขาย', { onHand: prod.onHand, gp: sale && sale.gp });
    const by = (await p.request().input('id', sql.Int, id).query(`SELECT TOP 1 CreatedBy FROM dbo.Pd_StockMove WHERE ProductId = @id AND MoveType = 'IS'`)).recordset[0];
    ok(by && by.CreatedBy === USER, 'CreatedBy = X-User', by);
    r = await call('adjust', { id, qty: -1, note: 'ทดสอบปรับยอด' });
    d = (await call('data')).body;
    prod = d.products.find(x => x.sku === SKU);
    ok(r.status === 200 && prod.onHand === 2, 'ปรับยอด -1 เหลือ 2', prod && prod.onHand);
    r = await call('gp', { id, price: 110, qty: 1 });
    ok(r.status === 200 && r.body.needApproval === true, 'ราคาต่ำกว่าเกณฑ์ GP ต้องอนุมัติ', r.body);
    r = await call('receive', { id, qty: 0, cost: 1 });
    ok(r.status === 400, 'รับเข้าจำนวน 0 = 400', r.body);
    r = await call('issue', { id, qty: 99, price: 1, invoice: 'IV-API-X', customer: cid });
    ok(r.status === 400, 'สต็อกไม่พอ = 400', r.body);
    r = await call('adjust', { id, qty: 1, note: '' });
    ok(r.status === 400, 'ปรับยอดไม่มีหมายเหตุ = 400', r.body);
    r = await call('product', { sku: '', name: 'x', categoryId: 0 });
    ok(r.status === 400, 'ไม่มีรหัสสินค้า = 400', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    await wipe();
    const left = (await p.request().input('s', sql.VarChar(20), SKU).query(`SELECT n = COUNT(*) FROM dbo.Pd_Product WHERE Sku = @s`)).recordset[0].n;
    ok(left === 0, 'ลบสินค้าทดสอบแล้ว');
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
