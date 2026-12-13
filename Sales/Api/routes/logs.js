/* Observability : ดึง log ย้อนหลังจาก logs/server.log และสรุป error rate
   แทนการเปิดไฟล์เอง  ผู้ใช้งาน : ผู้จัดการ / ADMIN */
const fs = require('fs');
const path = require('path');
const express = require('express');
const { num, wrap } = require('./util');

const router = express.Router();
const STARTED = new Date().toISOString();
const LOGFILE = path.join(__dirname, '..', 'logs', 'server.log');
const MAX_BYTES = 2 * 1024 * 1024;
const WINDOW_MIN = Math.max(1, +process.env.LOG_ALERT_WINDOW_MIN || 15);
const ALERT_MIN = Math.max(1, +process.env.LOG_ALERT_MIN || 5);

/* อ่านส่วนท้ายของไฟล์ ไม่เกิน maxBytes ไบต์ */
function tail(maxBytes) {
  let fd;
  try {
    fd = fs.openSync(LOGFILE, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, maxBytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    let s = buf.toString('utf8');
    if (size > len) { const nl = s.indexOf('\n'); if (nl >= 0) s = s.slice(nl + 1); }
    return s;
  } catch (_) {
    if (fd != null) { try { fs.closeSync(fd); } catch (_) { /* ปิดแล้ว */ } }
    return '';
  }
}

function parseLine(raw) {
  const t = raw.trim();
  if (!t) return null;
  if (t[0] === '{') {
    try {
      const o = JSON.parse(t);
      return {
        at: o.ts || '', level: o.level || 'info', ref: o.ref || '', requestId: o.requestId || '',
        method: o.method || '', path: o.path || '', error: o.error || '', msg: o.msg || '', raw: t,
      };
    } catch (_) { /* เผื่อเป็นข้อความที่ไม่ได้เป็น JSON จริง */ }
  }
  const at = t.slice(0, 24).trim();
  const level = /error|ข้อผิดพลาด|Error/i.test(t) ? 'error' : 'info';
  return { at, level, ref: '', requestId: '', method: '', path: '', error: '', msg: t, raw: t };
}

/* เส้นทางเก่า (Deprecation / Sunset) ที่ถูกเรียกตั้งแต่เปิดเซิร์ฟเวอร์ */
router.get('/deprecated', wrap(async (req, res) => {
  const { usage, SUNSET } = require('./deprecate');
  res.json({ ok: true, sunset: SUNSET, since: STARTED, rows: usage() });
}));

router.get('/stats', wrap(async (req, res) => {
  const windowMin = Math.max(1, num(req.query.window, 'ช่วงเวลา', 1, 1440) || WINDOW_MIN);
  const min = Math.max(1, num(req.query.min, 'เกณฑ์', 1, 100000) || ALERT_MIN);
  const now = Date.now();
  const since = now - windowMin * 60 * 1000;
  const prevSince = since - windowMin * 60 * 1000;
  let errors = 0, prevErrors = 0, warnings = 0;
  for (const raw of tail(MAX_BYTES).split('\n')) {
    const line = parseLine(raw);
    if (!line) continue;
    const at = Date.parse(line.at);
    if (Number.isFinite(at)) {
      if (at >= since) {
        if (line.level === 'error') errors++;
        else if (line.level === 'warn') warnings++;
      } else if (at >= prevSince && line.level === 'error') prevErrors++;
    }
  }
  const alert = errors >= min && (prevErrors === 0 || errors >= prevErrors * 2);
  res.json({ ok: true, windowMin, min, errors, warnings, prevErrors, alert });
}));

router.get('/', wrap(async (req, res) => {
  const level = ['error', 'warn', 'info'].includes(req.query.level) ? req.query.level : null;
  const q = String(req.query.q || '').trim().toLowerCase();
  const minutes = Math.max(0, num(req.query.minutes, 'นาที', 0, 100000) || 0);
  const limit = Math.min(1000, Math.max(1, num(req.query.limit, 'จำนวน', 1, 1000) || 300));
  const since = minutes ? Date.now() - minutes * 60 * 1000 : 0;

  const rows = [];
  for (const raw of tail(MAX_BYTES).split('\n')) {
    const line = parseLine(raw);
    if (!line) continue;
    if (level && line.level !== level) continue;
    if (q && !(line.msg + ' ' + line.error + ' ' + line.ref + ' ' + line.requestId + ' ' + line.path).toLowerCase().includes(q)) continue;
    if (since) { const at = Date.parse(line.at); if (Number.isFinite(at) && at < since) continue; }
    rows.push(line);
  }
  rows.reverse(); // ใหม่สุดก่อน
  res.json({ ok: true, file: LOGFILE, rows: rows.slice(0, limit) });
}));

module.exports = { router };