/* รันไฟล์ SQL หนึ่งไฟล์ในโฟลเดอร์ Database (แยกด้วย GO) กับฐานที่ .env ชี้
   ใช้ตอนพัฒนา : ติดตั้งจริงใช้ Database/Install-Sales.ps1 เพื่อให้รันครบตามลำดับและตรวจ Verify_Schema
     npm run db:apply -- Quotation_Portal.sql            (เฉพาะฐาน TestKit)
     npm run db:apply -- Quotation_Portal.sql CalLAB     (ฐานอื่นต้องพิมพ์ชื่อฐานให้ตรง) */
const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('../db');

const file = process.argv[2];
const want = process.argv[3];
const dbDir = path.resolve(__dirname, '../../Database');

(async () => {
  if (!file) throw new Error('ระบุไฟล์ เช่น npm run db:apply -- Quotation_Portal.sql');
  const full = path.resolve(dbDir, file);
  if (path.dirname(full) !== dbDir || !full.endsWith('.sql') || !fs.existsSync(full)) throw new Error('ไม่พบไฟล์ ' + file + ' ในโฟลเดอร์ Database');
  const db = await pool();
  try {
    const { name, test } = (await db.request().query(
      "SELECT name=DB_NAME(), test=OBJECT_ID('dbo.zz_TestKit','U')")).recordset[0];
    if (want ? want !== name : !test) throw new Error(`ฐานปัจจุบันคือ ${name} : ระบุชื่อฐานปลายทางให้ตรงก่อนติดตั้ง`);
    const raw = fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
    const batches = raw.split(/^\s*GO\s*(?:--.*)?$/gim).map(s => s.trim()).filter(Boolean);
    for (const sqlText of batches) await db.request().batch(sqlText);
    console.log(`${file} -> ${name} (${batches.length} batch)`);
  } finally { await db.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
