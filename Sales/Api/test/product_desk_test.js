require('./_auth');
/* ทดสอบงานวันนี้ จับคู่ชื่อ และส่งของตัดสต็อก */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const USER = 'ทดสอบงานสินค้า';
const DESC = 'ZZ Desk Alias Desc';
const MODEL = 'ZZ-M1';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent(USER) };

async function call(path, body, roles) {
  const h = H(roles);
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }

  const prod = (await p.request().query(`SELECT TOP 1 ProductId, Sku FROM dbo.Pd_Product WHERE Active = 1 ORDER BY ProductId`)).recordset[0];
  if (!prod) { console.error('ไม่มีสินค้าในฐาน'); process.exit(2); }

  await p.request().input('D', sql.NVarChar(150), DESC).input('M', sql.NVarChar(100), MODEL)
    .query('DELETE dbo.Pd_ProductAlias WHERE Description = @D AND Model = @M');

  try {
    let r = await call('product/today');
    ok(r.status === 200 && Array.isArray(r.body.rop) && Array.isArray(r.body.gp)
      && Array.isArray(r.body.ready) && Array.isArray(r.body.odd) && Array.isArray(r.body.adjusts),
      'GET today มีชุดงาน', r.body && Object.keys(r.body));

    r = await call('product/alias');
    ok(r.status === 200 && Array.isArray(r.body.rows) && Array.isArray(r.body.unmapped) && Array.isArray(r.body.products),
      'GET alias มีรายการและสินค้า', r.body && { rows: (r.body.rows || []).length, products: (r.body.products || []).length });

    r = await call('product/alias', { desc: DESC, model: MODEL, productId: prod.ProductId }, 'SALE');
    ok(r.status === 403, 'SALE ห้ามบันทึก alias', r.status);

    r = await call('product/alias', { desc: DESC, model: MODEL, productId: prod.ProductId }, 'STAFF');
    ok(r.status === 200 && r.body.id, 'STAFF สร้าง alias', r.body);
    const aid = r.body.id;

    r = await call('product/alias', { desc: DESC, model: MODEL, productId: prod.ProductId }, 'STAFF');
    ok(r.status === 200 && r.body.updated === true && r.body.id === aid, 'alias ซ้ำ = อัปเดต', r.body);

    r = await call('product/ship');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'GET ship ได้รายการ', r.body && (r.body.rows || []).length);

    r = await call('product/ship', { qn: 'QN0', line: 1, invoice: 'IV-X' }, 'SALE');
    ok(r.status === 403, 'SALE ห้ามส่งของ', r.status);

    r = await call('product/ship', { qn: 'QN0', line: 1, invoice: 'IV-X' }, 'STAFF');
    ok(r.status === 400, 'ส่งของใบไม่มี = 400', r.body);

    r = await call('product/alias/delete', { id: aid }, 'STAFF');
    ok(r.status === 200, 'ลบ alias', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    await p.request().input('D', sql.NVarChar(150), DESC).input('M', sql.NVarChar(100), MODEL)
      .query('DELETE dbo.Pd_ProductAlias WHERE Description = @D AND Model = @M');
    console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
    process.exit(fail ? 1 : 0);
  }
})();
