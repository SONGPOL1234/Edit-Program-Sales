/* ทดสอบข้อความเตือนประกันงานซ่อม (tools/warranty-reminder.js)
   logic ล้วน ไม่ต้องเปิด server และไม่เชื่อมฐาน  รัน : npm run test:warranty-reminder */
const { textFor, summaryText } = require('../tools/warranty-reminder');

let fail = 0;
const ok = (cond, name) => { if (cond) console.log('  PASS', name); else { fail++; console.log('  FAIL', name); } };

const rows = [
  { QNNo: 'QN-1001', CustomerName: 'ลูกค้า A', Model: 'Multimeter 3458A', SerialNo: 'SN-1', WEnd: '2026-12-25', DaysLeft: 5, WarrantyState: 'EXPIRING', Sale: 'น.ส. ศิริลักษณ์', Email: 'sirilak@x.co' },
  { QNNo: 'QN-1002', CustomerName: 'ลูกค้า B', Model: 'Scope', SerialNo: '', WEnd: '2026-11-30', DaysLeft: -20, WarrantyState: 'EXPIRED', Sale: 'น.ส. ศิริลักษณ์', Email: 'sirilak@x.co' },
];

console.log('ข้อความแจ้ง Sale');
const t = textFor('น.ส. ศิริลักษณ์', rows);
ok(t.split('\n')[0] === 'เรียน น.ส. ศิริลักษณ์', 'ขึ้นต้นด้วยคำทักทาย Sale');
ok(t.includes('QN-1001') && t.includes('QN-1002'), 'มีเลขใบทั้งสองรายการ');
ok(t.includes('ใกล้หมดอายุ:') && t.includes('หมดอายุแล้ว:'), 'แยกส่วนใกล้หมด / หมดอายุ');
ok(t.includes('เหลือ 5 วัน') && t.includes('หมดแล้ว 20 วัน'), 'บอกจำนวนวันที่เหลือ / หมดไปแล้ว');

console.log('สรุปผู้บริหาร');
const s = summaryText(rows);
ok(s.includes('ใกล้หมดอายุ 1 เครื่อง') && s.includes('หมดอายุแล้ว 1 เครื่อง'), 'สรุปจำนวนเครื่องใกล้หมด / หมดอายุ');
ok(s.includes('Multimeter 3458A') && s.includes('SN-1'), 'สรุปมีรุ่นและเลขเครื่อง');

console.log(fail ? `ผล: ไม่ผ่าน ${fail}` : 'ผล: ผ่าน');
process.exit(fail ? 1 : 0);