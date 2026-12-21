/* ค่าของผู้ที่เข้าระบบเอง (Usability_Common.sql ขั้น 68)
   GET  /api/me/views?page=/finance/bank.html     ตัวกรองที่บันทึกไว้ของหน้านั้น (ทุกรายการในหน้า)
   POST /api/me/views          { page, list, name, query }  บันทึก (ชื่อซ้ำ = แทนที่)
   POST /api/me/views-remove   { id }
   GET  /api/me/pref           ค่าที่ตั้งเอง  POST /api/me/pref { key, value }  (เฉพาะคีย์ที่อนุญาต)
   ทุกอย่างผูกกับ LoginName ของผู้ที่เข้าระบบ ไม่เห็นของคนอื่น */
const express = require('express');
const { sql, pool } = require('../db');
const { wrap, str, num, bad } = require('./util');

const router = express.Router();
/* brief.mail : รับสรุปเช้าทางอีเมลของตัวเอง (tools/morning-brief.js)  ค่าเริ่มต้น = ไม่รับ */
const PREFS = { 'brief.mail': v => (v === true || v === '1' || v === 1 ? '1' : '0') };
const login = req => (req.user && req.user.login) || bad('ต้องเข้าระบบ');
const ready = async () => (await (await pool()).request().query(`SELECT n = CASE WHEN OBJECT_ID('dbo.Sys_SavedView') IS NULL THEN 0 ELSE 1 END`)).recordset[0].n === 1;
const pageOf = v => { const p = str(v, 200); if (!p || !/^\/[\w\-./%]*$/.test(p)) bad('หน้าไม่ถูกต้อง'); return p; };
/* เก็บเฉพาะคีย์ตัวกรองของ ListView */
function cleanQuery(v) {
  const q = new URLSearchParams(String(v || '').replace(/^\?/, ''));
  const out = new URLSearchParams();
  for (const [k, val] of q) if (/^(q|from|to|chip|quick|s\.[\w-]{1,30})$/.test(k) && val.length <= 200) out.append(k, val);
  const s = out.toString();
  if (s.length > 1000) bad('ตัวกรองยาวเกินไป');
  return s;
}

router.get('/views', wrap(async (req, res) => {
  if (!(await ready())) return res.json({ rows: [] });
  const r = await (await pool()).request().input('L', sql.NVarChar(128), login(req)).input('P', sql.NVarChar(200), pageOf(req.query.page)).query(`
    SELECT ViewId, ListKey, Name, Query FROM dbo.Sys_SavedView WHERE LoginName = @L AND Page = @P ORDER BY ListKey, Name`);
  res.json({ rows: r.recordset.map(x => ({ id: x.ViewId, list: x.ListKey, name: x.Name, query: x.Query })) });
}));
router.post('/views', wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 60) || bad('กรุณาตั้งชื่อ');
  const list = str(b.list, 60) || bad('ไม่ระบุรายการ');
  const query = cleanQuery(b.query);
  if (!query) bad('ยังไม่ได้เลือกตัวกรอง');
  const r = await (await pool()).request().input('L', sql.NVarChar(128), login(req)).input('P', sql.NVarChar(200), pageOf(b.page))
    .input('K', sql.NVarChar(60), list).input('N', sql.NVarChar(60), name).input('Q', sql.NVarChar(1000), query).query(`
    IF (SELECT COUNT(*) FROM dbo.Sys_SavedView WHERE LoginName = @L) >= 200 AND NOT EXISTS (SELECT 1 FROM dbo.Sys_SavedView WHERE LoginName = @L AND Page = @P AND ListKey = @K AND Name = @N)
        THROW 50952, N'บันทึกตัวกรองได้ไม่เกิน 200 รายการ ลบอันที่ไม่ใช้ก่อน', 1;
    MERGE dbo.Sys_SavedView AS t USING (SELECT @L L, @P P, @K K, @N N) s ON t.LoginName = s.L AND t.Page = s.P AND t.ListKey = s.K AND t.Name = s.N
    WHEN MATCHED THEN UPDATE SET Query = @Q, CreatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (LoginName, Page, ListKey, Name, Query) VALUES (@L, @P, @K, @N, @Q);
    SELECT id = ViewId FROM dbo.Sys_SavedView WHERE LoginName = @L AND Page = @P AND ListKey = @K AND Name = @N;`);
  res.json({ ok: true, id: r.recordset[0].id, query });
}));
router.post('/views-remove', wrap(async (req, res) => {
  const id = num(req.body && req.body.id, 'ตัวกรอง', 1) || bad('ไม่ระบุตัวกรอง');
  await (await pool()).request().input('L', sql.NVarChar(128), login(req)).input('I', sql.Int, id)
    .query('DELETE dbo.Sys_SavedView WHERE ViewId = @I AND LoginName = @L');
  res.json({ ok: true });
}));

router.get('/pref', wrap(async (req, res) => {
  if (!(await ready())) return res.json({ ready: false, prefs: {} });
  const r = await (await pool()).request().input('L', sql.NVarChar(128), login(req)).query(`
    SELECT PrefKey, Value FROM dbo.Sys_UserPref WHERE LoginName = @L;
    SELECT Email FROM dbo.Sys_User WHERE LoginName = @L;`);
  const prefs = Object.fromEntries(Object.keys(PREFS).map(k => [k, null]));
  for (const x of r.recordsets[0]) if (PREFS[x.PrefKey]) prefs[x.PrefKey] = x.Value;
  res.json({ ready: true, prefs, email: ((r.recordsets[1][0] || {}).Email || null) });
}));
router.post('/pref', wrap(async (req, res) => {
  const b = req.body || {}, key = str(b.key, 40);
  if (!PREFS[key]) bad('ค่านี้ตั้งไม่ได้');
  const value = PREFS[key](b.value);
  await (await pool()).request().input('L', sql.NVarChar(128), login(req)).input('K', sql.VarChar(40), key).input('V', sql.NVarChar(400), value).query(`
    MERGE dbo.Sys_UserPref AS t USING (SELECT @L L, @K K) s ON t.LoginName = s.L AND t.PrefKey = s.K
    WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (LoginName, PrefKey, Value) VALUES (@L, @K, @V);`);
  res.json({ ok: true, key, value });
}));

module.exports = { router };
