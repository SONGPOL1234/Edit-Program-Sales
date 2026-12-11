require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : ใบขอซื้อ / ใบสั่งซื้อของโปรแกรมเดิม (Procurement_Bridge.sql + /api/procurement/legacy/pr|po)
   ต้องมีข้อมูลตัวอย่าง TestKit/Sample_Procurement_Data.sql  อ่านอย่างเดียว ไม่สร้างข้อมูล
   รัน : npm run test:procurement-legacy     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
async function get(path, roles = 'STAFF') {
  const r = await fetch(BASE + path, { headers: { 'X-User': encodeURIComponent('ทดสอบจัดซื้อเดิม ' + roles), 'X-Roles': roles } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const RANGE = 'from=2025-12-01&to=2026-12-31';

(async () => {
  const p = await pool();
  const g = (await p.request().query(`SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), V = OBJECT_ID('dbo.v_CL_PurchaseOrder'), N = (SELECT COUNT(*) FROM dbo.tblPO)`)).recordset[0];
  if (!g.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!g.V) { console.error('ยังไม่ได้ติดตั้ง Procurement_Bridge.sql'); process.exit(2); }
  if (!g.N) { console.error('ไม่มีใบสั่งซื้อเดิม : รัน TestKit/Sample_Procurement_Data.sql ก่อน'); process.exit(2); }
  try {
    console.log('สิทธิ์');
    for (const [path, roles, want] of [['procurement/legacy/po', 'SALE', 403], ['procurement/legacy/pr', 'SALE', 403], ['procurement/legacy/po', 'STAFF', 200],
      ['procurement/legacy/pr', 'ACCOUNT', 200], ['procurement/legacy/po', 'GM', 200], ['procurement/legacy/zz', 'STAFF', 400]]) {
      ok((await get(path, roles)).status === want, `${roles} /api/${path} = ${want}`);
    }
    ok((await get('procurement/legacy/po?from=2020-01-01&to=2026-12-31')).status === 400, 'ช่วงวันที่เกิน 3 ปี = 400');
    ok((await get('procurement/legacy/po?from=2026-12-31&to=2026-01-01')).status === 400, 'วันเริ่มหลังวันจบ = 400');

    console.log('ใบสั่งซื้อ (PO)');
    const db = (await p.request().query(`SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_PurchaseOrder WHERE PODate BETWEEN '2025-12-01' AND '2026-12-31';
      SELECT n = COUNT(*) FROM dbo.v_CL_PurchaseOrderLine l JOIN dbo.v_CL_PurchaseOrder o ON o.PONo = l.PONo WHERE o.PODate BETWEEN '2025-12-01' AND '2026-12-31';`)).recordsets;
    const po = await get('procurement/legacy/po?' + RANGE);
    const rows = po.body.rows || [];
    ok(po.status === 200 && rows.length === db[0][0].n && r2(rows.reduce((a, x) => a + x.grand, 0)) === r2(db[0][0].g), `จำนวน ${db[0][0].n} ใบ ยอดรวมตรงวิว`, { n: rows.length, db: db[0][0] });
    ok(rows.reduce((a, x) => a + x.lines.length, 0) === db[1][0].n, 'บรรทัดครบทุกใบ');
    const p1 = rows.find(x => x.no === 'PO0001/26'), p4 = rows.find(x => x.no === 'PO0004/26'), p5 = rows.find(x => x.no === 'PO0005/26');
    ok(p1 && p1.status === 'PAID' && p1.ap === 'AP0001/26' && p1.pm && p1.pr === 'PR0001/26' && p1.supp, 'PO ที่ตั้งหนี้และจ่ายแล้ว = จ่ายแล้ว พร้อม AP PM PR ผู้ขาย', p1);
    ok(p4 && p4.status === 'BILLED' && p4.lines.length === 2 && r2(p4.lines.reduce((a, l) => a + l.total, 0)) === p4.total, 'PO ตั้งหนี้แล้วยังไม่จ่าย และยอดบรรทัดตรงหัว', p4);
    ok(p5 && p5.status === 'OPEN' && !p5.ap, 'PO ที่ยังไม่มีตั้งหนี้ = รอตั้งหนี้', p5);
    const q = await get('procurement/legacy/po?q=' + encodeURIComponent('PR0002'));
    ok(q.status === 200 && q.body.rows.length === 1 && q.body.rows[0].no === 'PO0002/26', 'ค้นด้วยเลข PR เจอ PO ทุกช่วงวัน', q.body.rows);
    const qs = await get('procurement/legacy/po?q=' + encodeURIComponent('Supplier 3'));
    ok(qs.body.rows.length === 2 && qs.body.rows.every(x => x.sid === 'SP003'), 'ค้นด้วยชื่อผู้ขาย', qs.body.rows.map(x => x.no));

    console.log('ใบขอซื้อ (PR)');
    const pr = await get('procurement/legacy/pr?' + RANGE, 'ACCOUNT');
    const prs = pr.body.rows || [];
    const n = (await p.request().query(`SELECT n = COUNT(*) FROM dbo.v_CL_PurchaseRequest WHERE PRDate BETWEEN '2025-12-01' AND '2026-12-31'`)).recordset[0].n;
    ok(pr.status === 200 && prs.length === n, `จำนวน ${n} ใบตรงวิว`, prs.length);
    const r1 = prs.find(x => x.no === 'PR0001/26'), r3 = prs.find(x => x.no === 'PR0003/26'), r4 = prs.find(x => x.no === 'PR0004/26');
    ok(r1 && r1.status === 'PO' && r1.po === 'PO0001/26' && r1.steps.length === 3 && r1.steps.every(s => s.ok), 'PR ที่ออก PO แล้ว อนุมัติครบ 3 ขั้น', r1);
    ok(r3 && r3.status === 'WAIT' && r3.steps.length === 4 && !r3.steps[3].ok && r3.kind === 'ทรัพย์สิน', 'PR ที่ต้องให้ MD/GM เซ็นแต่ยังไม่เซ็น = รออนุมัติ (4 ขั้น)', r3);
    ok(r4 && r4.status === 'WAIT' && r4.kind === 'วัสดุสิ้นเปลือง' && r4.lines.length === 1, 'PR ประเภทอื่นใช้ชื่อที่กรอก', r4);

    console.log('ชนิดงานใบเสนอราคายึด Subject');
    const t = (await p.request().query(`SELECT bad = COUNT(*) FROM dbo.v_CL_Quotation WHERE Subject LIKE N'%Repair%' AND QuotationType <> N'Repair'`)).recordset[0].bad;
    ok(t === 0, 'Subject งานซ่อมได้ชนิด Repair เสมอ');
  } catch (e) { fail++; console.log('  FAIL ข้อผิดพลาด', e.message); }
  console.log(`\nผล : ผ่าน ${pass}  ไม่ผ่าน ${fail}`);
  process.exit(fail ? 1 : 0);
})();
