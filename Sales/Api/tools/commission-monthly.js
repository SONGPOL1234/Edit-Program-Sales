/* คำนวณค่าคอมมิชชันปลายเดือนอัตโนมัติ (B2)
   เรียก proc dbo.sp_Cus_CalculateCommission (ใน Database/CrmAccount_Rules.sql) แล้วแจ้งสรุปผ่าน outbox
   node tools/commission-monthly.js                 คำนวณเดือนก่อนหน้า แล้วแจ้ง
   node tools/commission-monthly.js --month=YYYY-MM คำนวณเดือนที่ระบุ
   node tools/commission-monthly.js --dry-run       แสดงผลโดยไม่ลงรายการและไม่แจ้ง */
const { sql, pool } = require('../db');
const { enqueue } = require('./outbox');
const { reportSubscribers } = require('./recipients');

function monthArg() {
  const a = process.argv.find(x => x.startsWith('--month='));
  if (!a) return null;
  const v = a.slice('--month='.length);
  if (!/^\d{4}-\d{2}$/.test(v)) { console.error('--month ต้องอยู่ในรูป YYYY-MM'); process.exit(1); }
  return v;
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const p = await pool();
  const ready = (await p.request().query(`SELECT P = OBJECT_ID('dbo.sp_Cus_CalculateCommission')`)).recordset[0];
  if (!ready.P) { console.log('ยังไม่ได้ติดตั้ง sp_Cus_CalculateCommission (รัน Database/CrmAccount_Rules.sql)'); process.exit(0); }
  const r = (await p.request()
    .input('YearMonth', sql.VarChar(7), monthArg())
    .input('PreviewOnly', sql.Bit, dry ? 1 : 0)
    .execute('dbo.sp_Cus_CalculateCommission')).recordset[0];
  const m = n => Number(n || 0).toLocaleString('th-TH');
  const text = [
    `สรุปค่าคอมมิชชันเดือน ${r.Month}`,
    `สร้างรายการใหม่ ${r.Created} รายการ  ฐานรวม ${m(r.BaseTotal)} บาท`,
    `ยอดคอมรวม ${m(r.CommTotal)} บาท  หัก ณ ที่จ่าย ${m(r.WHTTotal)} บาท`,
  ].join('\n');
  console.log(text);
  if (dry) return;
  if (Number(r.Created) === 0) { console.log('ไม่มีรายการใหม่ ไม่แจ้ง'); return; }
  const subject = `ค่าคอมมิชชันเดือน ${r.Month}`;
  for (const p of await reportSubscribers('COMMISSION')) {
    await enqueue('COMMISSION', r.Month, { to: p.Email, subject, text });
    console.log('เข้าคิวให้', p.DisplayName, p.Email);
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });