/* ผู้รับแจ้งเตือนระดับผู้บริหาร (Sales Manager / GM / MD) ที่มีอีเมลและยังใช้งานอยู่
   และการสมัครรับรายงานตามบทบาท ผ่าน dbo.Sys_ReportSubscription (Database/Report_Subscription.sql)
   - managers() : ผู้บริหารตามเดิม
   - reportSubscribers(reportCode) : บทบาทที่สมัครรับรายงานนั้น ถ้ายังไม่ตั้งค่าใช้ผู้บริหารแทน */
const { sql, pool } = require('../db');

const DEFAULT_MANAGERS = ['SALES_MGR', 'GM', 'MD'];

async function usersByRoles(roleCodes) {
  const list = (roleCodes || []).map(x => `'${String(x).replace(/'/g, "''")}'`).join(',') || `''`;
  return (await (await pool()).request().query(`
    SELECT DISTINCT u.Email, u.DisplayName
    FROM dbo.Sys_User u
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1
    WHERE u.IsActive = 1 AND u.Email IS NOT NULL AND NULLIF(u.Email, N'') IS NOT NULL
      AND r.RoleCode IN (${list})`)).recordset;
}

async function managers() {
  return usersByRoles(DEFAULT_MANAGERS);
}

/* อีเมลของผู้ที่สมัครรับรายงาน reportCode ตามบทบาทที่ตั้งไว้ใน Sys_ReportSubscription
   ถ้ายังไม่มีตาราง หรือรายงานนี้ยังไม่เคยถูกตั้งค่า -> ใช้ผู้บริหารตามเดิม */
async function reportSubscribers(reportCode) {
  const p = await pool();
  const has = (await p.request().query(`SELECT T = OBJECT_ID('dbo.Sys_ReportSubscription')`)).recordset[0];
  if (has.T) {
    const exists = (await p.request().input('R', sql.NVarChar(20), reportCode)
      .query(`SELECT 1 x FROM dbo.Sys_ReportSubscription WHERE ReportCode = @R`)).recordset.length > 0;
    if (exists) {
      return (await p.request().input('R', sql.NVarChar(20), reportCode).query(`
        SELECT DISTINCT u.Email, u.DisplayName
        FROM dbo.Sys_ReportSubscription s
        JOIN dbo.Sys_UserRole r ON r.RoleCode = s.RoleCode AND r.IsActive = 1
        JOIN dbo.Sys_User u ON u.LoginName = r.LoginName
        WHERE s.ReportCode = @R AND s.IsActive = 1
          AND u.IsActive = 1 AND u.Email IS NOT NULL AND NULLIF(u.Email, N'') IS NOT NULL`)).recordset;
    }
  }
  return managers();
}

module.exports = { managers, reportSubscribers };