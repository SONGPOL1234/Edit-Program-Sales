/* Login และสิทธิ์ตามบทบาท
   - รหัสผ่าน : scrypt (crypto ของ Node) เก็บใน Sys_User.PasswordHash  ฐานไม่เห็นรหัสจริง
   - session : token สุ่ม 32 ไบต์ใน cookie "sid" (HttpOnly, SameSite=Strict) ฐานเก็บเฉพาะ SHA-256 ของ token
     ไม่ใช้งาน 9 ชั่วโมง = หมดอายุ  อายุสูงสุด 7 วัน  ออกจากระบบ / เปลี่ยนรหัส / ผู้ดูแลปิดผู้ใช้ = ยกเลิกทันที
   - บทบาท : SALE, SALES_MGR, GM, MD, ACCOUNT, STAFF, ADMIN (ตาราง Sys_Role)  ADMIN จัดการผู้ใช้ ไม่ได้อนุมัติงานขาย
   - ทุก API ต้องเข้าระบบ ยกเว้น /api/auth/login, /api/health  หน้า HTML ที่ยังไม่เข้าระบบส่งไป /login.html */
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { sql, pool } = require('../db');
const { bad, str, wrap } = require('./util');

const IDLE_H = 9, ABS_D = 7;
const COOKIE = 'sid';
const ROLES = ['SALE', 'SALES_MGR', 'GM', 'MD', 'ACCOUNT', 'STAFF', 'TECH', 'ADMIN'];
const MANAGERS = ['SALES_MGR', 'GM', 'MD'];

/* ---------- รหัสผ่าน ---------- */
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([^$]+)\$([^$]+)$/.exec(String(stored || ''));
  if (!m) return false;
  const want = Buffer.from(m[5], 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(m[4], 'base64'), want.length, { N: +m[1], r: +m[2], p: +m[3] });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
