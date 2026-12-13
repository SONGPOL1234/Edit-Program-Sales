require('./_auth');
/* ลูกค้าขอนัดรอบสอบเทียบจากพอร์ทัล (ขั้น 47 Portal_Booking.sql)
   รัน : npm run test:booking  (ต้องเปิดเซิร์ฟเวอร์)  ข้อมูลที่สร้างถูกลบ และสถานะ Recall คืนค่าเดิมตอนจบ */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000');
const API = BASE + '/api/';
const { sql, pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
const hdr = roles => roles ? { 'X-User': encodeURIComponent('ทดสอบนัด ' + roles), 'X-Roles': roles } : {};
async function get(path, roles) {
  const r = await fetch(API + path, { headers: hdr(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(API + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr(roles)), body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  const p = await pool();
  let cid, ids = [], saved = [], histMax = 0, token = null, bookIds = [];
  try {
    if (!(await p.request().query("SELECT ok = CASE WHEN OBJECT_ID('dbo.sp_Cust_PortalBook') IS NULL THEN 0 ELSE 1 END")).recordset[0].ok) {
      console.log('ข้าม : ยังไม่ได้ติดตั้ง Portal_Booking.sql'); return;
    }
    /* ลูกค้าที่มีงาน Recall ยังไม่รับเครื่อง ไม่มีคำขอเปิด และ Sale ที่ผูกไว้ */
    const pick = (await p.request().query(`
      SELECT TOP 1 l.CustomerID FROM dbo.v_Rc_RecallList l JOIN dbo.Rc_RecallTask t ON t.RecallID = l.RecallID
      JOIN dbo.Cus_Party c ON c.CustomerNo = l.CustomerID
      WHERE t.RecallStatus IN ('OPEN', 'OVERDUE', 'NOTIFIED')
        AND NOT EXISTS (SELECT 1 FROM dbo.Cust_PortalBooking b WHERE b.CustomerID = l.CustomerID AND b.Status IN ('NEW', 'CONFIRMED'))
      GROUP BY l.CustomerID HAVING COUNT(*) >= 2 ORDER BY l.CustomerID`)).recordset[0];
    if (!pick) { console.log('ข้าม : ไม่มีลูกค้าที่มีงาน Recall เปิดอย่างน้อย 2 เครื่อง'); return; }
    cid = pick.CustomerID;
    const rows = (await p.request().input('C', sql.NVarChar(20), cid).query(`
      SELECT TOP 2 t.RecallID, t.RecallStatus, t.Remark, t.LastNotifyDate FROM dbo.v_Rc_RecallList l JOIN dbo.Rc_RecallTask t ON t.RecallID = l.RecallID
      WHERE l.CustomerID = @C AND t.RecallStatus IN ('OPEN', 'OVERDUE', 'NOTIFIED') ORDER BY t.RecallID`)).recordset;
    saved = rows; ids = rows.map(x => x.RecallID);
    histMax = (await p.request().query('SELECT m = ISNULL(MAX(HistID), 0) FROM dbo.Rc_RecallStatusHist')).recordset[0].m;
    const other = (await p.request().input('C', sql.NVarChar(20), cid).query(
      'SELECT TOP 1 RecallID FROM dbo.v_Rc_RecallList WHERE CustomerID <> @C ORDER BY RecallID')).recordset[0];

    console.log('ลูกค้าขอนัดจากพอร์ทัล');
    let r = await post('crm/portal-link', { cid, purpose: 'HUB', days: 7 }, 'SALES_MGR');
    ok(r.status === 200 && r.body.token, 'สร้างลิงก์ HUB', r.body);
    token = r.body.token;
    r = await get('portal/history?token=' + token);
    const h = (r.body.rows || []).filter(x => ids.includes(x.id));
    ok(r.status === 200 && h.length === 2 && h.every(x => x.booked === false), 'ประวัติมีรหัสงาน Recall และยังไม่ได้ขอนัด', r.body.rows && r.body.rows.slice(0, 2));

    const base = { token, date: day(5), mode: 'PICKUP', contact: 'คุณทดสอบ', phone: '0800000000', note: 'ทดสอบ' };
    r = await post('portal/booking', { ...base, ids: [] });
    ok(r.status === 400, 'ไม่เลือกเครื่อง : 400', r.body);
    r = await post('portal/booking', { ...base, ids, date: day(0) });
    ok(r.status === 400 && /พรุ่งนี้/.test(r.body.error || ''), 'วันที่วันนี้ไม่ได้ (ต้องพรุ่งนี้ขึ้นไป)', r.body);
    if (other) {
      r = await post('portal/booking', { ...base, ids: [ids[0], other.RecallID] });
      ok(r.status === 400 && /ไม่ใช่ของลูกค้า/.test(r.body.error || ''), 'เครื่องของลูกค้าอื่นขอนัดไม่ได้', r.body);
    }
    r = await post('portal/booking', { ...base, ids, contact: '' });
    ok(r.status === 400, 'ต้องมีชื่อผู้ติดต่อ', r.body);
    r = await post('portal/booking', { ...base, ids, token: 'x'.repeat(32) });
    ok(r.status === 400, 'ลิงก์ผิดขอนัดไม่ได้', r.body);

    r = await post('portal/booking', { ...base, ids });
    ok(r.status === 200 && r.body.id > 0, 'ขอนัด 2 เครื่องได้', r.body);
    const id = r.body.id; bookIds.push(id);
    r = await post('portal/booking', { ...base, ids: [ids[0]] });
    ok(r.status === 400 && /ขอนัดไว้แล้ว/.test(r.body.error || ''), 'เครื่องที่ขอนัดค้างอยู่ขอซ้ำไม่ได้', r.body);
    r = await get('portal/history?token=' + token);
    ok((r.body.rows || []).filter(x => ids.includes(x.id)).every(x => x.booked), 'ประวัติแสดงว่าขอนัดแล้ว');
    r = await get('portal/bookings?token=' + token);
    const mine = (r.body.rows || []).find(x => x.id === id);
    ok(mine && mine.status === 'NEW' && mine.items === 2 && mine.prefer === day(5), 'ลูกค้าเห็นคำขอของตัวเอง', r.body);

    const nt = (await p.request().input('D', sql.NVarChar(80), String(id)).query(`
      SELECT n = COUNT(*), mgr = COUNT(r.LoginName), href = MAX(n.Href)
      FROM dbo.Sys_Notify n LEFT JOIN dbo.Sys_UserRole r ON r.LoginName = n.LoginName AND r.RoleCode = 'SALES_MGR' AND r.IsActive = 1
      WHERE n.Kind = 'BOOKING' AND n.DocRef = @D AND n.Source = 'PORTAL'`)).recordset[0];
    ok(nt.n > 0 && nt.mgr > 0 && nt.href === '/recall/bookings.html#id=' + id, 'แจ้งผู้จัดการฝ่ายขายทันที พร้อมลิงก์', nt);

    console.log('เจ้าหน้าที่ตอบคำขอ');
    r = await get('recall/bookings?status=NEW', 'SALES_MGR');
    ok(r.status === 200 && r.body.rows.some(x => x.id === id && x.cid === cid && x.items === 2), 'ผู้จัดการเห็นคำขอ', r.body.rows && r.body.rows[0]);
    r = await post('recall/booking', { id, status: 'DONE', date: day(6) }, 'SALES_MGR');
    ok(r.status === 400 && /ยืนยันวันนัดก่อน/.test(r.body.error || ''), 'ยังไม่ยืนยันปิดงานไม่ได้', r.body);
    r = await post('recall/booking', { id, status: 'CONFIRMED' }, 'SALES_MGR');
    ok(r.status === 400 && /วันนัด/.test(r.body.error || ''), 'ยืนยันต้องมีวันนัด', r.body);
    r = await post('recall/booking', { id, status: 'CONFIRMED', date: day(6), note: 'รถไปรับช่วงเช้า' }, 'SALES_MGR');
    ok(r.status === 200, 'ยืนยันวันนัด', r.body);
    const st = (await p.request().input('Ids', sql.NVarChar(200), ids.join(',')).query(
      'SELECT n = SUM(CASE WHEN RecallStatus = \'SCHEDULED\' THEN 1 ELSE 0 END) FROM dbo.Rc_RecallTask WHERE RecallID IN (SELECT value FROM STRING_SPLIT(@Ids, \',\'))')).recordset[0];
    ok(st.n === 2, 'งาน Recall ของเครื่องในคำขอเป็น SCHEDULED', st);
    const rd = (await p.request().input('D', sql.NVarChar(80), String(id)).query(
      "SELECT n = COUNT(*) FROM dbo.Sys_Notify WHERE Kind = 'BOOKING' AND DocRef = @D AND ReadAt IS NULL")).recordset[0];
    ok(rd.n === 0, 'ตอบแล้วแจ้งเตือนคำขอนี้ถูกอ่านทั้งหมด', rd);
    r = await get('portal/bookings?token=' + token);
    const c2 = (r.body.rows || []).find(x => x.id === id);
    ok(c2 && c2.status === 'CONFIRMED' && c2.confirm === day(6) && c2.note === null, 'ลูกค้าเห็นวันนัด แต่ไม่เห็นบันทึกภายใน', c2);
    r = await post('recall/booking', { id, status: 'CANCELLED', note: '' }, 'SALES_MGR');
    ok(r.status === 400, 'ยกเลิกต้องมีเหตุผล', r.body);
    r = await post('recall/booking', { id, status: 'CANCELLED', note: 'ลูกค้าเลื่อนไม่มีกำหนด' }, 'SALES_MGR');
    ok(r.status === 200, 'ยกเลิกพร้อมเหตุผล', r.body);
    r = await get('portal/bookings?token=' + token);
    const c3 = (r.body.rows || []).find(x => x.id === id);
    ok(c3 && c3.status === 'CANCELLED' && c3.note === 'ลูกค้าเลื่อนไม่มีกำหนด', 'ลูกค้าเห็นเหตุผลที่ยกเลิก', c3);
    r = await post('recall/booking', { id, status: 'CONFIRMED', date: day(7) }, 'SALES_MGR');
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'คำขอที่ปิดแล้วแก้ไม่ได้', r.body);

    /* ขอนัดเปิดได้ไม่เกิน 5 */
    for (let i = 0; i < 5; i++) {
      const x = await post('portal/booking', { ...base, ids: [ids[i % 2]], date: day(10 + i) });
      if (x.body.id) bookIds.push(x.body.id);
      if (i === 0) ok(x.status === 200, 'เครื่องเดิมขอนัดใหม่ได้หลังยกเลิก', x.body);
      if (x.status === 200) await p.request().input('Id', sql.Int, x.body.id).query("UPDATE dbo.Cust_PortalBookingItem SET RecallID = -RecallID WHERE BookingId = @Id");
    }
    r = await post('portal/booking', { ...base, ids: [ids[0]], date: day(20) });
    ok(r.status === 400 && /5 รายการ/.test(r.body.error || ''), 'คำขอที่รอตอบเกิน 5 ไม่ได้', r.body);
  } catch (e) {
    fail++; console.log('  FAIL error', e.message);
  } finally {
    if (bookIds.length) {
      const list = bookIds.join(',');
      await p.request().query(`DELETE dbo.Sys_Notify WHERE Kind = 'BOOKING' AND DocRef IN (SELECT value FROM STRING_SPLIT('${list}', ','));
        DELETE dbo.Cust_PortalBookingItem WHERE BookingId IN (${list}); DELETE dbo.Cust_PortalBooking WHERE BookingId IN (${list});`);
    }
    for (const x of saved) {
      await p.request().input('Id', sql.Int, x.RecallID).input('S', sql.VarChar(12), x.RecallStatus).input('R', sql.NVarChar(500), x.Remark).input('L', sql.Date, x.LastNotifyDate)
        .query('UPDATE dbo.Rc_RecallTask SET RecallStatus = @S, Remark = @R, LastNotifyDate = @L WHERE RecallID = @Id');
    }
    if (ids.length) await p.request().input('M', sql.Int, histMax).query(`DELETE dbo.Rc_RecallStatusHist WHERE HistID > @M AND RecallID IN (${ids.join(',')})`);
    if (token) await p.request().input('T', sql.Char(32), token).query('DELETE dbo.Cust_PortalLink WHERE Token = @T');
    await p.close();
    console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exitCode = fail ? 1 : 0;
  }
})();
