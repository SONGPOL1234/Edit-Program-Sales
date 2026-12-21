require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : ใช้งานง่ายขึ้นทุกโมดูล (Database/Usability_Common.sql ขั้น 68)
   1 ตัวกรองที่บันทึก /api/me/views (ของใครของมัน ตัดคีย์ที่ไม่ใช่ตัวกรอง ชื่อซ้ำแทนที่)
   2 ค่าที่ตั้งเอง /api/me/pref (เฉพาะคีย์ที่อนุญาต) + สรุปเช้า tools/morning-brief.js (ส่งเฉพาะคนที่เลือกรับ)
   3 ผู้เรียนเช็กชื่อเองด้วย QR (เปิดเฉพาะวันอบรม ไม่ต้องเข้าระบบ ลง Tr_AttendDay + Tr_SelfCheckIn) + ส่งใบประกาศหลายคน
   4 แจ้งเตือนเซลล์ sp_Qt_NotifyAdd (เปิดดูแล้วไม่คุย / ครบรอบปี) + hook ใน sp_Sys_RefreshNotify
   5 สินค้า : จำนวนในใบขอซื้อค้าง (openPr)   6 หน้าที่เกี่ยวข้องเปิดได้ / หน้าเช็กชื่อเป็นหน้าสาธารณะ
   ข้อมูลทดสอบ : หลักสูตร ZZUC* ชื่อมีคำ zz_usab ลบทิ้งตอนจบ
   รัน : npm run test:usability     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const crypto = require('crypto');
