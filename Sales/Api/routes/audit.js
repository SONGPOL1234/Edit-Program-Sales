/* บันทึก POST ที่สำเร็จลง Sys_AuditLog
   ค่าที่เก็บคือสิ่งที่ผู้ใช้ส่ง (รหัสผ่านถูกปิด) ไม่ใช่ภาพก่อนแก้ของทุกฟิลด์
   ถ้า handler ตั้ง res.locals.auditBefore ไว้ จะถูกเก็บคู่กับค่าที่ส่ง */
const { sql, pool } = require('../db');
const { str, date, num, wrap } = require('./util');
const log = require('./log');

const SECRET = /password|token|secret|authorization|cookie/i;

function redact(v, depth) {
  if (depth > 5) return null;
  if (Buffer.isBuffer(v)) return `[binary ${v.length}]`;
  if (Array.isArray(v)) return v.slice(0, 40).map(x => redact(x, depth + 1));
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).slice(0, 40)) o[k] = SECRET.test(k) ? '***' : redact(v[k], depth + 1);
    return o;
  }
  if (typeof v === 'string' && v.length > 500) return v.slice(0, 500) + '…';
  return v == null ? null : v;
}

function docOf(req) {
  const b = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {};
  const q = req.query || {};
  const v = b.no || b.cid || b.customerNo || b.login || b.id || q.no || q.cid || q.id;
  return v == null || v === '' ? null : String(v).slice(0, 80);
}

function capture(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  res.on('finish', () => {
    /* originalUrl ไม่ใช่ req.path : ใน Express 5 path ของ middleware ตัวนี้ไม่ขึ้นต้นด้วย /api */
    const full = (req.originalUrl || req.url || '').split('?')[0];
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    if (!full.startsWith('/api/')) return;
    const user = req.user;
    let login = user && user.login;
    if (!login && full === '/api/auth/login' && req.body && req.body.login) login = String(req.body.login).slice(0, 128);
    const action = full.split('/').filter(Boolean).pop() || full;
    const detail = JSON.stringify({
      before: res.locals.auditBefore || null,
      after: redact(Buffer.isBuffer(req.body) ? { binary: req.body.length } : (req.body || {})),
    });
    pool().then(p => p.request()
      .input('L', sql.NVarChar(128), login || null)
      .input('N', sql.NVarChar(100), (user && user.name) || null)
      .input('M', sql.VarChar(8), req.method)
      .input('P', sql.NVarChar(300), full.slice(0, 300))
      .input('D', sql.NVarChar(80), docOf(req))
      .input('A', sql.NVarChar(80), action.slice(0, 80))
      .input('S', sql.Int, res.statusCode)
      .input('J', sql.NVarChar(sql.MAX), detail)
      .input('I', sql.VarChar(45), String(req.ip || '').slice(0, 45))
      .query(`IF OBJECT_ID('dbo.Sys_AuditLog') IS NULL RETURN;
              INSERT dbo.Sys_AuditLog (LoginName, DisplayName, Method, Path, DocRef, Action, StatusCode, Detail, Ip)
              VALUES (@L, @N, @M, @P, @D, @A, @S, @J, @I)`))
      .catch(e => log.line('audit', e.message));
  });
  next();
}

const express = require('express');
const router = express.Router();
router.get('/', wrap(async (req, res) => {
  const q = str(req.query.q, 80);
  const who = str(req.query.who, 128);
  const from = date(req.query.from, 'ตั้งแต่วันที่');
  const to = date(req.query.to, 'ถึงวันที่');
  const top = Math.min(500, Math.max(1, num(req.query.top, 'จำนวน', 1, 500) || 200));
  try {
    const r = await (await pool()).request()
      .input('Q', sql.NVarChar(80), q ? '%' + q.replace(/[%_[\]]/g, '') + '%' : null)
      .input('Who', sql.NVarChar(128), who)
      .input('From', sql.Date, from)
      .input('To', sql.Date, to)
      .input('Top', sql.Int, top)
      .query(`
        IF OBJECT_ID('dbo.Sys_AuditLog') IS NULL BEGIN SELECT ready = 0; RETURN; END
        SELECT ready = 1;
        SELECT TOP (@Top) AuditID, At = CONVERT(CHAR(19), At, 120), LoginName, DisplayName, Method, Path, DocRef, Action, StatusCode, Detail, Ip
        FROM dbo.Sys_AuditLog
        WHERE (@Q IS NULL OR DocRef LIKE @Q OR Path LIKE @Q OR DisplayName LIKE @Q OR LoginName LIKE @Q OR Action LIKE @Q)
          AND (@Who IS NULL OR LoginName = @Who)
          AND (@From IS NULL OR At >= @From)
          AND (@To IS NULL OR At < DATEADD(DAY, 1, @To))
        ORDER BY AuditID DESC`);
    if (!r.recordsets[0][0].ready) { res.json({ ok: true, ready: false, rows: [] }); return; }
    res.json({
      ok: true, ready: true,
      rows: r.recordsets[1].map(x => ({
        id: x.AuditID, at: x.At, login: x.LoginName || '', name: x.DisplayName || '', method: x.Method,
        path: x.Path, doc: x.DocRef || '', action: x.Action || '', status: x.StatusCode, detail: x.Detail || '', ip: x.Ip || '',
      })),
    });
  } catch (e) {
    log.line('audit-read', e.message);
    res.json({ ok: true, ready: false, rows: [] });
  }
}));

module.exports = { capture, router };
