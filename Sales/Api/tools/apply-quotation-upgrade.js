/* TestKit by default. For deployment pass the intended database name explicitly. */
const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('../db');

(async () => {
  const db = await pool();
  try {
    const { name, test } = (await db.request().query(
      "SELECT name=DB_NAME(), test=OBJECT_ID('dbo.zz_TestKit','U')")).recordset[0];
    if (process.argv[2] ? process.argv[2] !== name : !test) throw new Error('ระบุชื่อฐานปลายทางให้ตรงก่อนติดตั้ง');
    const raw = fs.readFileSync(path.join(__dirname, '../deploy/quotation-upgrade.sql'), 'utf8');
    const batches = raw.split(/^\s*GO\s*$/gim).map(s => s.trim()).filter(Boolean);
    for (const sqlText of batches) await db.request().batch(sqlText);
    console.log('Quotation upgrade (HUB/OTP):', name);
  } finally { await db.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
