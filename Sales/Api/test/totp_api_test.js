require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบยืนยันตัวตน 2 ขั้นตอน (TOTP) กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน และติดตั้ง TwoFactor_Auth.sql แล้ว)
   สร้างผู้ใช้ zz_t_totp* แล้วลบทิ้งตอนจบ  ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm run test:totp */
const crypto = require('crypto');
const { sql, pool } = require('../db');
const { hashPassword } = require('../routes/auth');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

/* TOTP อิสระ (RFC 6238 / SHA1 / 30s / 6 หลัก) ใช้คำนวณรหัสที่ "ควรถูก" แยกจากฝั่งเซิร์ฟเวอร์ */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32dec(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, t) {
  const counter = Math.floor(t / 30);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac('sha1', b32dec(secret)).update(msg).digest();
  const o = h[h.length - 1] & 0x0f;
  return String((((h[o] & 0x7f) << 24 | (h[o + 1] & 0xff) << 16 | (h[o + 2] & 0xff) << 8 | (h[o + 3] & 0xff)) % 1000000)).padStart(6, '0');
}

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
async function raw(p, { body, cookie, headers = {} } = {}) {
  const h = Object.assign({ 'X-No-Auth': '1' }, headers);
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text();
  let j = {}; try { j = JSON.parse(txt); } catch (_) { /* หน้า HTML */ }
  const sid = (r.headers.getSetCookie() || []).map(s => s.split(';')[0]).find(s => s.startsWith('sid='));
  return { status: r.status, body: j, sid };
}
const admin = (p, body) => fetch(BASE + p, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

(async () => {
  const pw = 'NewPass2026z';
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // 20 ไบต์ base32 คงที่
  const U = 'zz_t_totp';
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ`); process.exit(2); }
  try {
    console.log('ผู้ดูแลสร้างผู้ใช้');
    let r = await admin('/api/auth/users', { isNew: true, login: U, name: 'TOTP ทดสอบ', roles: ['STAFF'] });
    ok(r.status === 200 && r.body.tempPassword, 'สร้างผู้ใช้ ได้รหัสชั่วคราว', r.body);

    console.log('ตั้ง 2FA ให้ผู้ใช้โดยตรง (เปิดใช้ + รหัสรู้ค่า)');
    await p.request().input('L', sql.NVarChar(128), U).input('H', sql.VarChar(200), hashPassword(pw))
      .input('S', sql.VarChar(64), secret)
      .query(`UPDATE dbo.Sys_User SET PasswordHash = @H, MustChange = 0, TotpSecret = @S, TotpEnabled = 1 WHERE LoginName = @L`);

    console.log('เข้าระบบต้องใช้ OTP');
    r = await raw('/api/auth/login', { body: { login: U, password: 'wrong-pass1' } });
    ok(r.status === 401 && !r.sid, 'รหัสผิดเข้าไม่ได้', r.body);
    r = await raw('/api/auth/login', { body: { login: U, password: pw } });
    ok(r.status === 200 && r.body.totpRequired === true && /^[0-9a-f]{32}$/.test(r.body.nonce || '') && !r.sid, 'รหัสถูก → ขอรหัส OTP (ยังไม่มี session)', r.body);
    const nonce = r.body.nonce;
    const code = totp(secret, Math.floor(Date.now() / 1000));
    const wrong = String((parseInt(code, 10) + 1) % 1000000).padStart(6, '0');
    r = await raw('/api/auth/totp/verify', { body: { nonce, code: wrong } });
    ok(r.status === 400 && !r.sid, 'รหัส OTP ผิดถูกปฏิเสธ', r.body);
    r = await raw('/api/auth/totp/verify', { body: { nonce, code } });
    ok(r.status === 200 && r.sid && r.body.user && r.body.user.name === 'TOTP ทดสอบ', 'รหัส OTP ถูก → ได้ session', r.body.user);
    r = await raw('/api/auth/totp/verify', { body: { nonce, code } });
    ok(r.status === 400, 'ใช้ nonce เดิมซ้ำไม่ได้', r.body);

    console.log('ปิด 2FA ด้วยตัวเองไม่ได้ถ้ารหัสผ่านผิด');
    r = await raw('/api/auth/totp/disable', { body: { password: 'nope12345' } });
    ok(r.status === 401, 'ยังไม่เข้าระบบ เรียกปิด 2FA ไม่ได้', r.status);

    console.log('ผู้ดูแลรีเซ็ต 2FA (แอปหาย)');
    r = await admin('/api/auth/totp/clear', { login: U });
    ok(r.status === 200, 'ผู้ดูแลปิด 2FA ให้', r.body);
    r = await raw('/api/auth/login', { body: { login: U, password: pw } });
    ok(r.status === 200 && r.sid && !r.body.totpRequired, 'หลังรีเซ็ต เข้าด้วยรหัสผ่านอย่างเดียวได้', r.body);
    const sid = r.sid;

    console.log('ตั้งค่าเองผ่านหน้า security (setup → enable → disable)');
    r = await raw('/api/auth/totp', { cookie: sid });
    ok(r.status === 200 && r.body.enabled === false, 'สถานะเริ่ม : ยังไม่เปิด', r.body);
    r = await raw('/api/auth/totp/setup', { cookie: sid, body: { password: 'wrong-pass1' } });
    ok(r.status === 400, 'setup ต้องใส่รหัสผ่านปัจจุบันถูก', r.body);
    r = await raw('/api/auth/totp/setup', { cookie: sid, body: { password: pw } });
    ok(r.status === 200 && /^[A-Z2-7]{32}$/.test(r.body.secret || '') && r.body.qr, 'setup ได้ secret + QR', r.body);
    const secret2 = r.body.secret;
    r = await raw('/api/auth/totp/enable', { cookie: sid, body: { code: String((parseInt(totp(secret2, Math.floor(Date.now() / 1000)), 10) + 1) % 1000000).padStart(6, '0') } });
    ok(r.status === 400, 'enable ด้วยรหัส OTP ผิดถูกปฏิเสธ', r.body);
    r = await raw('/api/auth/totp/enable', { cookie: sid, body: { code: totp(secret2, Math.floor(Date.now() / 1000)) } });
    ok(r.status === 200, 'enable ด้วยรหัส OTP ถูก', r.body);
    r = await raw('/api/auth/totp', { cookie: sid });
    ok(r.status === 200 && r.body.enabled === true, 'สถานะ : เปิดใช้แล้ว', r.body);
    r = await raw('/api/auth/totp/disable', { cookie: sid, body: { password: pw } });
    ok(r.status === 200, 'ปิด 2FA ด้วยรหัสผ่าน', r.body);
    r = await raw('/api/auth/totp', { cookie: sid });
    ok(r.status === 200 && r.body.enabled === false, 'สถานะ : ปิดแล้ว', r.body);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    await p.request().query(`
      DELETE dbo.Sys_Session WHERE LoginName LIKE 'zz[_]t[_]totp%';
      DELETE dbo.Sys_TotpChallenge WHERE LoginName LIKE 'zz[_]t[_]totp%';
      DELETE dbo.Sys_UserRole WHERE LoginName LIKE 'zz[_]t[_]totp%';
      DELETE dbo.Sys_User WHERE LoginName LIKE 'zz[_]t[_]totp%';
      DELETE dbo.Sys_LoginLog WHERE LoginName LIKE 'zz[_]t[_]totp%';`);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();