require('./_auth');
/* เช่าเครื่องมือ (ขั้น 49 Rental.sql + modules/rental)
   รัน : npm run test:rental  (ต้องเปิดเซิร์ฟเวอร์)  เครื่องและสัญญาที่สร้างถูกลบตอนจบ */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000');
const API = BASE + '/api/rental/';
const { sql, pool } = require('../db');
const { MY_CUST, saleKey } = require('../routes/scope');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
const hdr = roles => roles ? { 'X-User': encodeURIComponent('ทดสอบเช่า ' + roles), 'X-Roles': roles } : {};
async function get(path, roles) {
  const r = await fetch(API + path, { headers: hdr(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(API + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr(roles)), body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const TAG = 'ZT' + Date.now().toString(36).slice(-5).toUpperCase();

(async () => {
  const p = await pool();
  const contracts = [];
  try {
    if (!(await p.request().query("SELECT ok = CASE WHEN OBJECT_ID('dbo.sp_Rt_Book') IS NULL THEN 0 ELSE 1 END")).recordset[0].ok) {
      console.log('ข้าม : ยังไม่ได้ติดตั้ง Rental.sql'); return;
    }
    /* ลูกค้าของ Sale ทดสอบ (Sale คนแรกตาม SaleID เหมือน _auth.js) และลูกค้าที่ไม่ใช่ของเขา */
    const sale = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const me = saleKey(sale);
    const mineC = (await p.request().input('Me', sql.NVarChar(100), me).query(
      `SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND CustomerNo IN ${MY_CUST} ORDER BY CustomerNo`)).recordset[0];
    const otherC = (await p.request().input('Me', sql.NVarChar(100), me).query(
      `SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND CustomerNo NOT IN ${MY_CUST} ORDER BY CustomerNo`)).recordset[0];
    if (!mineC || !otherC) { console.log('ข้าม : ไม่มีลูกค้าของ Sale ทดสอบหรือลูกค้าคนอื่น'); return; }
    const cid = mineC.CustomerNo, other = otherC.CustomerNo;

    console.log('ทะเบียนเครื่อง');
    let r = await post('unit', { code: TAG + '-1', description: 'Multimeter ทดสอบ', dayRate: 100, monthRate: 2000, deposit: 5000, calDue: day(400) }, 'SALE');
    ok(r.status === 403, 'Sale เพิ่มเครื่องไม่ได้', r.status);
    r = await post('unit', { code: TAG + '-1', description: 'Multimeter ทดสอบ', dayRate: 100, monthRate: 2000, deposit: 5000, calDue: day(400) }, 'STAFF');
    ok(r.status === 200 && r.body.id > 0, 'เจ้าหน้าที่เพิ่มเครื่อง', r.body);
    const u1 = r.body.id;
    r = await post('unit', { code: TAG + '-2', description: 'Calibrator ทดสอบ', dayRate: 50, monthRate: 1000, deposit: 3000, calDue: day(400) }, 'STAFF');
    const u2 = r.body.id;
    r = await post('unit', { code: TAG + '-3', description: 'ใบรับรองใกล้หมด', dayRate: 10, monthRate: 200, deposit: 0, calDue: day(10) }, 'STAFF');
    const u3 = r.body.id;
    r = await post('unit', { code: TAG + '-1', description: 'ซ้ำ' }, 'STAFF');
    ok(r.status === 400 && /ซ้ำ/.test(r.body.error || ''), 'รหัสเครื่องซ้ำ : 400', r.body);
    r = await post('unit', { code: TAG + '-X', description: 'ติดลบ', dayRate: -1 }, 'STAFF');
    ok(r.status === 400, 'ค่าเช่าติดลบ : 400', r.body);
    r = await get('units', 'SALE');
    ok(r.status === 200 && [u1, u2, u3].every(id => r.body.rows.some(x => x.UnitId === id)), 'Sale เห็นทะเบียนเครื่อง', r.status);

    console.log('จอง');
    const base = { customerId: cid, start: day(0), end: day(29), contact: 'คุณทดสอบ', phone: '0800000000' };
    r = await post('book', { ...base, units: [] }, 'SALE');
    ok(r.status === 400, 'ไม่เลือกเครื่อง : 400', r.body);
    r = await post('book', { ...base, units: [u3] }, 'SALE');
    ok(r.status === 400 && /ใบรับรอง/.test(r.body.error || ''), 'ใบรับรองหมดก่อนวันคืน : 400', r.body);
    r = await post('book', { ...base, end: day(-1), units: [u1] }, 'SALE');
    ok(r.status === 400, 'วันคืนก่อนวันเริ่ม : 400', r.body);
    r = await post('book', { ...base, customerId: other, units: [u1] }, 'SALE');
    ok(r.status === 403, 'Sale จองให้ลูกค้าคนอื่นไม่ได้', r.status);
    r = await post('book', { ...base, units: [u1, u2] }, 'SALE');
    ok(r.status === 200 && /^RT\d{4}-\d{3}$/.test(r.body.no || ''), 'Sale จองให้ลูกค้าตัวเอง ได้เลขสัญญา RTyyMM-###', r.body);
    const c1 = r.body.id; contracts.push(c1);
    r = await get('contract?id=' + c1, 'SALE');
    const k1 = r.body.contract || {};
    ok(k1.Amount === 3000 && k1.Deposit === 8000 && k1.LateFeeDay === 150 && k1.Status === 'BOOKED',
      'ค่าเริ่ม : 30 วัน = รายเดือนรวม 3,000 มัดจำ 8,000 ค่าปรับ/วัน 150', k1);
    ok(r.body.units.length === 2 && r.body.hist.some(h => h.Action === 'BOOK'), 'สัญญามี 2 เครื่องและประวัติการจอง', r.body.hist);
    r = await post('book', { ...base, start: day(10), end: day(40), units: [u1] }, 'SALES_MGR');
    ok(r.status === 400 && /ติดสัญญา/.test(r.body.error || ''), 'จองเครื่องเดียวกันช่วงทับกัน : 400', r.body);
    r = await get(`available?start=${day(5)}&end=${day(6)}`, 'SALE');
    const a1 = (r.body.rows || []).find(x => x.UnitId === u1);
    ok(a1 && a1.Free === 0 && /ติดสัญญา/.test(a1.Why || ''), 'เครื่องที่จองแล้วไม่ว่างในช่วงนั้น', a1);
    r = await post('unit', { id: u1, code: TAG + '-1', description: 'Multimeter ทดสอบ', dayRate: 100, monthRate: 2000, deposit: 5000, calDue: day(400), status: 'RETIRED' }, 'STAFF');
    ok(r.status === 400, 'เลิกใช้เครื่องที่มีการจองค้างไม่ได้', r.body);

    console.log('ขอบเขต Sale');
    r = await post('book', { ...base, customerId: other, start: day(50), end: day(60), units: [u2] }, 'SALES_MGR');
    ok(r.status === 200, 'ผู้จัดการจองให้ลูกค้าคนอื่น', r.body);
    const c2 = r.body.id; contracts.push(c2);
    r = await get('contracts?status=ALL', 'SALE');
    ok(r.status === 200 && r.body.rows.some(x => x.ContractId === c1) && !r.body.rows.some(x => x.ContractId === c2), 'Sale เห็นเฉพาะสัญญาของลูกค้าตัวเอง', r.body.rows && r.body.rows.length);
    r = await get('contract?id=' + c2, 'SALE');
    ok(r.status === 403, 'Sale เปิดสัญญาลูกค้าคนอื่นไม่ได้', r.status);
    r = await get(`calendar?from=${day(45)}&to=${day(65)}`, 'SALE');
    const sp = (r.body.spans || []).find(x => x.UnitId === u2);
    ok(sp && sp.ContractNo === null && sp.CustomerName === null, 'ตารางว่างของ Sale ไม่บอกเลขสัญญาและลูกค้าคนอื่น', sp);
    r = await get(`calendar?from=${day(45)}&to=${day(65)}`, 'SALES_MGR');
    ok((r.body.spans || []).some(x => x.ContractId === c2 && x.ContractNo), 'ผู้จัดการเห็นเลขสัญญาในตารางว่าง');
    r = await post('cancel', { id: c2, reason: '' }, 'SALES_MGR');
    ok(r.status === 400, 'ยกเลิกไม่มีเหตุผล : 400', r.body);
    r = await post('cancel', { id: c2, reason: 'ลูกค้าเลื่อนงาน' }, 'SALE');
    ok(r.status === 403, 'Sale ยกเลิกสัญญาลูกค้าคนอื่นไม่ได้', r.status);
    r = await post('cancel', { id: c2, reason: 'ลูกค้าเลื่อนงาน' }, 'SALES_MGR');
    ok(r.status === 200, 'ผู้จัดการยกเลิกสัญญาที่ยังจอง', r.body);

    console.log('ส่งเครื่อง ต่อสัญญา รับคืน');
    r = await post('checkout', { id: c1 }, 'SALE');
    ok(r.status === 403, 'Sale กดส่งเครื่องไม่ได้', r.status);
    r = await post('checkout', { id: c1 }, 'STAFF');
    ok(r.status === 200, 'เจ้าหน้าที่ส่งเครื่อง', r.body);
    r = await get('units', 'STAFF');
    ok(r.body.rows.filter(x => [u1, u2].includes(x.UnitId)).every(x => x.Status === 'OUT' && x.CurContract), 'เครื่องสถานะออกอยู่ พร้อมสัญญาปัจจุบัน');
    r = await post('cancel', { id: c1, reason: 'ส่งแล้วยกเลิก' }, 'SALES_MGR');
    ok(r.status === 400, 'ส่งเครื่องแล้วยกเลิกไม่ได้', r.body);
    r = await post('extend', { id: c1, end: day(35), addAmount: 600, reason: '' }, 'SALE');
    ok(r.status === 400, 'ต่อสัญญาไม่มีเหตุผล : 400', r.body);
    r = await post('extend', { id: c1, end: day(35), addAmount: 600, reason: 'งานลูกค้ายืด' }, 'SALE');
    ok(r.status === 200, 'Sale ต่อสัญญาลูกค้าตัวเอง', r.body);
    r = await post('return', { id: c1, items: [{ unitId: u1, condition: 'OK' }] }, 'SALE');
    ok(r.status === 403, 'Sale รับคืนไม่ได้', r.status);
    r = await post('return', { id: c1, items: [{ unitId: u1, condition: 'OK' }] }, 'STAFF');
    ok(r.status === 200 && r.body.Status === 'OUT', 'รับคืนเครื่องแรก สัญญายังไม่ปิด', r.body);
    r = await post('return', { id: c1, items: [{ unitId: u2, condition: 'DAMAGED', note: '' }] }, 'STAFF');
    ok(r.status === 400, 'เสียหายต้องบอกความเสียหาย', r.body);
    r = await post('return', { id: c1, items: [{ unitId: u1, condition: 'OK' }] }, 'STAFF');
    ok(r.status === 400, 'รับคืนเครื่องที่คืนแล้วซ้ำไม่ได้', r.body);
    r = await post('return', { id: c1, items: [{ unitId: u2, condition: 'DAMAGED', note: 'จอแตก', fee: 500 }] }, 'STAFF');
    ok(r.status === 200 && r.body.Status === 'RETURNED' && r.body.DamageFee === 500 && r.body.LateDays === 0, 'คืนครบ สัญญาปิด ค่าเสียหาย 500 ไม่เกินกำหนด', r.body);
    r = await get('contract?id=' + c1, 'STAFF');
    ok(r.body.contract.Amount === 3600 && r.body.contract.EndDate.slice(0, 10) === day(35), 'ต่อสัญญาเพิ่มค่าเช่าและวันคืน', r.body.contract);
    r = await get('units', 'STAFF');
    ok(r.body.rows.find(x => x.UnitId === u1).Status === 'AVAILABLE' && r.body.rows.find(x => x.UnitId === u2).Status === 'MAINT', 'คืนปกติ = ว่าง · เสียหาย = ซ่อม / สอบเทียบ');

    console.log('คืนช้าและแจ้งเตือน');
    r = await post('book', { ...base, start: day(-7), end: day(-2), units: [u1] }, 'STAFF');
    ok(r.status === 200, 'จองย้อนหลัง 7 วัน', r.body);
    const c3 = r.body.id; contracts.push(c3);
    r = await post('book', { ...base, start: day(-8), end: day(-2), units: [u1] }, 'STAFF');
    ok(r.status === 400, 'วันเริ่มย้อนหลังเกิน 7 วันไม่ได้', r.body);
    await post('checkout', { id: c3 }, 'STAFF');
    r = await get('contracts?status=LATE', 'STAFF');
    const late = (r.body.rows || []).find(x => x.ContractId === c3);
    ok(late && late.LateDays === 2 && late.LateFee === 200, 'เลยวันคืน 2 วัน ค่าปรับสะสม 200', late);
    r = await get('summary', 'STAFF');
    ok(r.body.Late >= 1 && r.body.can && r.body.can.desk === true && r.body.can.bill === false, 'สรุปนับสัญญาเลยวันคืน และบอกสิทธิ์', r.body);
    await p.request().query('EXEC dbo.sp_Sys_RefreshNotify');
    const nNo = (await p.request().input('Id', sql.Int, c3).query('SELECT ContractNo FROM dbo.Rt_Contract WHERE ContractId = @Id')).recordset[0].ContractNo;
    const n = (await p.request().input('No', sql.NVarChar(20), nNo).query(`
      SELECT n = COUNT(*) FROM dbo.Sys_Notify n JOIN dbo.Sys_UserRole r ON r.LoginName = n.LoginName AND r.RoleCode = 'STAFF' AND r.IsActive = 1
      WHERE n.Kind = 'RENT_LATE' AND n.DocRef = @No`)).recordset[0].n;
    ok(n >= 1, 'แจ้งเจ้าหน้าที่ว่าเลยวันคืน', n);
    const n3 = (await p.request().input('C', sql.NVarChar(30), TAG + '-3').query("SELECT n = COUNT(*) FROM dbo.Sys_Notify WHERE Kind = 'RENT_CAL' AND DocRef = @C")).recordset[0].n;
    ok(n3 >= 1, 'แจ้งใบรับรองเครื่องให้เช่าใกล้หมด', n3);
    r = await post('return', { id: c3, date: day(1), items: [{ unitId: u1 }] }, 'STAFF');
    ok(r.status === 400, 'วันคืนในอนาคตไม่ได้', r.body);
    r = await post('return', { id: c3, items: [{ unitId: u1 }] }, 'STAFF');
    ok(r.status === 200 && r.body.Status === 'RETURNED' && r.body.LateDays === 2 && r.body.LateFee === 200, 'คืนช้า บันทึกเกิน 2 วัน ค่าปรับ 200', r.body);

    console.log('ใบแจ้งหนี้');
    r = await post('invoice', { id: c3, invoiceNo: 'IV-TEST' }, 'SALE');
    ok(r.status === 403, 'Sale ใส่ใบแจ้งหนี้ไม่ได้', r.status);
    r = await post('invoice', { id: c3, invoiceNo: 'IV-TEST' }, 'ACCOUNT');
    ok(r.status === 200, 'บัญชีใส่เลขใบแจ้งหนี้', r.body);
    r = await get('contracts?status=RETURNED&q=' + encodeURIComponent(nNo), 'ACCOUNT');
    ok((r.body.rows || []).some(x => x.ContractId === c3 && x.InvoiceNo === 'IV-TEST'), 'ค้นสัญญาด้วยเลขและเห็นใบแจ้งหนี้', r.body.rows);
    r = await get('contracts?status=NOPE', 'STAFF');
    ok(r.status === 400, 'สถานะที่ไม่รู้จัก : 400', r.status);
    r = await get('customers?q=' + encodeURIComponent(other), 'SALE');
    ok(r.status === 200 && !r.body.rows.some(x => x.id === other), 'ค้นลูกค้าของ Sale ไม่เห็นลูกค้าคนอื่น', r.body.rows);
    r = await get('customers?q=' + encodeURIComponent(cid), 'SALE');
    ok(r.body.rows.some(x => x.id === cid), 'ค้นลูกค้าของ Sale เห็นลูกค้าตัวเอง', r.body.rows);
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.message);
  } finally {
    const ids = contracts.join(',') || '0';
    await p.request().input('T', sql.NVarChar(40), TAG + '-%').query(`
      DELETE dbo.Sys_Notify WHERE Kind LIKE 'RENT[_]%' AND (DocRef LIKE @T OR DocRef IN (SELECT ContractNo FROM dbo.Rt_Contract WHERE ContractId IN (${ids})));
      DELETE dbo.Rt_Hist WHERE ContractId IN (${ids}) OR UnitId IN (SELECT UnitId FROM dbo.Rt_Unit WHERE UnitCode LIKE @T);
      DELETE dbo.Rt_ContractUnit WHERE ContractId IN (${ids});
      DELETE dbo.Rt_Contract WHERE ContractId IN (${ids});
      DELETE dbo.Rt_Unit WHERE UnitCode LIKE @T;`);
    console.log(`\nเช่าเครื่องมือ : ${pass} PASS, ${fail} FAIL`);
    await p.close();
    process.exit(fail ? 1 : 0);
  }
})();
