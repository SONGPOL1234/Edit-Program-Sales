require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ Login และสิทธิ์ตามบทบาท กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน)
   สร้างผู้ใช้ zz_t_* แล้วลบทิ้งตอนจบ  ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm run test:auth        (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const { homeDesk } = require('../public/home/desk');
const { login: loginAs } = require('./_auth');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
/* คำขอดิบ : ไม่ผ่านตัวช่วยเข้าระบบ  cookie = ค่าที่ต้องการส่ง */
async function raw(p, { body, cookie, headers = {}, redirect = 'manual' } = {}) {
  const h = Object.assign({ 'X-No-Auth': '1' }, headers);
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect });
  const txt = await r.text();
  let j = {}; try { j = JSON.parse(txt); } catch (_) { /* หน้า HTML */ }
  const sid = (r.headers.getSetCookie() || []).map(s => s.split(';')[0]).find(s => s.startsWith('sid='));
  return { status: r.status, body: j, location: r.headers.get('location'), sid };
}
const admin = (p, body) => fetch(BASE + p, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ`); process.exit(2); }
  const sale = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
  const U = 'zz_t_auth_sale';
  try {
    console.log('ยังไม่เข้าระบบ');
    let r = await raw('/api/crm/customers');
    ok(r.status === 401 && r.body.login === true, 'API ตอบ 401', r.status);
    r = await raw('/home/');
    ok(r.status === 302 && /^\/login\.html\?next=/.test(r.location || ''), 'หน้าเว็บส่งไปหน้า login', r.location);
    ok((await raw('/login.html')).status === 200, 'เปิดหน้า login ได้');
    ok((await raw('/shared/sales.css')).status === 200, 'โหลดธีมได้ก่อนเข้าระบบ');
    for (const f of ['/m/manifest.webmanifest', '/m/sw.js', '/m/icon.svg']) ok((await raw(f)).status === 200, 'ติดตั้งแอปออกพบลูกค้าได้ก่อนเข้าระบบ ' + f);
    ok((await raw('/m/')).status === 302, 'หน้าออกพบลูกค้ายังต้องเข้าระบบ');
    ok((await raw('/api/auth/me')).status === 401, '/me ต้องเข้าระบบ');

    console.log('ผู้ดูแลสร้างผู้ใช้');
    r = await admin('/api/auth/users', { isNew: true, login: U, name: 'Sale ทดสอบ Login', saleName: sale, roles: ['SALE'] });
    ok(r.status === 200 && /^[A-Za-z]{6}\d{3}$/.test(r.body.tempPassword || ''), 'สร้างผู้ใช้ ได้รหัสชั่วคราว', r.body);
    const temp = r.body.tempPassword;
    r = await admin('/api/auth/users', { isNew: true, login: U, name: 'ซ้ำ', roles: ['SALE'] });
    ok(r.status === 400, 'ชื่อเข้าระบบซ้ำไม่ได้', r.body);
    r = await admin('/api/auth/users', { isNew: true, login: 'zz_t_auth_x', name: 'ไม่มีชื่อ Sale', roles: ['SALE'] });
    ok(r.status === 400 && /ชื่อ Sale/.test(r.body.error || ''), 'บทบาท Sale ต้องผูกชื่อ Sale', r.body);
    r = await admin('/api/auth/users', { isNew: true, login: 'AB', name: 'สั้น', roles: ['STAFF'] });
    ok(r.status === 400, 'ชื่อเข้าระบบสั้นเกินไม่ได้', r.body);

    console.log('เข้าระบบ');
    r = await raw('/api/auth/login', { body: { login: U, password: 'wrong-pass1' } });
    ok(r.status === 401 && !r.sid, 'รหัสผิด เข้าไม่ได้', r.body);
    r = await raw('/api/auth/login', { body: { login: 'zz_t_nobody', password: temp } });
    ok(r.status === 401 && /ไม่ถูกต้อง/.test(r.body.error || ''), 'ชื่อที่ไม่มี ตอบเหมือนรหัสผิด', r.body);
    r = await raw('/api/auth/login', { body: { login: U.toUpperCase(), password: temp } });
    ok(r.status === 200 && r.sid && r.body.user.mustChange === true, 'เข้าด้วยรหัสชั่วคราว (ชื่อตัวใหญ่ก็ได้) ต้องเปลี่ยนรหัส', r.body);
    let sid = r.sid;
    r = await raw('/api/crm/customers', { cookie: sid });
    ok(r.status === 403 && r.body.mustChange, 'ยังไม่เปลี่ยนรหัส ใช้ API อื่นไม่ได้', r.status);
    r = await raw('/home/', { cookie: sid });
    ok(r.status === 302 && /change=1/.test(r.location || ''), 'หน้าเว็บส่งไปเปลี่ยนรหัส', r.location);
    r = await raw('/api/auth/password', { cookie: sid, body: { current: temp, password: 'short1' } });
    ok(r.status === 400, 'รหัสสั้นเกินไม่ได้', r.body);
    r = await raw('/api/auth/password', { cookie: sid, body: { current: temp, password: 'onlyletters' } });
    ok(r.status === 400, 'รหัสต้องมีตัวเลข', r.body);
    r = await raw('/api/auth/password', { cookie: sid, body: { current: 'nope12345', password: 'NewPass2026x' } });
    ok(r.status === 400 && /ปัจจุบัน/.test(r.body.error || ''), 'ต้องใส่รหัสปัจจุบันถูก', r.body);
    r = await raw('/api/auth/password', { cookie: sid, body: { current: temp, password: 'NewPass2026x' } });
    ok(r.status === 200, 'เปลี่ยนรหัสผ่าน', r.body);
    r = await raw('/api/crm/customers', { cookie: sid });
    ok(r.status === 200, 'เปลี่ยนรหัสแล้ว ใช้งานได้ (session เดิมยังใช้ได้)', r.status);
    r = await raw('/', { cookie: sid });
    ok(r.status === 302 && r.location === '/my-work/', 'Sale เปิดหน้าแรกไปงานของฉัน', r.location);
    const desk = (roles) => homeDesk(roles);
    ok(desk(['ACCOUNT']).go === '/finance/', 'บัญชีเปิดหน้าแรกไปการเงิน');
    ok(desk(['STAFF']).go === null && desk(['STAFF']).cards.map(c => c.href).join() === '/repair/#queue,/training/', 'เจ้าหน้าที่เลือกคิวซ่อมหรืออบรม');
    ok(desk(['SALES_MGR']).go === '/ops/' && desk(['GM']).go === '/ops/' && desk(['MD']).go === '/ops/' && desk(['ADMIN']).go === '/ops/', 'ผู้จัดการและผู้ดูแลเปิดหน้าแรกไปเฝ้าระบบ');
    ok(desk(['SALE', 'SALES_MGR']).go === '/ops/' && desk(['ACCOUNT', 'SALE']).go === '/finance/', 'มีหลายบทบาทใช้คิวที่สูงกว่า');
    r = await raw('/api/auth/me', { cookie: sid });
    ok(r.body.user && r.body.user.name === 'Sale ทดสอบ Login' && r.body.user.roles.join() === 'SALE' && r.body.user.canSeeAll === false && r.body.user.saleName === sale,
      '/me บอกชื่อ บทบาท และชื่อ Sale', r.body.user);

    console.log('สิทธิ์ตามบทบาท');
    r = await raw('/api/auth/users', { cookie: sid });
    ok(r.status === 403, 'Sale ดูรายชื่อผู้ใช้ไม่ได้', r.status);
    r = await raw('/api/account/budget', { cookie: sid, body: { year: 2099, rows: [] } });
    ok(r.status === 403 && /บัญชี/.test(r.body.error || ''), 'Sale บันทึกงานบัญชีไม่ได้', r.body);
    r = await raw('/api/crm/transfer', { cookie: sid, body: {} });
    ok(r.status === 403, 'Sale โอนลูกค้าไม่ได้', r.status);
    r = await raw('/api/quotation/form', { cookie: sid, body: {} });
    ok(r.status === 403, 'Sale แก้แบบฟอร์มใบเสนอราคาไม่ได้', r.status);
    r = await raw('/api/crm/my-work', { cookie: sid });
    ok(r.status === 200 && r.body.rows.every(x => !x.sale || x.sale === sale || x.refer === sale), 'งานของฉัน : Sale เห็นของตัวเอง', r.body.rows && r.body.rows.slice(0, 2));
    const acct = await loginAs('บัญชีทดสอบสิทธิ์', 'ACCOUNT');
    r = await raw('/api/crm/transfer', { cookie: acct, body: {} });
    ok(r.status === 403, 'บัญชีโอนลูกค้าไม่ได้', r.status);
    r = await raw('/api/account/budget', { cookie: acct, body: {} });
    ok(r.status !== 403, 'บัญชีบันทึกงานบัญชีได้ (ผ่านสิทธิ์ ไปตรวจข้อมูลต่อ)', r.status);

    console.log('ชื่อผู้บันทึกมาจากการเข้าระบบ ไม่ใช่ header');
    r = await raw('/api/pipeline/save', { cookie: sid, headers: { 'X-User': encodeURIComponent('ชื่อปลอม') }, body: { title: 'zz ทดสอบ login ชื่อผู้บันทึก', prospect: 'ผู้สนใจทดสอบ', value: 1 } });
    const by = r.body.id ? (await p.request().input('I', sql.Int, r.body.id).query('SELECT CreatedBy FROM dbo.Crm_Opportunity WHERE OppID = @I')).recordset[0] : null;
    ok(by && by.CreatedBy === 'Sale ทดสอบ Login', 'CreatedBy = ชื่อผู้ที่เข้าระบบ', by);
    if (r.body.id) await p.request().input('I', sql.Int, r.body.id).query('DELETE dbo.Crm_OppHist WHERE OppID = @I; DELETE dbo.Crm_Opportunity WHERE OppID = @I;');

    console.log('กันคำขอข้ามเว็บ');
    r = await raw('/api/pipeline/save', { cookie: sid, headers: { Origin: 'http://evil.example' }, body: { title: 'x' } });
    ok(r.status === 403, 'Origin อื่น ถูกปฏิเสธ', r.status);

    console.log('ออกจากระบบ / ปิดผู้ใช้ / ล็อก');
    r = await raw('/api/auth/logout', { cookie: sid, body: {} });
    ok(r.status === 200, 'ออกจากระบบ');
    r = await raw('/api/crm/customers', { cookie: sid });
    ok(r.status === 401, 'session เดิมใช้ไม่ได้แล้ว', r.status);
    r = await raw('/api/auth/login', { body: { login: U, password: 'NewPass2026x' } });
    sid = r.sid;
    r = await admin('/api/auth/users', { login: U, name: 'Sale ทดสอบ Login', saleName: sale, roles: ['SALE'], active: false });
    ok(r.status === 200, 'ผู้ดูแลปิดผู้ใช้', r.body);
    await new Promise(res => setTimeout(res, 50));
    r = await raw('/api/auth/login', { body: { login: U, password: 'NewPass2026x' } });
    ok(r.status === 401, 'ผู้ใช้ที่ปิดแล้วเข้าไม่ได้', r.status);
    r = await admin('/api/auth/users', { login: U, name: 'Sale ทดสอบ Login', saleName: sale, roles: ['SALE'], active: true });
    for (let i = 0; i < 5; i++) await raw('/api/auth/login', { body: { login: U, password: 'wrong-pass' + i } });
    r = await raw('/api/auth/login', { body: { login: U, password: 'NewPass2026x' } });
    ok(r.status === 401 && /ล็อก/.test(r.body.error || ''), 'ผิด 5 ครั้ง ล็อก แม้รหัสถูก', r.body);
    r = await admin('/api/auth/users', { login: U, name: 'Sale ทดสอบ Login', saleName: sale, roles: ['SALE'], reset: true });
    ok(r.status === 200 && r.body.tempPassword, 'ผู้ดูแลรีเซ็ตรหัส ปลดล็อก', r.body);
    r = await raw('/api/auth/login', { body: { login: U, password: r.body.tempPassword } });
    ok(r.status === 200 && r.body.user.mustChange, 'เข้าด้วยรหัสใหม่ได้ และต้องเปลี่ยนรหัสอีกครั้ง', r.body);
    const log = await admin('/api/auth/users');
    ok(log.status === 200 && log.body.log.some(l => l.login === U && l.reason === 'LOCKED'), 'ประวัติเข้าระบบบันทึกการล็อก');
    const lockedRow = log.body.users.find(u => u.login === U);
    ok(lockedRow && lockedRow.roles.join() === 'SALE', 'รายชื่อผู้ใช้แสดงบทบาท', lockedRow);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    await p.request().query(`
      DELETE dbo.Sys_Session WHERE LoginName LIKE 'zz[_]t[_]auth%';
      DELETE dbo.Sys_UserRole WHERE LoginName LIKE 'zz[_]t[_]auth%';
      DELETE dbo.Sys_User WHERE LoginName LIKE 'zz[_]t[_]auth%';
      DELETE dbo.Sys_LoginLog WHERE LoginName LIKE 'zz[_]t[_]%';`);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
