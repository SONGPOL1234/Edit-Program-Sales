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
    const sql = fs.readFileSync(path.join(__dirname, '../deploy/quotation-phase1.sql'), 'utf8');
    await db.request().batch(sql);
    console.log('Quotation Phase 1:', name);
  } finally { await db.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
