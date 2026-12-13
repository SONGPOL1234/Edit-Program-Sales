/* ติดตั้งตารางสัญญาผู้ขายและไฟล์แนบใบสั่ง (Database/Procurement_Docs.sql) */
const fs = require('fs');
const path = require('path');
const { pool, sql } = require('../db');

const file = path.resolve(__dirname, '..', '..', 'Database', 'Procurement_Docs.sql');

(async () => {
  const raw = fs.readFileSync(file, 'utf8');
  const batches = raw.split(/^\s*GO\s*$/gim).map(s => s.trim()).filter(Boolean);
  const p = await pool();
  for (const b of batches) {
    await p.request().query(b);
  }
  const check = await p.request().query(`
    SELECT Contract = OBJECT_ID('dbo.Pd_SupplierContract'), PoFile = OBJECT_ID('dbo.Pd_PoFile'), Removed = OBJECT_ID('dbo.Pd_PoFileRemoved')`);
  console.log('ติดตั้งแล้ว', check.recordset[0]);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
