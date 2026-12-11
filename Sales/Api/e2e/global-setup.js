/* สร้างผู้ใช้ทดสอบ E2E บนฐาน TestKit (มี dbo.zz_TestKit) เท่านั้น แล้วทิ้งให้ global-teardown ล้าง */
const { sql, pool } = require('../db');
const { hashPassword } = require('../routes/auth');
const u = require('./test-user');

module.exports = async () => {
  const p = await pool();
  const g = (await p.request().query("SELECT Db = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!g.Kit) throw new Error(`E2E ใช้ได้เฉพาะฐาน TestKit (ฐาน ${g.Db} ไม่มี dbo.zz_TestKit)`);
  const q = (text) => p.request().input('L', sql.NVarChar(128), u.login).query(text);
  await q('DELETE dbo.Sys_Session WHERE LoginName = @L');
  await q('DELETE dbo.Sys_UserRole WHERE LoginName = @L');
  await q('DELETE dbo.Sys_User WHERE LoginName = @L');
  await p.request()
    .input('L', sql.NVarChar(128), u.login)
    .input('N', sql.NVarChar(100), u.name)
    .input('H', sql.VarChar(200), hashPassword(u.password))
    .query("INSERT dbo.Sys_User (LoginName, DisplayName, PasswordHash, MustChange, CreatedBy) VALUES (@L, @N, @H, 0, N'e2e')");
  await p.request()
    .input('L', sql.NVarChar(128), u.login)
    .input('R', sql.NVarChar(20), u.role)
    .query('INSERT dbo.Sys_UserRole (LoginName, RoleCode, IsActive) VALUES (@L, @R, 1)');
};