const { sql, pool } = require('../db');
const ORIGIN = process.env.BASE_URL || 'http://127.0.0.1:3000';
const BASE = ORIGIN + '/api/';
const TAG = 'zz_usab';
const CODE = 'ZZUC' + Date.now().toString(36).slice(-5).toUpperCase();

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const A = ['SALE', 'ทดสอบใช้ง่าย เซลล์'], B = ['STAFF', 'ทดสอบใช้ง่าย เจ้าหน้าที่'], MGR = ['SALES_MGR', 'ทดสอบใช้ง่าย ผู้จัดการ'];
const loginOf = u => 'zz_t_' + crypto.createHash('sha1').update(u[1] + '|' + u[0]).digest('hex').slice(0, 12);
const hdr = u => u ? { 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0] } : { 'X-No-Auth': '1' };
async function get(path, u = MGR) {
  const r = await fetch(BASE + path, { headers: hdr(u) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, u = MGR) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(u) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = dt => new Date(dt.getTime() - dt.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));

async function cleanup(p) {
  await p.request().input('C', sql.VarChar(30), 'ZZUC%').input('T', sql.NVarChar(40), '%' + TAG + '%').query(`
    DECLARE @cls TABLE (ClassNo VARCHAR(20));
    INSERT @cls SELECT c.ClassNo FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode LIKE @C;
    DECLARE @reg TABLE (RegId INT);
    INSERT @reg SELECT RegId FROM dbo.Tr_Registration WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DECLARE @att TABLE (AttendeeId INT);
    INSERT @att SELECT AttendeeId FROM dbo.Tr_Attendee WHERE RegId IN (SELECT RegId FROM @reg);
    DELETE dbo.Tr_SelfCheckIn WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_EditHist WHERE ChangedBy LIKE N'ทดสอบใช้ง่าย%'
       OR (Tbl IN ('CLASS', 'COST') AND RowId IN (SELECT ClassNo FROM @cls))
       OR (Tbl IN ('REG', 'BILL') AND RowId IN (SELECT CONVERT(NVARCHAR(30), RegId) FROM @reg))
       OR (Tbl IN ('ATT', 'RESULT') AND RowId IN (SELECT CONVERT(NVARCHAR(30), AttendeeId) FROM @att));
    DELETE dbo.Tr_AttendDay WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Evaluation WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Attendee WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Registration WHERE RegId IN (SELECT RegId FROM @reg);
    DELETE dbo.Tr_EvalLink WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DELETE dbo.Tr_Class WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DELETE dbo.Tr_TrainerCourse WHERE TrainerId IN (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName LIKE @T)
       OR CourseId IN (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode LIKE @C);
    DELETE dbo.Tr_TrainerQualification WHERE TrainerId IN (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName LIKE @T);
    DELETE dbo.Tr_Trainer WHERE TrainerName LIKE @T;
    DELETE dbo.Tr_Course WHERE CourseCode LIKE @C;
    DELETE dbo.Sys_SavedView WHERE LoginName LIKE 'zz[_]t[_]%';
    DELETE dbo.Sys_UserPref WHERE LoginName LIKE 'zz[_]t[_]%';`);
}

(async () => {
  const p = await pool();
  const one = async (q, inp = {}) => { const r = p.request(); for (const [k, v] of Object.entries(inp)) r.input(k, v); return (await r.query(q)).recordset[0]; };
  try {
    await cleanup(p);

    console.log('ตัวกรองที่บันทึก');
    const PAGE = '/finance/collect.html';
    let r = await get('me/views?page=' + encodeURIComponent(PAGE), A);
    ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.length === 0, 'เริ่มต้นไม่มีตัวกรอง', r);
    r = await post('me/views', { page: PAGE, list: 'Aging', name: 'เกิน 30 วัน', query: 'q=ABC&chip=A30,A60&quick=x&evil=<script>&s.0=Somchai&from=2026-01-01' }, A);
    ok(r.status === 200 && r.body.id > 0, 'บันทึกตัวกรอง', r);
    ok(r.body.query && !r.body.query.includes('evil') && r.body.query.includes('chip=A30%2CA60') && r.body.query.includes('s.0=Somchai'), 'เก็บเฉพาะคีย์ตัวกรอง (ตัด evil ออก)', r.body.query);
    const vid = r.body.id;
    r = await post('me/views', { page: PAGE, list: 'Aging', name: 'เกิน 30 วัน', query: 'q=XYZ' }, A);
    ok(r.status === 200 && r.body.id === vid, 'ชื่อซ้ำ = แทนที่ของเดิม', r);
    r = await get('me/views?page=' + encodeURIComponent(PAGE), A);
    ok(r.body.rows.length === 1 && r.body.rows[0].query === 'q=XYZ' && r.body.rows[0].list === 'Aging', 'อ่านตัวกรองของตัวเอง', r.body);
    r = await get('me/views?page=' + encodeURIComponent(PAGE), B);
    ok(r.status === 200 && r.body.rows.length === 0, 'คนอื่นไม่เห็นตัวกรองของเรา', r.body);
    r = await post('me/views-remove', { id: vid }, B);
    ok((await one('SELECT n = COUNT(*) FROM dbo.Sys_SavedView WHERE ViewId = @I', { I: vid })).n === 1, 'คนอื่นลบตัวกรองของเราไม่ได้');
    r = await post('me/views', { page: PAGE, list: 'Aging', name: 'ว่าง', query: 'evil=1' }, A);
    ok(r.status === 400, 'ไม่มีตัวกรอง = บันทึกไม่ได้', r);
    r = await post('me/views', { page: 'javascript:alert(1)', list: 'Aging', name: 'x', query: 'q=1' }, A);
    ok(r.status === 400, 'หน้าไม่ถูกต้อง = บันทึกไม่ได้', r);
    r = await post('me/views', { page: PAGE, list: 'Aging', name: '', query: 'q=1' }, A);
    ok(r.status === 400, 'ไม่มีชื่อ = บันทึกไม่ได้', r);
    r = await post('me/views-remove', { id: vid }, A);
    r = await get('me/views?page=' + encodeURIComponent(PAGE), A);
    ok(r.body.rows.length === 0, 'ลบตัวกรองของตัวเอง', r.body);
    r = await get('me/views?page=' + encodeURIComponent(PAGE), null);
    ok(r.status === 401, 'ไม่เข้าระบบ = 401', r.status);

    console.log('ค่าที่ตั้งเอง + สรุปเช้า');
    r = await get('me/pref', A);
    ok(r.status === 200 && r.body.ready && r.body.prefs['brief.mail'] === null, 'เริ่มต้นไม่รับสรุปเช้า', r.body);
    r = await post('me/pref', { key: 'role', value: 'ADMIN' }, A);
    ok(r.status === 400, 'คีย์อื่นตั้งไม่ได้', r);
    r = await post('me/pref', { key: 'brief.mail', value: true }, A);
    ok(r.status === 200 && r.body.value === '1', 'เลือกรับสรุปเช้า', r.body);
    r = await get('me/pref', A);
    ok(r.body.prefs['brief.mail'] === '1', 'อ่านค่าที่ตั้ง', r.body);
    const Brief = require('../tools/morning-brief');
    let list = await Brief.people(p);
    ok(!list.some(x => x.LoginName === loginOf(A)), 'ไม่มีอีเมลในบัญชี = ไม่อยู่ในรายชื่อส่ง');
    await p.request().input('L', sql.NVarChar(128), loginOf(A)).query(`UPDATE dbo.Sys_User SET Email = 'zz-usab@example.com' WHERE LoginName = @L`);
    list = await Brief.people(p);
    const me = list.find(x => x.LoginName === loginOf(A));
    ok(!!me && !list.some(x => x.LoginName === loginOf(B)), 'มีเฉพาะคนที่เลือกรับและมีอีเมล', list.map(x => x.LoginName));
    if (me) {
      const b = await Brief.briefOf(p, me);
      ok(Array.isArray(b.acts) && Array.isArray(b.due) && Array.isArray(b.opened) && typeof b.unread === 'number', 'อ่านเรื่องของคนนี้ได้', Object.keys(b));
      const text = Brief.textOf(me, { acts: [{ CustomerNo: 'C1', NextAction: 'โทรตาม' }], due: [{ QNNo: 'QN-1', CustomerName: 'ลูกค้า', QuoPrice: 1000, Why: '7 วัน' }], opened: [], notes: [], unread: 0 }, 'https://sales.example');
      ok(text.includes('นัดวันนี้ 1') && text.includes('QN-1') && text.includes('https://sales.example/quotation/#f=FU') && text.includes('/m/'), 'ข้อความสรุปมีนัด ใบ ลิงก์ และที่ยกเลิก', text);
    }
    r = await post('me/pref', { key: 'brief.mail', value: '0' }, A);
    list = await Brief.people(p);
    ok(r.body.value === '0' && !list.some(x => x.LoginName === loginOf(A)), 'ยกเลิกแล้วไม่ส่ง');

    console.log('แจ้งเตือนเซลล์');
    const hook = await one(`SELECT d = CASE WHEN OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Sys_RefreshNotify')) LIKE N'%sp_Qt_NotifyAdd%' THEN 1 ELSE 0 END`);
    ok(hook.d === 1, 'sp_Sys_RefreshNotify เรียก sp_Qt_NotifyAdd');
    const n = await one(`
      CREATE TABLE #n (LoginName NVARCHAR(128), Kind VARCHAR(30), Title NVARCHAR(200), Body NVARCHAR(1000), Href NVARCHAR(300), DocRef NVARCHAR(100), DueDate DATE);
      EXEC dbo.sp_Qt_NotifyAdd;
      SELECT n = COUNT(*), bad = SUM(CASE WHEN Kind NOT IN ('QUOTE_OPENED', 'QUOTE_RENEW') OR Href NOT LIKE N'/quotation/#qn=%' THEN 1 ELSE 0 END) FROM #n;`);
    ok(n && (n.bad || 0) === 0, 'sp_Qt_NotifyAdd รันได้ ลิงก์ไปใบเสนอราคา (' + (n ? n.n : '?') + ' เรื่อง)', n);

    console.log('เช็กชื่อด้วย QR + ส่งใบประกาศหลายคน');
    const cust = (await one(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party p WHERE p.IsActive = 1 AND p.CreditLimit IS NULL AND LEN(p.CustomerNo) <= 20
        AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Succession s WHERE s.FromNo = p.CustomerNo) ORDER BY CustomerNo`) || {}).CustomerNo;
    if (!cust) { console.log('  ไม่มีลูกค้าให้ทดสอบ ข้ามส่วนอบรม'); } else {
      r = await post('training/course', { code: CODE, name: 'หลักสูตร ' + TAG, hours: 6, publicPrice: 1000, inhousePrice: 9000, seats: 10 }, B);
      const courseId = r.body.id;
      r = await post('training/trainer', { name: 'วิทยากร ' + TAG, type: 'E', courses: [courseId] }, B);
      r = await post('training/class', { courseId, type: 'P', days: 2, seats: 10, start: plus(10), trainerId: r.body.id }, B);
      const cls = r.body.no;
      ok(r.status === 200 && cls, 'เปิดรุ่นทดสอบ', r);
      r = await post('training/register', { classNo: cls, customer: cust.trim(), names: [{ name: 'ผู้เรียน ' + TAG + ' 1' }, { name: 'ผู้เรียน ' + TAG + ' 2' }], allowOverdue: true }, B);
      ok(r.status === 200, 'ลงทะเบียนสองคน', r);
      const att = (await p.request().input('C', sql.VarChar(20), cls).query(`
        SELECT x.AttendeeId FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId WHERE g.ClassNo = @C ORDER BY x.AttendeeId`)).recordset.map(x => x.AttendeeId);

      r = await post('training/checkin-qr', { classNo: cls }, A);
      ok(r.status === 403, 'เซลล์สร้าง QR เช็กชื่อไม่ได้', r.status);
      r = await post('training/checkin-qr', { classNo: cls }, B);
      ok(r.status === 200 && /^[0-9a-f]{32}$/.test(r.body.token) && r.body.href.includes('/training/checkin.html?token=') && String(r.body.svg).startsWith('<svg'), 'สร้าง QR เช็กชื่อ (SVG)', { s: r.status, e: r.body.error });
      const token = r.body.token;
      r = await post('training/checkin-qr', { classNo: cls }, B);
      ok(r.body.token === token, 'สร้างซ้ำได้ลิงก์เดิม (QR ที่พิมพ์ไว้ใช้ต่อได้)');

      r = await get('training/checkin-public?token=' + token, null);
      ok(r.status === 200 && r.body.open === false && r.body.people.length === 0 && r.body.classNo === cls, 'ก่อนวันอบรม : เปิดลิงก์ได้แต่ยังเช็กชื่อไม่ได้ ไม่เห็นรายชื่อ', r.body);
      r = await post('training/checkin-public', { token, id: att[0] }, null);
      ok(r.status === 400, 'ก่อนวันอบรม เช็กชื่อไม่ได้', r);

      /* เลื่อนรุ่นให้เริ่มเมื่อวาน (วันนี้ = วันที่ 2) */
      await p.request().input('C', sql.VarChar(20), cls).input('S', sql.Date, plus(-1))
        .query('UPDATE dbo.Tr_Class SET StartDate = @S WHERE ClassNo = @C');   /* EndDate คำนวณจาก StartDate + Days (2 วัน) */
      r = await get('training/checkin-public?token=' + token, null);
      ok(r.status === 200 && r.body.open === true && r.body.day === 2 && r.body.people.length === 2 && r.body.people.every(x => !x.here), 'วันอบรม : เห็นรายชื่อ วันที่ 2', r.body);
      r = await post('training/checkin-public', { token, id: att[0] }, null);
      ok(r.status === 200 && r.body.day === 2, 'เช็กชื่อเอง', r);
      const ad = await one('SELECT Present FROM dbo.Tr_AttendDay WHERE AttendeeId = @I AND DayNo = 2', { I: att[0] });
      const log = await one('SELECT n = COUNT(*) FROM dbo.Tr_SelfCheckIn WHERE AttendeeId = @I AND DayNo = 2 AND Token = @T', { I: att[0], T: token });
      ok(ad && ad.Present === true && log.n === 1, 'ลง Tr_AttendDay และเก็บประวัติ', { ad, log });
      const other = await one('SELECT n = COUNT(*) FROM dbo.Tr_AttendDay WHERE AttendeeId = @I', { I: att[1] });
      ok(other.n === 0, 'ไม่แตะคนอื่นในรุ่น', other);
      r = await get('training/checkin-public?token=' + token, null);
      ok(r.body.people.find(x => x.id === att[0]).here === true, 'รายชื่อขึ้นว่าเช็กชื่อแล้ว');
      r = await post('training/checkin-public', { token, id: 999999999 }, null);
      ok(r.status === 400, 'คนนอกรุ่นเช็กชื่อไม่ได้', r);
      r = await post('training/checkin-public', { token: 'f'.repeat(32), id: att[0] }, null);
      ok(r.status === 400, 'ลิงก์ผิดเช็กชื่อไม่ได้', r);
      r = await get('training/checkin-public?token=' + 'f'.repeat(32), null);
      ok(r.status === 400, 'ลิงก์ผิดเปิดไม่ได้', r.status);

      r = await post('training/cert-mail-bulk', { ids: att }, A);
      ok(r.status === 403, 'เซลล์ส่งใบประกาศไม่ได้', r.status);
      r = await post('training/cert-mail-bulk', { ids: [] }, B);
      ok(r.status === 400, 'ไม่เลือกใคร = ส่งไม่ได้', r);
      r = await post('training/cert-mail-bulk', { ids: Array.from({ length: 201 }, (_, i) => i + 1) }, B);
      ok(r.status === 400, 'เกิน 200 คน = ส่งไม่ได้', r);
      r = await post('training/cert-mail-bulk', { ids: [att[0], att[1], att[0]] }, B);
      ok(r.status === 200 && r.body.total === 2 && r.body.mailed === 0 && r.body.rows.every(x => x.error === 'ยังไม่มีใบประกาศ'), 'ยังไม่มีใบประกาศ : แจ้งเหตุผลรายคน (ไม่ซ้ำคน)', r.body);
    }

    console.log('สินค้า : ใบขอซื้อค้าง');
    r = await get('product/data', MGR);
    const prods = (r.body.products || []);
    ok(r.status === 200 && prods.every(x => typeof x.openPr === 'number'), 'มี openPr ทุกรายการ (' + prods.length + ')', r.status);
    const pr = await one(`SELECT TOP 1 ProductId, Q = SUM(Qty) FROM dbo.Pd_PurchaseRequest WHERE ProductId IS NOT NULL AND Status NOT IN ('PO', 'CANCEL') GROUP BY ProductId`);
    if (pr) ok(Number((prods.find(x => x.id === pr.ProductId) || {}).openPr) === Number(pr.Q), 'openPr = ยอดใบขอซื้อที่ยังไม่เป็น PO', pr);

    console.log('หน้าจอ');
    for (const f of ['/shared/listview.js', '/shared/scan.js', '/training/checkin.html']) {
      const x = await fetch(ORIGIN + f, { headers: hdr(f.startsWith('/training/checkin') ? null : MGR), redirect: 'manual' });
      ok(x.status === 200, 'เปิด ' + f, x.status);
    }
    const lv = await (await fetch(ORIGIN + '/shared/listview.js', { headers: hdr(MGR) })).text();
    ok(lv.includes('/api/me/views') && lv.includes('data-save') && lv.includes('lvdraft:') && lv.includes('data-pick'), 'listview.js มีตัวกรองที่บันทึก Ctrl+S ร่าง และเลือกหลายแถว');
  } catch (e) { fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message); }
  finally {
    await cleanup(p).catch(e => { fail++; console.log('ลบข้อมูลทดสอบไม่ได้', e.message); });
    const left = await one(`SELECT n = (SELECT COUNT(*) FROM dbo.Tr_Course WHERE CourseCode LIKE 'ZZUC%') + (SELECT COUNT(*) FROM dbo.Sys_SavedView WHERE LoginName LIKE 'zz[_]t[_]%')
      + (SELECT COUNT(*) FROM dbo.Sys_UserPref WHERE LoginName LIKE 'zz[_]t[_]%')`).catch(() => ({ n: -1 }));
    ok(left.n === 0, 'ไม่มีข้อมูลทดสอบค้าง', left);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
