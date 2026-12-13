require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : แก้ / ยกเลิกใบขอซื้อ (sp_Pd_SavePR, sp_Pd_CancelPR) และเลิกใช้หลักสูตรอบรม (sp_Tr_SaveCourse @Active, sp_Tr_OpenClass)
   สร้างใบขอซื้อ zz… หลักสูตร ZZT-CRS และรุ่นทดสอบ แล้วลบทิ้งตอนจบ
   รัน : npm run test:pr-course     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const DESC = 'zz ทดสอบแก้ใบขอซื้อ';
const CODE = 'ZZT-CRS';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const hdr = (who, roles) => ({ 'X-User': encodeURIComponent(who), 'X-Roles': roles });
async function get(path, who, roles) {
  const r = await fetch(BASE + path, { headers: hdr(who, roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, who, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...hdr(who, roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const SALE_A = ['ทดสอบใบขอซื้อ Sale A', 'SALE'], SALE_B = ['ทดสอบใบขอซื้อ Sale B', 'SALE'], STAFF = ['ทดสอบใบขอซื้อ จัดซื้อ', 'STAFF'];
const err = r => r.body.error || '';

async function cleanup(p) {
  await p.request().input('D', sql.NVarChar(210), DESC + '%').query('DELETE dbo.Pd_PurchaseRequest WHERE Description LIKE @D');
  const cls = (await p.request().input('C', sql.VarChar(20), CODE).query(`
    SELECT k.ClassNo FROM dbo.Tr_Class k JOIN dbo.Tr_Course c ON c.CourseId = k.CourseId WHERE c.CourseCode = @C`)).recordset.map(r => r.ClassNo);
  const tabs = (await p.request().query(`SELECT t = QUOTENAME(SCHEMA_NAME(o.schema_id)) + '.' + QUOTENAME(o.name) FROM sys.columns c JOIN sys.objects o ON o.object_id = c.object_id
    WHERE c.name = 'ClassNo' AND o.type = 'U' AND o.name <> 'Tr_Class'`)).recordset.map(r => r.t);
  for (const no of cls) {
    for (const tb of tabs) await p.request().input('N', sql.VarChar(20), no).query(`DELETE ${tb} WHERE ClassNo = @N`);
    await p.request().input('N', sql.VarChar(20), no).query("IF OBJECT_ID('dbo.Tr_EditHist') IS NOT NULL DELETE dbo.Tr_EditHist WHERE Tbl IN ('CLASS', 'COST') AND RowId = @N");
    await p.request().input('N', sql.VarChar(20), no).query('DELETE dbo.Tr_Class WHERE ClassNo = @N');
  }
  await p.request().input('C', sql.VarChar(20), CODE).query(`
    DELETE tc FROM dbo.Tr_TrainerCourse tc JOIN dbo.Tr_Course c ON c.CourseId = tc.CourseId WHERE c.CourseCode = @C;
    UPDATE dbo.Tr_Course SET NextCourseId = NULL WHERE NextCourseId IN (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = @C);
    DELETE dbo.Tr_Course WHERE CourseCode = @C;`);
}
const prRow = async (p, id) => (await p.request().input('I', sql.Int, id).query('SELECT * FROM dbo.Pd_PurchaseRequest WHERE PrId = @I')).recordset[0];

(async () => {
  const p = await pool();
  const g = (await p.request().query(`SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), P = OBJECT_ID('dbo.sp_Pd_CancelPR'),
    A = (SELECT COUNT(*) FROM sys.parameters WHERE object_id = OBJECT_ID('dbo.sp_Tr_SaveCourse') AND name = '@Active')`)).recordset[0];
  if (!g.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!g.P || !g.A) { console.error('ยังไม่ได้ติดตั้ง Procurement_Rules.sql / Training_Management.sql รุ่นใหม่'); process.exit(2); }
  await cleanup(p);
  try {
    console.log('ใบขอซื้อ : สร้างและแก้');
    let r = await post('procurement/pr', { desc: DESC + ' 1', qty: 2 }, ...SALE_A);
    const id = r.body.id;
    ok(r.status === 200 && id, 'Sale A ส่งใบขอซื้อ', r.body);
    r = await post('procurement/pr', { prId: id, desc: DESC + ' 1 แก้', qty: 3, qn: 'QN-ZZ1', need: '2026-12-31' }, ...SALE_A);
    let row = await prRow(p, id);
    ok(r.status === 200 && row.Description === DESC + ' 1 แก้' && Number(row.Qty) === 3 && row.QNNo === 'QN-ZZ1' && row.UpdatedBy, 'ผู้ขอแก้ใบของตัวเองได้ และเก็บผู้แก้', row);
    r = await post('procurement/pr', { prId: id, desc: DESC + ' โดน B', qty: 9 }, ...SALE_B);
    ok(r.status === 400 && /ตัวเองขอ/.test(err(r)) && (await prRow(p, id)).Description === DESC + ' 1 แก้', 'Sale คนอื่นแก้ไม่ได้ ข้อมูลไม่เปลี่ยน', r.body);
    r = await post('procurement/pr', { prId: id, desc: DESC + ' 1 จัดซื้อแก้', qty: 4 }, ...STAFF);
    ok(r.status === 200 && Number((await prRow(p, id)).Qty) === 4, 'เจ้าหน้าที่จัดซื้อแก้ใบของคนอื่นได้');
    r = await post('procurement/pr', { prId: id, desc: DESC + ' 1', qty: 0 }, ...STAFF);
    ok(r.status === 400, 'แก้จำนวนเป็น 0 = 400');
    r = await post('procurement/pr', { prId: id, desc: DESC + ' 1', qty: 1, id: 99999999 }, ...STAFF);
    ok(r.status === 400 && /ไม่พบสินค้า/.test(err(r)), 'รหัสสินค้าที่ไม่มี = 400', r.body);
    r = await post('procurement/pr', { prId: 99999999, desc: DESC + ' x', qty: 1 }, ...STAFF);
    ok(r.status === 400 && /ไม่พบใบขอซื้อ/.test(err(r)), 'แก้ใบที่ไม่มี = 400', r.body);

    console.log('ใบขอซื้อ : สิทธิ์ที่หน้างานวันนี้');
    const flag = async who => ((await get('procurement/today', ...who)).body.requests || []).find(x => x.id === id);
    ok((await flag(SALE_A) || {}).canEdit === true, 'ผู้ขอเห็นปุ่มแก้ / ยกเลิก');
    ok((await flag(SALE_B) || {}).canEdit === false, 'Sale คนอื่นไม่เห็นปุ่ม');
    ok((await flag(STAFF) || {}).canEdit === true, 'จัดซื้อเห็นปุ่มทุกใบ');

    console.log('ใบขอซื้อ : ยกเลิก');
    r = await post('procurement/pr/cancel', { id, reason: '' }, ...SALE_A);
    ok(r.status === 400 && /เหตุผล/.test(err(r)), 'ยกเลิกไม่ใส่เหตุผล = 400', r.body);
    r = await post('procurement/pr/cancel', { id, reason: 'ขอผิด' }, ...SALE_B);
    ok(r.status === 400 && /ตัวเองขอ/.test(err(r)) && (await prRow(p, id)).Status === 'OPEN', 'Sale คนอื่นยกเลิกไม่ได้');
    r = await post('procurement/pr/cancel', { id, reason: 'ขอผิดรายการ' }, ...SALE_A);
    row = await prRow(p, id);
    ok(r.status === 200 && row.Status === 'CANCEL' && row.CancelReason === 'ขอผิดรายการ' && row.CancelledBy && row.CancelledAt, 'ผู้ขอยกเลิกได้ เก็บเหตุผล ผู้ยกเลิก เวลา', row);
    ok(!(await flag(STAFF)), 'ใบที่ยกเลิกหายจากรายการรอเปิดใบสั่ง');
    r = await post('procurement/pr', { prId: id, desc: DESC + ' หลังยกเลิก', qty: 1 }, ...STAFF);
    ok(r.status === 400, 'แก้ใบที่ยกเลิกแล้ว = 400');
    r = await post('procurement/pr/cancel', { id, reason: 'ซ้ำ' }, ...STAFF);
    ok(r.status === 400, 'ยกเลิกซ้ำ = 400');
    r = await post('procurement/pr/take', { id }, ...STAFF);
    ok(r.status === 400 && /ยกเลิกแล้ว/.test(err(r)), 'เปิดใบสั่งจากใบที่ยกเลิก = 400', r.body);
    ok((await prRow(p, id)) !== undefined, 'ยกเลิกไม่ลบแถว');

    console.log('หลักสูตร : เลิกใช้');
    const T = ['ทดสอบหลักสูตร จนท.', 'STAFF'];
    const course = extra => post('training/course', { code: CODE, name: 'หลักสูตรทดสอบเลิกใช้', hours: 6, publicPrice: 1000, inhousePrice: 20000, ...extra }, ...T);
    const cRow = async () => ((await get('training/data', ...T)).body.courses || []).find(x => x.code === CODE);
    r = await course({});
    ok(r.status === 200 && r.body.id && (await cRow()).active === true, 'หลักสูตรใหม่ = ใช้งาน', r.body);
    const cid = r.body.id;
    r = await course({ active: false });
    ok(r.status === 200 && (await cRow()).active === false, 'ตั้งเลิกใช้ได้');
    r = await course({ name: 'หลักสูตรทดสอบเลิกใช้ แก้ชื่อ' });
    ok(r.status === 200 && (await cRow()).active === false, 'แก้โดยไม่ส่ง active = คงสถานะเดิม');
    r = await post('training/class', { courseId: cid, type: 'P', start: '2027-03-01', days: 1 }, ...T);
    ok(r.status === 400 && /เลิกใช้/.test(err(r)), 'เปิดรุ่นใหม่ของหลักสูตรที่เลิกใช้ = 400', r.body);
    r = await post('training/class', { courseId: 99999999, type: 'P', start: '2027-03-01', days: 1 }, ...T);
    ok(r.status === 400 && /ไม่พบหลักสูตร/.test(err(r)), 'เปิดรุ่นของหลักสูตรที่ไม่มี = 400 (เดิมไม่สร้างแต่ตอบสำเร็จ)', r.body);

    r = await course({ active: true });
    ok(r.status === 200 && (await cRow()).active === true, 'เปิดใช้อีกครั้งได้');
    r = await post('training/class', { courseId: cid, type: 'P', start: '2027-03-01', days: 1 }, ...T);
    const classNo = r.body.classNo || r.body.no;
    ok(r.status === 200 && classNo, 'เปิดรุ่นได้เมื่อใช้งาน', r.body);
    r = await course({ active: false });
    ok(r.status === 400 && /รุ่นที่เปิดอยู่/.test(err(r)) && (await cRow()).active === true, 'มีรุ่นเปิดอยู่ = เลิกใช้ไม่ได้', r.body);
    r = await post('training/class-cancel', { classNo, reason: 'ทดสอบเลิกใช้หลักสูตร' }, ...T);
    ok(r.status === 200, 'ยกเลิกรุ่น', r.body);
    r = await course({ active: false });
    ok(r.status === 200 && (await cRow()).active === false, 'ยกเลิกรุ่นแล้ว เลิกใช้หลักสูตรได้');
    ok(((await get('training/data', ...T)).body.classes || []).some(x => x.no === classNo), 'รุ่นเดิมยังอยู่หลังเลิกใช้หลักสูตร');
    ok((await post('training/course', { code: CODE, name: 'x', hours: 6, publicPrice: 0, inhousePrice: 0, active: true }, 'ทดสอบหลักสูตร Sale', 'SALE')).status === 403, 'Sale แก้หลักสูตร = 403');
  } catch (e) {
    fail++; console.error(e);
  } finally {
    await cleanup(p);
    console.log(`\nผล : ผ่าน ${pass}  ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
