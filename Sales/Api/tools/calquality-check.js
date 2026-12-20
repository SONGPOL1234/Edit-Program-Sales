/* ตรวจคุณภาพข้อมูลหลัง sync จาก CalLAB (B4) : mapping ไม่ครบ / field ว่าง แล้วแจ้งผ่าน outbox
   อ่านจากตารางใหม่ (Qt_Quotation / Qt_QuotationItem / St_ItemTrack) ที่เติมผ่าน CalLAB_Bridge.sql
   node tools/calquality-check.js
   node tools/calquality-check.js --dry-run */
const { enqueue } = require('./outbox');
const { reportSubscribers } = require('./recipients');
const { pool } = require('../db');

const CHECKS = [
  { title: 'ใบเสนอราคาไม่ระบุลูกค้า',
    sql: `SELECT COUNT(*) n FROM dbo.Qt_Quotation
          WHERE QStatus NOT IN ('DRAFT','CANCELLED')
            AND (NULLIF(LTRIM(RTRIM(CustomerID)),N'') IS NULL OR NULLIF(LTRIM(RTRIM(CustomerName)),N'') IS NULL OR CustomerName = N'(ไม่ระบุ)')` },
  { title: 'ใบเสนอราคาไม่ระบุ Sale (ControlBy)',
    sql: `SELECT COUNT(*) n FROM dbo.Qt_Quotation
          WHERE QStatus IN ('WAIT_PO','PO_RECEIVED','JOB_RECEIVED','INVOICED')
            AND NULLIF(LTRIM(RTRIM(ControlBy)),N'') IS NULL` },
  { title: 'ใบเสนอราคา Subject ไม่อยู่ในกลุ่มนับยอดขาย',
    sql: `SELECT COUNT(*) n FROM dbo.Qt_Quotation q
          WHERE q.QStatus NOT IN ('DRAFT','CANCELLED')
            AND NOT EXISTS (SELECT 1 FROM dbo.CL_SalesSubject s WHERE s.Subject = q.Subject)` },
  { title: 'รายการใบเสนอราคาไม่มีคำอธิบายหรือราคา',
    sql: `SELECT COUNT(*) n FROM dbo.Qt_QuotationItem
          WHERE NULLIF(LTRIM(RTRIM(Description)),N'') IS NULL OR UnitPrice IS NULL OR UnitPrice <= 0` },
  { title: 'งานสอบเทียบ (St_ItemTrack) ไม่มี CalID',
    sql: `SELECT COUNT(*) n FROM dbo.St_ItemTrack WHERE NULLIF(LTRIM(RTRIM(CalID)),N'') IS NULL` },
];

async function runOne(c) {
  try {
    const r = (await (await pool()).request().query(c.sql)).recordset[0];
    return { title: c.title, n: Number(r.n) || 0 };
  } catch (e) {
    console.error('ตรวจไม่ได้:', c.title, e.message);
    return { title: c.title, n: null };
  }
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const today = new Date().toISOString().slice(0, 10);
  const results = [];
  for (const c of CHECKS) results.push(await runOne(c));
  const bad = results.filter(r => r.n !== 0);
  const text = [
    `ตรวจคุณภาพข้อมูล CalLAB sync ${today}`,
    '',
    ...results.map(r => `- ${r.title}: ${r.n == null ? 'ตรวจไม่สำเร็จ' : r.n + ' รายการ'}`),
  ].join('\n');
  console.log(dry ? '[dry-run] ' + text : text);
  if (!bad.length) { console.log('ไม่พบปัญหา mapping/field ว่าง'); return; }
  if (dry) return;
  const failed = results.filter(r => r.n == null).map(r => `- ${r.title}`).join('\n');
  const body = text + (failed ? `\n\nรายการที่ตรวจไม่สำเร็จ:\n${failed}` : '');
  for (const p of await reportSubscribers('CALQUALITY')) {
    await enqueue('CALQUALITY', today, { to: p.Email, subject: `แจ้งเตือนคุณภาพข้อมูล CalLAB ${today}`, text: body });
    console.log('เข้าคิวให้', p.DisplayName, p.Email);
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });