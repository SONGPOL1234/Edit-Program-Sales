/* ตัวช่วยที่ทุก route ใช้ร่วมกัน */
const { sql, pool } = require('../db');

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/* ข้อผิดพลาดจากข้อมูลที่ผู้ใช้ส่งมา : server.js ตอบ 400 พร้อมข้อความนี้ */
class BadRequest extends Error {}
const bad = msg => { throw new BadRequest(msg); };

/* ผู้ใช้งาน : ชื่อที่แสดงของผู้ที่เข้าระบบ (routes/auth.js ตั้ง req.user) ไม่เชื่อชื่อที่หน้าจอส่งมา */
const userOf = req => (req.user && req.user.name) || null;

const str = (v, max) => { v = v == null ? '' : String(v).trim(); return v ? v.slice(0, max) : null; };
const date = (v, name) => { v = str(v, 10); if (v && !ISO.test(v)) bad(`${name} ไม่ถูกต้อง`); return v; };
const num = (v, name, min = -1e15, max = 1e15) => {
  if (v === '' || v == null) return null;
  const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) bad(`${name} ไม่ถูกต้อง`); return n;
};

/* รันใน transaction เดียว ถ้าผิดพลาด rollback ทั้งหมด */
async function inTran(fn) {
  const tx = new sql.Transaction(await pool());
  await tx.begin();
  try { const r = await fn(tx); await tx.commit(); return r; }
  catch (e) { try { await tx.rollback(); } catch (_) { /* proc rollback ไปแล้ว */ } throw e; }
}

const wrap = fn => (req, res, next) => fn(req, res).catch(next);

module.exports = { ISO, BadRequest, bad, userOf, str, date, num, inTran, wrap };
