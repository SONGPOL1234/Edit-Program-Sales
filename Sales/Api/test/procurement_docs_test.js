require('./_auth');
/* ทดสอบสัญญาผู้ขายและไฟล์แนบใบสั่ง */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/procurement/';
const USER = 'ทดสอบเอกสารจัดซื้อ';
const SUP = 'ZZDOC';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent(USER) };

async function call(path, body, roles) {
  const h = H(roles);
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), T = OBJECT_ID('dbo.Pd_SupplierContract')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!guard.T) { console.error('ยังไม่มี Pd_SupplierContract — รัน node tools/apply-procurement-docs.js'); process.exit(2); }

  let cid = null, fid = null, poNo = null;
  try {
    await p.request().input('S', sql.VarChar(10), SUP).query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @S)
        INSERT dbo.Pd_Supplier (SupplierCode, SupplierName, LeadDays, Active, PaymentDays)
        VALUES (@S, N'ผู้ขายทดสอบเอกสาร', 14, 1, 30);`);

    let r = await call('contracts', undefined, 'SALE');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'GET contracts', r.status);

    r = await call('contracts/save', { supplier: SUP, title: 'สัญญาทดสอบ', start: '2026-01-01', end: '2026-12-31', amount: 100000 }, 'SALE');
    ok(r.status === 403, 'SALE ห้ามบันทึกสัญญา', r.status);

    r = await call('contracts/save', { supplier: SUP, title: 'สัญญาทดสอบ', start: '2026-01-01', end: '2026-12-31', amount: 100000 }, 'STAFF');
    ok(r.status === 200 && r.body.id, 'STAFF สร้างสัญญา', r.body);
    cid = r.body.id;

    r = await call('contracts/save', { id: cid, supplier: SUP, title: 'สัญญาทดสอบ (แก้)', amount: 120000 }, 'STAFF');
    ok(r.status === 200, 'แก้สัญญา', r.body);

    const po = (await p.request().input('S', sql.VarChar(10), SUP).query(`
      SELECT TOP 1 VendorPONo FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S ORDER BY VendorPONo DESC`)).recordset[0];
    if (!po) {
      await p.request().input('S', sql.VarChar(10), SUP).query(`
        INSERT dbo.Pd_PurchaseOrder (VendorPONo, SupplierCode, PODate, Status, CreatedBy, Currency, FxEst)
        VALUES ('PO-ZZDOC', @S, CAST(GETDATE() AS DATE), 'DRAFT', N'test', 'THB', 1)`);
      poNo = 'PO-ZZDOC';
    } else poNo = po.VendorPONo;

    const pdf = Buffer.from('%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    r = await fetch(BASE + 'purchase-orders/' + encodeURIComponent(poNo) + '/file?kind=PO&name=test.pdf', {
      method: 'POST', headers: Object.assign(H('STAFF'), { 'Content-Type': 'application/pdf' }), body: pdf,
    });
    const jb = await r.json().catch(() => ({}));
    ok(r.status === 200 && jb.id, 'แนบไฟล์ PO', jb);
    fid = jb.id;

    r = await call('purchase-orders/' + encodeURIComponent(poNo) + '/files', undefined, 'STAFF');
    ok(r.status === 200 && (r.body.rows || []).some(x => x.id === fid), 'รายการไฟล์มีไฟล์ที่แนบ', r.body);

    const get = await fetch((process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/procurement/po-file?id=' + fid, { headers: H('STAFF') });
    ok(get.status === 200 && (get.headers.get('content-type') || '').includes('pdf'), 'เปิดไฟล์ได้', get.status);

    r = await call('po-file-remove', { id: fid, reason: 'ทดสอบเอาออก' }, 'STAFF');
    ok(r.status === 200, 'เอาไฟล์ออก', r.body);
    fid = null;

    r = await call('contracts/end', { id: cid }, 'STAFF');
    ok(r.status === 200, 'สิ้นสุดสัญญา', r.body);
    cid = null;
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    if (fid) await p.request().input('Id', sql.Int, fid).query('DELETE dbo.Pd_PoFile WHERE FileID = @Id');
    if (cid) await p.request().input('Id', sql.Int, cid).query('DELETE dbo.Pd_SupplierContract WHERE ContractId = @Id');
    await p.request().input('S', sql.VarChar(10), SUP).query(`
      DELETE dbo.Pd_PoFileRemoved WHERE VendorPONo = 'PO-ZZDOC';
      DELETE dbo.Pd_PoFile WHERE VendorPONo = 'PO-ZZDOC';
      DELETE dbo.Pd_SupplierContract WHERE SupplierCode = @S;
      DELETE dbo.Pd_PurchaseOrder WHERE VendorPONo = 'PO-ZZDOC' AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = 'PO-ZZDOC');
      IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S)
        DELETE dbo.Pd_Supplier WHERE SupplierCode = @S;`);
    console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
    process.exit(fail ? 1 : 0);
  }
})();
