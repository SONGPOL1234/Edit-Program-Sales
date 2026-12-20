/* ใบแจ้งยอดลูกค้าอัตโนมัติ (งาน Sales - Statement ทุกวัน 08:30)
   ทำงานเฉพาะเมื่อ Ac_Setting.StatementMailOn = 1 และวันนี้ = StatementDay
   ส่งให้ลูกค้าที่เปิดรับ (Ac_StatementMail.IsOn = 1) ที่มียอดค้าง และยังไม่ได้ส่งอัตโนมัติในเดือนนี้ : เข้าคิว Sys_Outbox ให้ outbox-worker ส่ง
   ทดลองดูรายชื่อโดยไม่ส่ง : node tools/statement-mail.js --dry   บังคับรันแม้ไม่ตรงวัน : --force */
const { pool } = require('../db');
const tools = require('../modules/finance/tools');

async function main() {
  const dry = process.argv.includes('--dry'), force = process.argv.includes('--force');
  const s = await tools.setting(null);
  if (!s.statementMailOn) { console.log('ปิดส่งใบแจ้งยอดอัตโนมัติอยู่ (เปิดได้ที่หน้า บัญชี > ค่าตั้งบัญชี)'); return; }
  if (!force && new Date().getDate() !== s.statementDay) { console.log('ยังไม่ถึงวันส่ง (วันที่ ' + s.statementDay + ' ของเดือน)'); return; }
  const rows = (await (await pool()).request().query(`
    SELECT m.CustomerNo, m.Email FROM dbo.Ac_StatementMail m
    WHERE m.IsOn = 1 AND EXISTS (SELECT 1 FROM dbo.v_Ac_OpenInvoice o WHERE o.CustomerID = m.CustomerNo)
      AND NOT EXISTS (SELECT 1 FROM dbo.Ac_StatementLog l WHERE l.CustomerNo = m.CustomerNo AND l.Auto = 1
                      AND l.SentAt >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))`)).recordset;
  let n = 0;
  for (const r of rows) {
    if (dry) { console.log('จะส่ง', r.CustomerNo, r.Email); continue; }
    try { await tools.sendStatement(r.CustomerNo, r.Email, 'ระบบ (อัตโนมัติ)', true); n++; }
    catch (e) { console.error('ส่งไม่ได้', r.CustomerNo, e.message); }
  }
  console.log((dry ? 'รายชื่อ ' + rows.length : 'เข้าคิวแล้ว ' + n + ' / ' + rows.length) + ' ราย');
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
