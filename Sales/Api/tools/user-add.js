/* สร้างผู้ใช้จากเครื่องเซิร์ฟเวอร์ (ใช้สร้างผู้ดูแลระบบคนแรก หรือเมื่อผู้ดูแลลืมรหัส)
   node tools/user-add.js <login> "<ชื่อที่แสดง>" ADMIN[,SALES_MGR,...] [ชื่อ Sale]
   ได้รหัสผ่านชั่วคราว ผู้ใช้ต้องเปลี่ยนตอนเข้าครั้งแรก  ถ้ามีผู้ใช้นี้แล้ว = รีเซ็ตรหัสและตั้งบทบาทใหม่ */
const { sql, pool } = require('../db');
const { hashPassword, tempPassword, loginName, ROLES } = require('../routes/auth');
(async () => {
  const [login, name, roles = 'ADMIN', saleName] = process.argv.slice(2);
  if (!login || !name) { console.log('ใช้ : node tools/user-add.js <login> "<ชื่อที่แสดง>" ADMIN[,SALES_MGR] [ชื่อ Sale]'); process.exit(1); }
  const list = roles.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const wrong = list.filter(r => !ROLES.includes(r));
  if (wrong.length) { console.log('บทบาทไม่ถูกต้อง: ' + wrong.join(', ') + '  ใช้ได้: ' + ROLES.join(', ')); process.exit(1); }
  const temp = tempPassword();
  const p = await pool();
  await p.request()
    .input('LoginName', sql.NVarChar(128), loginName(login)).input('DisplayName', sql.NVarChar(100), name)
    .input('SaleName', sql.NVarChar(100), saleName || null).input('Email', sql.NVarChar(200), null)
    .input('Roles', sql.NVarChar(400), JSON.stringify(list)).input('IsActive', sql.Bit, 1)
    .input('PasswordHash', sql.VarChar(200), hashPassword(temp)).input('ByUser', sql.NVarChar(100), 'tools/user-add')
    .execute('dbo.sp_Sys_SaveUser');
  console.log(`ผู้ใช้ ${loginName(login)} (${name}) บทบาท ${list.join(', ')}\nรหัสผ่านชั่วคราว : ${temp}\nเปิด /login.html แล้วเปลี่ยนรหัสผ่านตอนเข้าครั้งแรก`);
  await p.close(); process.exit(0);
})().catch(e => { console.error('ไม่สำเร็จ :', e.message); process.exit(1); });
