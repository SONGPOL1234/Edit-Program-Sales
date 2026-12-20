/* สรุปผู้บริหารรายสัปดาห์
   node tools/weekly-report.js           พิมพ์และเก็บไฟล์ใน logs/
   node tools/weekly-report.js --send    ส่งให้ผู้จัดการทางช่องทางที่ตั้งไว้ (ผู้รับตามบทบาทที่สมัครไว้) */
const fs = require('fs');
const path = require('path');
const { report } = require('../modules/ops/weekly');
const { enqueue } = require('./outbox');
const { reportSubscribers } = require('./recipients');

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
  const subject = `สรุปผู้บริหาร ${r.asof}`;
  const people = await reportSubscribers('WEEKLY');
  if (!people.length) {
    await enqueue('WEEKLY', r.asof, { to: null, subject, text });
    console.log('ไม่มีอีเมลผู้รับ ส่งผ่าน webhook / LINE อย่างเดียว');
    return;
  }
  for (const p of people) {
    await enqueue('WEEKLY', r.asof, { to: p.Email, subject, text });
    console.log('เข้าคิวให้', p.DisplayName, p.Email);
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });