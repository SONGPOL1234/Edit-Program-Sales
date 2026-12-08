/* สรุปผู้บริหารรายสัปดาห์
   node tools/weekly-report.js           พิมพ์และเก็บไฟล์ใน logs/
   node tools/weekly-report.js --send    ส่งให้ผู้จัดการทางช่องทางที่ตั้งไว้ */
const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { report } = require('../modules/ops/weekly');
const { configured, deliver } = require('./outbound');

function textOf(r) {
  const m = n => Number(n || 0).toLocaleString('th-TH');
  const lines = [
    `สรุปผู้บริหาร ณ ${r.asof}`,
    `ลูกหนี้ค้าง ${r.ar.openN} ใบ รวม ${m(r.ar.openAmt)} บาท  เกินกำหนด ${r.ar.overN} ใบ รวม ${m(r.ar.overAmt)} บาท`,
    `รออนุมัติใบเสนอราคา ${r.approvals} รายการ`,
    `ใบรอ PO ${r.waitPo} ใบ  ใกล้หมดอายุยืนราคา ${r.soon} ใบ`,
    `เลยวันนัดจ่าย ${r.payLate} ใบ`,
  ];
  if (r.overdue.length) {
    lines.push('', 'ใบเกินกำหนดยอดสูง:');
    for (const x of r.overdue) lines.push(`- ${x.no}  ${x.name}  ${m(x.amount)}  ครบ ${x.due || '-'}`);
  }
  return lines.join('\n');
}

async function main() {
  const r = await report();
  const text = textOf(r);
  console.log(text);
  const dir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `weekly-${r.asof}.txt`), text, 'utf8');
  if (!process.argv.includes('--send')) return;
  if (!configured()) { console.log('ไม่ได้ตั้งช่องทางส่ง จึงไม่ส่งอีเมล'); return; }
  const people = (await (await pool()).request().query(`
    SELECT DISTINCT u.Email, u.DisplayName
    FROM dbo.Sys_User u
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1
    WHERE u.IsActive = 1 AND u.Email IS NOT NULL AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD')`)).recordset;
  const targets = people.filter(p => p.Email);
  if (!targets.length) {
    await deliver({ to: null, subject: `สรุปผู้บริหาร ${r.asof}`, text });
    console.log('ไม่มีอีเมลผู้จัดการ ส่งผ่าน webhook / LINE อย่างเดียว');
    return;
  }
  for (const p of targets) {
    await deliver({ to: p.Email, subject: `สรุปผู้บริหาร ${r.asof}`, text });
    console.log('ส่งให้', p.DisplayName, p.Email);
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