/* hash หลอกสำหรับชื่อที่ไม่มีในระบบ : ใช้เวลาเท่ากัน ไม่บอกว่าชื่อไหนมีอยู่ */
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));
function checkNewPassword(pw, login) {
  pw = String(pw || '');
  if (pw.length < 8) bad('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (pw.length > 200) bad('รหัสผ่านยาวเกินไป');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) bad('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
  if (login && pw.toLowerCase().includes(String(login).toLowerCase())) bad('รหัสผ่านต้องไม่มีชื่อเข้าระบบอยู่ในนั้น');
  return pw;
}
/* รหัสชั่วคราว : อ่านง่าย ไม่มีตัวที่สับสน (0/O, 1/l) */
function tempPassword() {
  const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789';
  const pick = s => s[crypto.randomInt(s.length)];
  return Array.from({ length: 6 }, () => pick(A)).join('') + pick(D) + pick(D) + pick(D);
}

/* ---------- session ---------- */
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const cookieOf = req => {
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,100})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
};
const setCookie = (res, token, req) => res.append('Set-Cookie',
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict${req.secure ? '; Secure' : ''}; Max-Age=${ABS_D * 86400}`);
const clearCookie = res => res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
const ipOf = req => String(req.ip || req.socket.remoteAddress || '').slice(0, 45);

/* แคชผลตรวจ session 30 วินาที ลดการถามฐานทุกคำขอ (ยกเลิกแล้วมีผลไม่เกิน 30 วินาที ยกเว้นในเครื่องนี้ที่ลบแคชทันที) */
const cache = new Map();
const CACHE_MS = 30000;
const forget = login => { for (const [k, v] of cache) if (!login || v.user.login === login) cache.delete(k); };

async function loadSession(token) {
  const h = sha(token);
  const c = cache.get(h);
  if (c && c.until > Date.now()) return c.user;
  const r = await (await pool()).request().input('H', sql.Char(64), h).query(`
    SET NOCOUNT ON;
    DECLARE @now DATETIME2(0) = SYSDATETIME();
    UPDATE s SET LastSeenAt = @now, ExpiresAt = CASE WHEN DATEADD(HOUR, ${IDLE_H}, @now) < s.AbsoluteAt THEN DATEADD(HOUR, ${IDLE_H}, @now) ELSE s.AbsoluteAt END
    FROM dbo.Sys_Session s
    WHERE s.TokenHash = @H AND s.RevokedAt IS NULL AND s.ExpiresAt > @now AND s.AbsoluteAt > @now
      AND DATEDIFF(SECOND, s.LastSeenAt, @now) >= 60;
    SELECT u.LoginName, u.DisplayName, u.SaleName, u.MustChange,
           Roles = (SELECT STRING_AGG(r.RoleCode, ',') FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1)
    FROM dbo.Sys_Session s JOIN dbo.Sys_User u ON u.LoginName = s.LoginName
    WHERE s.TokenHash = @H AND s.RevokedAt IS NULL AND s.ExpiresAt > @now AND s.AbsoluteAt > @now AND u.IsActive = 1;`);
  const u = r.recordset[0];
  if (!u) { cache.delete(h); return null; }
  const user = {
    login: u.LoginName, name: u.DisplayName, saleName: u.SaleName || null, mustChange: !!u.MustChange,
    roles: String(u.Roles || '').split(',').filter(Boolean), token: h,
  };
  cache.set(h, { user, until: Date.now() + CACHE_MS });
  return user;
}

const has = (user, ...roles) => !!user && user.roles.some(r => roles.includes(r));

/* ---------- middleware ---------- */
const PUBLIC_API = new Set(['/api/auth/login', '/api/health', '/api/training/eval-public', '/api/training/cert-public']);
const PUBLIC_FILE = /^\/(login\.html|training\/(eval|cert)\.html|portal\/(quote|track|csat|print|home)\.html|shared\/(sales\.css|auth\.js|listview\.js|pcal\.js|quote-money\.js)|m\/(manifest\.webmanifest|icon\.svg|sw\.js)|favicon\.ico)$/;
const isPublicApi = p => PUBLIC_API.has(p) || p.startsWith('/api/portal/');

async function authenticate(req, res, next) {
  try {
    const token = cookieOf(req);
    req.user = token ? await loadSession(token) : null;
    const p = req.path;
    if (p.startsWith('/api/')) {
      if (isPublicApi(p)) return next();
      /* กันคำขอข้ามเว็บ : POST ต้องมาจากหน้าเว็บนี้เอง */
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.get('Origin');
        if (origin && origin.replace(/^https?:\/\//, '') !== req.get('Host')) return res.status(403).json({ ok: false, error: 'คำขอไม่ได้มาจากหน้าเว็บของระบบ' });
      }
      if (!req.user) return res.status(401).json({ ok: false, error: 'กรุณาเข้าระบบ', login: true });
      if (req.user.mustChange && !p.startsWith('/api/auth/')) return res.status(403).json({ ok: false, error: 'ต้องเปลี่ยนรหัสผ่านก่อนใช้งาน', mustChange: true });
      return next();
    }
    if (PUBLIC_FILE.test(p)) return next();
    if (!req.user) {
      if (req.method === 'GET' && (p.endsWith('/') || p.endsWith('.html'))) return res.redirect('/login.html?next=' + encodeURIComponent(req.originalUrl));
      return res.status(401).end();
    }
    if (req.user.mustChange && (p.endsWith('/') || p.endsWith('.html'))) return res.redirect('/login.html?change=1&next=' + encodeURIComponent(req.originalUrl));
    next();
  } catch (e) { next(e); }
}

/* ใช้ในแต่ละ route : need('ACCOUNT', 'SALES_MGR') (ADMIN ผ่านทุกอย่างที่ไม่ใช่การอนุมัติ ใช้ needStrict ถ้าไม่ต้องการ) */
const deny = (res, roles) => res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์ทำรายการนี้ (ต้องเป็น ' + roles.map(r => ROLE_TEXT[r] || r).join(' / ') + ')' });
const need = (...roles) => (req, res, next) => (has(req.user, 'ADMIN', ...roles) ? next() : deny(res, roles));
const needStrict = (...roles) => (req, res, next) => (has(req.user, ...roles) ? next() : deny(res, roles));
/* เฉพาะคำขอ POST ของ router ทั้งชุด */
const needForWrite = (...roles) => (req, res, next) => (req.method === 'GET' || req.method === 'HEAD' ? next() : need(...roles)(req, res, next));
const ROLE_TEXT = { SALE: 'Sale', SALES_MGR: 'ผู้จัดการฝ่ายขาย', GM: 'GM', MD: 'MD', ACCOUNT: 'บัญชี', STAFF: 'เจ้าหน้าที่', TECH: 'ช่างซ่อม', ADMIN: 'ผู้ดูแลระบบ' };

/* ---------- API /api/auth ---------- */
const router = express.Router();
const loginName = v => {
  const s = String(v || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/.test(s)) bad('ชื่อเข้าระบบใช้ a-z 0-9 . _ - ยาว 3 ถึง 50 ตัว');
  return s;
};

/* กัน brute-force ชั้นแอป : นับเฉพาะความล้มเหลวต่อ IP (สอดคล้องกับ lockout รายบัญชีที่ฐาน ผิด 5 ครั้ง = ล็อก 15 นาที) */
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => res.status(429).json({ ok: false, error: 'พยายามเข้าระบบมากเกินไป กรุณาลองใหม่ในภายหลัง' }),
});

router.post('/login', loginLimit, wrap(async (req, res) => {
  const b = req.body || {};
  const login = String(b.login || '').trim().toLowerCase().slice(0, 128);
  const pw = String(b.password || '');
  if (!login || !pw) bad('กรุณาใส่ชื่อเข้าระบบและรหัสผ่าน');
  const p = await pool();
  const u = (await p.request().input('L', sql.NVarChar(128), login).query(`
    SELECT LoginName, PasswordHash, IsActive, Locked = CASE WHEN LockedUntil > SYSDATETIME() THEN DATEDIFF(MINUTE, SYSDATETIME(), LockedUntil) + 1 END
    FROM dbo.Sys_User WHERE LoginName = @L`)).recordset[0];
  const good = verifyPassword(pw, u ? u.PasswordHash : DUMMY_HASH) && !!u;
  const attempt = (ok, reason) => p.request().input('LoginName', sql.NVarChar(128), login).input('Ok', sql.Bit, ok)
    .input('Reason', sql.NVarChar(100), reason).input('Ip', sql.VarChar(45), ipOf(req)).execute('dbo.sp_Sys_LoginAttempt');
  if (u && u.Locked) { await attempt(0, 'LOCKED'); res.status(401).json({ ok: false, error: `บัญชีถูกล็อกชั่วคราว ลองใหม่ใน ${u.Locked} นาที` }); return; }
  if (!good || !u.IsActive) {
    await attempt(0, !u ? 'NO_USER' : !u.IsActive ? 'INACTIVE' : 'BAD_PASSWORD');
    res.status(401).json({ ok: false, error: 'ชื่อเข้าระบบหรือรหัสผ่านไม่ถูกต้อง (ผิด 5 ครั้งติดกัน บัญชีจะถูกล็อก 15 นาที)' });
    return;
  }
  await attempt(1, null);
  const token = crypto.randomBytes(32).toString('base64url');
  await p.request().input('H', sql.Char(64), sha(token)).input('L', sql.NVarChar(128), u.LoginName)
    .input('Ip', sql.VarChar(45), ipOf(req)).input('Ua', sql.NVarChar(200), String(req.get('User-Agent') || '').slice(0, 200))
    .query(`INSERT dbo.Sys_Session (TokenHash, LoginName, ExpiresAt, AbsoluteAt, Ip, UserAgent)
            VALUES (@H, @L, DATEADD(HOUR, ${IDLE_H}, SYSDATETIME()), DATEADD(DAY, ${ABS_D}, SYSDATETIME()), @Ip, @Ua)`);
  setCookie(res, token, req);
  const me = await loadSession(token);
  res.json({ ok: true, user: publicUser(me) });
}));

const publicUser = u => u && ({ login: u.login, name: u.name, saleName: u.saleName, roles: u.roles, mustChange: u.mustChange,
  canSeeAll: has(u, ...MANAGERS, 'ACCOUNT', 'ADMIN') || !has(u, 'SALE') });

router.get('/me', (req, res) => res.json({ ok: true, user: publicUser(req.user), roleText: ROLE_TEXT }));

router.post('/logout', wrap(async (req, res) => {
  if (req.user) {
    await (await pool()).request().input('H', sql.Char(64), req.user.token)
      .query('UPDATE dbo.Sys_Session SET RevokedAt = SYSDATETIME() WHERE TokenHash = @H AND RevokedAt IS NULL');
    cache.delete(req.user.token);
  }
  clearCookie(res);
  res.json({ ok: true });
}));

router.post('/password', wrap(async (req, res) => {
  const b = req.body || {};
  const p = await pool();
  const u = (await p.request().input('L', sql.NVarChar(128), req.user.login).query('SELECT PasswordHash FROM dbo.Sys_User WHERE LoginName = @L')).recordset[0];
  if (!u || !verifyPassword(String(b.current || ''), u.PasswordHash)) bad('รหัสผ่านปัจจุบันไม่ถูกต้อง');
  const pw = checkNewPassword(b.password, req.user.login);
  if (pw === String(b.current)) bad('รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม');
  await p.request().input('LoginName', sql.NVarChar(128), req.user.login).input('PasswordHash', sql.VarChar(200), hashPassword(pw))
    .input('KeepToken', sql.Char(64), req.user.token).execute('dbo.sp_Sys_SetPassword');
  forget(req.user.login);
  res.json({ ok: true });
}));

/* ---------- จัดการผู้ใช้ (ADMIN) ---------- */
router.get('/users', needStrict('ADMIN'), wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT u.LoginName, u.DisplayName, u.SaleName, u.Email, u.IsActive, u.MustChange,
           Locked = CASE WHEN u.LockedUntil > SYSDATETIME() THEN 1 ELSE 0 END,
           LastLogin = CONVERT(VARCHAR(16), u.LastLoginAt, 120), Created = CONVERT(VARCHAR(10), u.CreatedAt, 120),
           Roles = (SELECT STRING_AGG(r.RoleCode, ',') FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1),
           Sessions = (SELECT COUNT(*) FROM dbo.Sys_Session s WHERE s.LoginName = u.LoginName AND s.RevokedAt IS NULL AND s.ExpiresAt > SYSDATETIME())
    FROM dbo.Sys_User u ORDER BY u.IsActive DESC, u.DisplayName;
    SELECT RoleCode, RoleText FROM dbo.Sys_Role ORDER BY SortNo;
    SELECT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleName;
    SELECT TOP (100) At = CONVERT(VARCHAR(19), At, 120), LoginName, Ok, Reason, Ip FROM dbo.Sys_LoginLog ORDER BY LogID DESC;`);
  const [users, roles, sales, log] = q.recordsets;
  res.json({
    users: users.map(u => ({ login: u.LoginName, name: u.DisplayName, saleName: u.SaleName, email: u.Email, active: !!u.IsActive,
      mustChange: !!u.MustChange, locked: !!u.Locked, lastLogin: u.LastLogin, created: u.Created, roles: String(u.Roles || '').split(',').filter(Boolean), sessions: u.Sessions })),
    roles: roles.map(r => ({ code: r.RoleCode, text: r.RoleText })),
    sales: sales.map(s => s.SaleName),
    log: log.map(l => ({ at: l.At, login: l.LoginName, ok: !!l.Ok, reason: l.Reason, ip: l.Ip })),
  });
}));

