/* สร้างรายการแจ้งเตือน แล้วส่งอีเมล / LINE / webhook ถ้าตั้งค่าไว้
   รัน: node tools/notify-send.js     (จากโฟลเดอร์ Api, ใช้ DB_SERVER / DB_NAME เดียวกับ server) */
const { pool } = require('../db');
const { configured, deliver } = require('./outbound');

async function main() {
  const p = await pool();
  const ready = (await p.request().query(`
    SELECT Sp = OBJECT_ID('dbo.sp_Sys_RefreshNotify'), T = OBJECT_ID('dbo.Sys_Notify')`)).recordset[0];
  if (!ready.Sp || !ready.T) { console.log('ยังไม่ได้ติดตั้ง Notify.sql'); process.exit(0); }
  await p.request().execute('dbo.sp_Sys_RefreshNotify');
  const rows = (await p.request().query(`
    SELECT n.NotifyID, n.Title, n.Body, n.Href, u.Email, u.LoginName
    FROM dbo.Sys_Notify n
    JOIN dbo.Sys_User u ON u.LoginName = n.LoginName
    WHERE n.MailedAt IS NULL AND n.ReadAt IS NULL
    ORDER BY u.LoginName, n.NotifyID`)).recordset;
  if (!rows.length) { console.log('ไม่มีแจ้งเตือนค้างส่ง'); return; }
  if (!configured()) {
    console.log(`มี ${rows.length} รายการในระบบ ยังไม่ส่งออกเพราะไม่ได้ตั้ง SMTP_HOST, NOTIFY_WEBHOOK หรือ LINE_TOKEN`);
    return;
  }
  const by = new Map();
  for (const r of rows) {
    const key = r.Email || '';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(r);
  }
  for (const [email, list] of by) {
    const text = list.map(r => `• ${r.Title}${r.Body ? ' — ' + r.Body : ''}`).join('\n');
    try {
      const sent = await deliver({ to: email || null, subject: `ระบบขาย มี ${list.length} เรื่องรอดำเนินการ`, text });
      if (!sent.length) continue;
      const ids = list.map(r => r.NotifyID).join(',');
      await p.request().query(`UPDATE dbo.Sys_Notify SET MailedAt = SYSDATETIME() WHERE NotifyID IN (${ids})`);
      console.log('ส่งแล้ว', email || '(ไม่มีอีเมล)', sent.join('+'), list.length);
    } catch (e) {
      console.error('ส่งไม่สำเร็จ', email, e.message);
    }
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
