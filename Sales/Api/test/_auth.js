/* ตัวช่วยทดสอบ : เข้าระบบแทนผู้ใช้ทดสอบ แล้วแนบ cookie ให้ทุกคำขอ fetch (ไฟล์ทดสอบเดิมใช้ header X-User ได้ต่อ)
   - ชื่อใน X-User = ผู้ใช้ทดสอบคนละคน (เช่น ผู้อนุมัติแต่ละระดับ) ไม่ใส่ = "ทดสอบระบบ"
   - X-Roles = บทบาทของผู้ใช้ทดสอบ เช่น "SALE" (ค่าเริ่มต้น : ทุกบทบาท)   X-No-Auth = ส่งโดยไม่เข้าระบบ
   - สร้างผู้ใช้ zz_t_* ได้เฉพาะฐาน TestKit (มี dbo.zz_TestKit) และลบของรอบก่อนทิ้งก่อนเริ่ม */
const crypto = require('crypto');
const { sql, pool } = require('../db');
const { hashPassword } = require('../routes/auth');

const ORIGIN = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ALL = 'SALE,SALES_MGR,GM,MD,ACCOUNT,STAFF,ADMIN';
const realFetch = global.fetch;
const PW = 'T' + crypto.randomBytes(9).toString('hex') + '7';
const HASH = hashPassword(PW);
const cookies = new Map();
let ready = null;

async function init() {
  const p = await pool();
  const g = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!g.Kit) throw new Error('สร้างผู้ใช้ทดสอบได้เฉพาะฐาน TestKit');
  await p.request().query(`
    DELETE dbo.Sys_Session WHERE LoginName LIKE 'zz[_]t[_]%';
    DELETE dbo.Sys_UserRole WHERE LoginName LIKE 'zz[_]t[_]%';
    DELETE dbo.Sys_User WHERE LoginName LIKE 'zz[_]t[_]%';`);
}

async function login(name, roles) {
  const key = name + '|' + roles;
  if (cookies.has(key)) return cookies.get(key);
  ready = ready || init();
  await ready;
  const lg = 'zz_t_' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
  const list = roles.split(',');
  const sale = list.includes('SALE')
    ? ((await (await pool()).request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0] || {}).SaleName : null;
  const req = (await pool()).request()
    .input('L', sql.NVarChar(128), lg).input('N', sql.NVarChar(100), name).input('H', sql.VarChar(200), HASH)
    .input('S', sql.NVarChar(100), sale).input('R', sql.NVarChar(400), JSON.stringify(list));
  await req.query(`
    IF NOT EXISTS (SELECT 1 FROM dbo.Sys_User WHERE LoginName = @L)
      INSERT dbo.Sys_User (LoginName, DisplayName, SaleName, PasswordHash, MustChange, CreatedBy) VALUES (@L, @N, @S, @H, 0, N'test');
    INSERT dbo.Sys_UserRole (LoginName, RoleCode, SaleName, IsActive)
    SELECT @L, [value], CASE WHEN [value] = 'SALE' THEN @S END, 1 FROM OPENJSON(@R) j
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Sys_UserRole x WHERE x.LoginName = @L AND x.RoleCode = j.[value]);`);
  const r = await realFetch(ORIGIN + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: lg, password: PW }) });
  if (!r.ok) throw new Error('เข้าระบบผู้ใช้ทดสอบไม่ได้: ' + (await r.text()));
  const c = r.headers.getSetCookie().map(s => s.split(';')[0]).find(s => s.startsWith('sid='));
  cookies.set(key, c);
  return c;
}

global.fetch = async (url, opts = {}) => {
  const h = new Headers(opts.headers || {});
  if (h.has('X-No-Auth') || String(url).endsWith('/api/auth/login')) { h.delete('X-No-Auth'); return realFetch(url, { ...opts, headers: h }); }
  let name = h.get('X-User');
  try { name = name ? decodeURIComponent(name) : 'ทดสอบระบบ'; } catch (_) { /* ใช้ค่าเดิม */ }
  const roles = h.get('X-Roles') || ALL;
  h.set('Cookie', await login(name, roles));
  h.delete('X-User'); h.delete('X-Roles');
  return realFetch(url, { ...opts, headers: h });
};
module.exports = { login, PW };