/* สร้าง / แก้ผู้ใช้ : reset = true หรือผู้ใช้ใหม่ ได้รหัสชั่วคราวกลับไป (แสดงครั้งเดียว) */
router.post('/users', needStrict('ADMIN'), wrap(async (req, res) => {
  const b = req.body || {};
  const login = loginName(b.login);
  const roles = (Array.isArray(b.roles) ? b.roles : []).filter(r => ROLES.includes(r));
  const p = await pool();
  const exists = (await p.request().input('L', sql.NVarChar(128), login).query('SELECT 1 x FROM dbo.Sys_User WHERE LoginName = @L')).recordset.length > 0;
  if (b.isNew && exists) bad('ชื่อเข้าระบบนี้มีแล้ว');
  const temp = !exists || b.reset ? tempPassword() : null;
  await p.request()
    .input('LoginName', sql.NVarChar(128), login)
    .input('DisplayName', sql.NVarChar(100), str(b.name, 100))
    .input('SaleName', sql.NVarChar(100), str(b.saleName, 100))
    .input('Email', sql.NVarChar(200), str(b.email, 200))
    .input('Roles', sql.NVarChar(400), JSON.stringify(roles))
    .input('IsActive', sql.Bit, b.active === false ? 0 : 1)
    .input('PasswordHash', sql.VarChar(200), temp ? hashPassword(temp) : null)
    .input('ByUser', sql.NVarChar(100), req.user.name)
    .execute('dbo.sp_Sys_SaveUser');
  forget(login);
  res.json({ ok: true, login, tempPassword: temp });
}));

router.post('/users/revoke', needStrict('ADMIN'), wrap(async (req, res) => {
  const login = loginName((req.body || {}).login);
  await (await pool()).request().input('L', sql.NVarChar(128), login)
    .query('UPDATE dbo.Sys_Session SET RevokedAt = SYSDATETIME() WHERE LoginName = @L AND RevokedAt IS NULL');
  forget(login);
  res.json({ ok: true });
}));

module.exports = { router, authenticate, need, needStrict, needForWrite, has, MANAGERS, ROLES, hashPassword, verifyPassword, checkNewPassword, tempPassword, loginName };
