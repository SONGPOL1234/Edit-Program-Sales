require('./_auth');
/* นับสต็อกเป็นรอบ (ขั้น 51 Stock_Count.sql + modules/product/count.js)
   รัน : npm run test:stock-count  (ต้องเปิดเซิร์ฟเวอร์)  หมวด สินค้า รอบนับ ที่สร้างถูกลบตอนจบ */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/product/';
const { sql, pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
/* ผู้ใช้ต่างชื่อกัน : คนเปิดรอบลงยอดเองไม่ได้ */
const hdr = (roles, who) => roles ? { 'X-User': encodeURIComponent((who || 'ทดสอบนับ ') + roles), 'X-Roles': roles } : {};
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: hdr(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles, who) {
  const r = await fetch(BASE + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr(roles, who)), body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const TAG = 'ZC' + Date.now().toString(36).slice(-5).toUpperCase();

(async () => {
  const p = await pool();
  let cat = null;
  const ids = [];
  try {
    if (!(await p.request().query("SELECT ok = CASE WHEN OBJECT_ID('dbo.sp_Pd_CountOpen') IS NULL OR OBJECT_ID('dbo.zz_TestKit') IS NULL THEN 0 ELSE 1 END")).recordset[0].ok) {
      console.log('ข้าม : ยังไม่ได้ติดตั้ง Stock_Count.sql หรือไม่ใช่ฐาน TestKit'); return;
    }
    if ((await p.request().query("SELECT n = COUNT(*) FROM dbo.Pd_Count WHERE Status = 'OPEN' AND CategoryId IS NULL")).recordset[0].n) {
      console.log('ข้าม : มีรอบนับทั้งร้านเปิดอยู่'); return;
    }
    /* หมวดทดสอบของตัวเอง ไม่ทับรอบนับของคนอื่น */
    cat = (await p.request().input('N', sql.NVarChar(100), 'หมวดทดสอบนับ ' + TAG).query(`
      DECLARE @id TINYINT = (SELECT MIN(n) FROM (SELECT TOP 255 n = CAST(ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS INT) FROM sys.all_objects) x
                             WHERE n BETWEEN 200 AND 254 AND NOT EXISTS (SELECT 1 FROM dbo.Pd_Category WHERE CategoryId = x.n));
      INSERT dbo.Pd_Category (CategoryId, CategoryName, MinGPPct, DutyPct) VALUES (@id, @N, 10, 0);
      SELECT id = @id;`)).recordset[0].id;
    const mk = async (sku, qty, cost) => {
      let r = await post('product', { sku, name: 'นับทดสอบ ' + sku, categoryId: cat, price: cost * 2, rop: 0, unit: 'ชิ้น' }, 'STAFF');
      const id = r.body.id; ids.push(id);
      r = await post('receive', { id, qty, cost, doc: 'GR-' + TAG, note: 'ยอดยกมา' }, 'STAFF');
      if (r.status !== 200) throw new Error('รับเข้าไม่ได้ ' + JSON.stringify(r.body));
      return id;
    };
    const a = await mk(TAG + '-A', 10, 100);     // นับได้ 8 : ขาด 2 มูลค่า 200
    const b = await mk(TAG + '-B', 5, 3000);     // นับได้ 7 : เกิน 2 มูลค่า 6,000 ต้องมีหมายเหตุ
    const c = await mk(TAG + '-C', 3, 50);       // นับได้ตรง
    ok(ids.every(x => x > 0), 'สร้างสินค้าทดสอบสามตัว', ids);

    console.log('เปิดรอบ');
    let r = await post('count/open', { categoryId: cat, note: 'ทดสอบ' }, 'SALE');
    ok(r.status === 403, 'Sale เปิดรอบนับไม่ได้', r.status);
    r = await post('count/open', { categoryId: cat, note: 'ทดสอบ' }, 'STAFF', 'ผู้เปิด ');
    ok(r.status === 200 && r.body.id > 0 && /^CNT\d{4}-\d+$/.test(r.body.no), 'เจ้าหน้าที่เปิดรอบ ได้เลข CNTyyMM-##', r.body);
    const id = r.body.id;
    r = await post('count/open', { categoryId: cat }, 'STAFF');
    ok(r.status === 400 && /ทับ/.test(r.body.error || ''), 'เปิดซ้ำหมวดเดียวกัน : 400', r.body);
    r = await post('count/open', {}, 'STAFF');
    ok(r.status === 400 && /ทับ/.test(r.body.error || ''), 'เปิดทั้งร้านทับรอบที่เปิดอยู่ : 400', r.body);

    r = await get('count?id=' + id, 'SALE');
    const L = r.body.lines || [];
    const line = pid => L.find(x => x.ProductId === pid) || {};
    ok(r.status === 200 && L.length === 3 && r.body.count.Status === 'OPEN', 'อ่านรอบ : สามบรรทัด สถานะ OPEN', r.body.count);
    ok(line(a).BookQty === 10 && line(b).BookQty === 5 && line(c).BookQty === 3 && line(b).UnitCost === 3000, 'ยอดในบัญชีและทุนตอนเปิด', L.map(x => [x.BookQty, x.UnitCost]));
    ok(L.every(x => x.MovedSince === 0), 'ของที่รับก่อนเปิดรอบ (วินาทีเดียวกัน) ไม่นับเป็นระหว่างนับ', L.map(x => x.MovedSince));
    await post('receive', { id: c, qty: 1, cost: 50, doc: 'GR-' + TAG, note: 'รับระหว่างนับ' }, 'STAFF');
    r = await get('count?id=' + id, 'STAFF');
    const mc = (r.body.lines || []).find(x => x.ProductId === c) || {};
    ok(mc.MovedSince === 1 && mc.NowQty === 4 && mc.BookQty === 3, 'รับเข้าระหว่างนับ : เข้าออกระหว่างนับ 1 ยอดตอนเปิดคงเดิม', mc);
    r = await get('counts', 'SALE');
    ok(r.status === 200 && r.body.rows.some(x => x.CountId === id && x.Lines === 3 && x.Counted === 0), 'รายการรอบนับ', r.status);

    console.log('กรอกยอดนับ');
    r = await post('count/set', { id, lines: [{ productId: a, qty: 8 }] }, 'SALE');
    ok(r.status === 403, 'Sale กรอกยอดไม่ได้', r.status);
    r = await post('count/set', { id, lines: [{ productId: a, qty: -1 }] }, 'STAFF');
    ok(r.status === 400, 'ยอดติดลบ : 400', r.body);
    r = await post('count/set', { id, lines: [{ productId: 999999999, qty: 1 }] }, 'STAFF');
    ok(r.status === 400 && /ไม่อยู่ในรอบ/.test(r.body.error || ''), 'สินค้านอกรอบ : 400', r.body);
    r = await post('count/set', { id, lines: [{ productId: a, qty: 8 }, { productId: b, qty: 7 }] }, 'STAFF');
    ok(r.status === 200, 'กรอกยอดสองบรรทัด', r.body);
    r = await post('count/post', { id }, 'SALES_MGR', 'ผู้ลง ');
    ok(r.status === 400 && /ยังไม่ได้นับ|นับ/.test(r.body.error || ''), 'ยังนับไม่ครบ ลงยอดไม่ได้', r.body);
    r = await post('count/set', { id, lines: [{ productId: c, qty: 3 }] }, 'STAFF');
    r = await get('count?id=' + id, 'STAFF');
    ok(r.body.count.Counted === 3 && r.body.count.DiffLines === 2, 'นับครบสาม ต่างสองบรรทัด', r.body.count);
    const L2 = r.body.lines;
    const la = L2.find(x => x.ProductId === a), lb = L2.find(x => x.ProductId === b);
    ok(la.Diff === -2 && la.DiffValue === -200 && lb.Diff === 2 && lb.DiffValue === 6000, 'ส่วนต่างและมูลค่า', [la.Diff, la.DiffValue, lb.Diff, lb.DiffValue]);

    console.log('ลงยอด');
    r = await post('count/post', { id }, 'STAFF', 'ผู้ลง ');
    ok(r.status === 403, 'เจ้าหน้าที่ลงยอดไม่ได้ (ผู้จัดการเท่านั้น)', r.status);
    r = await post('count/post', { id }, 'SALES_MGR', 'ผู้ลง ');
    ok(r.status === 400 && (r.body.error || '').includes(TAG + '-B'), 'ส่วนต่างมูลค่าสูงไม่มีหมายเหตุ : 400 บอก SKU', r.body);
    r = await post('count/set', { id, lines: [{ productId: b, qty: 7, note: 'พบของในกล่องสำรอง' }] }, 'STAFF');
    ok(r.status === 200, 'ใส่หมายเหตุ', r.body);
    /* ผู้จัดการที่เปิดรอบเองลงยอดไม่ได้ : เปิดด้วย ผู้เปิด STAFF จึงใช้ชื่อเดียวกันในบทบาทผู้จัดการไม่ได้ ตรวจผ่าน SQL */
    const self = await p.request().input('CountId', sql.Int, id).input('User', sql.NVarChar(100), (await p.request().input('Id', sql.Int, id)
      .query('SELECT CreatedBy FROM dbo.Pd_Count WHERE CountId = @Id')).recordset[0].CreatedBy)
      .execute('dbo.sp_Pd_CountPost').then(() => null, e => e.number);
    ok(self === 52309, 'คนเปิดรอบลงยอดเอง : 52309', self);
    r = await post('count/post', { id }, 'SALES_MGR', 'ผู้ลง ');
    ok(r.status === 200, 'ผู้จัดการอีกคนลงยอด', r.body);
    const st = (await p.request().input('A', sql.Int, a).input('B', sql.Int, b).input('C', sql.Int, c).query(`
      SELECT ProductId, p.OnHand,
             Adj = (SELECT COUNT(*) FROM dbo.Pd_StockMove m WHERE m.ProductId = p.ProductId AND m.MoveType = 'ADJ' AND m.Note LIKE N'นับสต็อก CNT%')
      FROM dbo.Pd_Product p WHERE ProductId IN (@A, @B, @C)`)).recordset;
    const s = pid => st.find(x => x.ProductId === pid) || {};
    ok(s(a).OnHand === 8 && s(b).OnHand === 7 && s(c).OnHand === 4, 'คงเหลือหลังลงยอด 8 7 4 (ของที่รับระหว่างนับยังอยู่)', st);
    ok(s(a).Adj === 1 && s(b).Adj === 1 && s(c).Adj === 0, 'ปรับยอดเฉพาะบรรทัดที่ต่าง', st.map(x => x.Adj));
    r = await get('count?id=' + id, 'STAFF');
    ok(r.body.count.Status === 'POSTED' && r.body.count.PostedBy, 'สถานะ POSTED มีผู้ลง', r.body.count);
    r = await post('count/set', { id, lines: [{ productId: a, qty: 1 }] }, 'STAFF');
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'รอบที่ลงแล้วแก้ไม่ได้', r.body);

    console.log('ยกเลิก');
    r = await post('count/open', { categoryId: cat }, 'STAFF');
    const id2 = r.body.id;
    ok(r.status === 200 && id2 > id, 'เปิดรอบใหม่หลังลงยอดได้', r.body);
    r = await post('count/cancel', { id: id2, reason: '' }, 'STAFF');
    ok(r.status === 400 && /เหตุผล/.test(r.body.error || ''), 'ยกเลิกไม่มีเหตุผล : 400', r.body);
    r = await post('count/cancel', { id: id2, reason: 'ทดสอบยกเลิก' }, 'STAFF');
    ok(r.status === 200, 'ยกเลิกรอบ', r.body);
    r = await get('count?id=' + id2, 'STAFF');
    ok(r.body.count.Status === 'CANCELLED', 'สถานะ CANCELLED', r.body.count);
    r = await get('count?id=abc', 'STAFF');
    ok(r.status === 400, 'id ไม่ใช่ตัวเลข : 400', r.status);
    r = await get('count?id=999999999', 'STAFF');
    ok(r.status === 404, 'ไม่พบรอบ : 404', r.status);
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.message);
  } finally {
    if (cat != null) {
      await p.request().input('Cat', sql.TinyInt, cat).query(`
        DELETE l FROM dbo.Pd_CountLine l JOIN dbo.Pd_Count c ON c.CountId = l.CountId WHERE c.CategoryId = @Cat;
        DELETE dbo.Pd_Count WHERE CategoryId = @Cat;
        DECLARE @p TABLE (id INT); INSERT @p SELECT ProductId FROM dbo.Pd_Product WHERE CategoryId = @Cat;
        DELETE dbo.Pd_GpApproval WHERE ProductId IN (SELECT id FROM @p);
        DELETE dbo.Pd_StockMove WHERE ProductId IN (SELECT id FROM @p);
        DELETE dbo.Pd_Product WHERE ProductId IN (SELECT id FROM @p);
        DELETE dbo.Pd_Category WHERE CategoryId = @Cat;`).catch(e => console.log('  ลบข้อมูลทดสอบไม่ครบ', e.message));
    }
    console.log(`\nผล : ${pass} ผ่าน ${fail} ไม่ผ่าน`);
    process.exit(fail ? 1 : 0);
  }
})();
