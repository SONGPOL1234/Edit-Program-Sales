/* ผู้รับแจ้งเตือนระดับผู้บริหาร (Sales Manager / GM / MD) ที่มีอีเมลและยังใช้งานอยู่ */
const { pool } = require('../db');

async function managers() {
  return (await (await pool()).request().query(`
    SELECT DISTINCT u.Email, u.DisplayName
    FROM dbo.Sys_User u
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1
    WHERE u.IsActive = 1 AND u.Email IS NOT NULL AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD')`)).recordset;
}

module.exports = { managers };