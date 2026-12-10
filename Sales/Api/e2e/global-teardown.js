/* ล้างผู้ใช้ทดสอบ E2E ที่ global-setup สร้างไว้ */
const { sql, pool } = require('../db');
const u = require('./test-user');

module.exports = async () => {
  const p = await pool();
  const q = (text) => p.request().input('L', sql.NVarChar(128), u.login).query(text);
  await q('DELETE dbo.Sys_Session WHERE LoginName = @L');
  await q('DELETE dbo.Sys_UserRole WHERE LoginName = @L');
  await q('DELETE dbo.Sys_User WHERE LoginName = @L');
  await q('DELETE dbo.Sys_LoginLog WHERE LoginName = @L');
  await p.close();
};