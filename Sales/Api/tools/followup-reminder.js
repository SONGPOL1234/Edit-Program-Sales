/* เตือนติดตามใบเสนอราคารอ PO รายวัน (B1)
   อ่านวิว v_Qt_FollowUpDue (ครบ 7/14/30 วัน หรือถึง NextFollowDate ใน Qt_FollowUpLog)
   จับ Sale จาก ControlBy -> อีเมลจาก Rc_SaleContact / Kpi_SalesPerson แล้วเข้าคิว outbox ให้ Sale
   (worker ตามมาส่งจริงผ่าน SMTP / LINE / webhook ตามที่ตั้ง env ไว้)
   รันทุกเช้า : node tools/followup-reminder.js
   ดูตัวอย่าง : node tools/followup-reminder.js --dry-run */
const { pool } = require('../db');
const { enqueue } = require('./outbox');

async function dueRows() {
  const p = await pool();
  const ready = (await p.request().query(`
    SELECT V = OBJECT_ID('dbo.v_Qt_FollowUpDue'), C = OBJECT_ID('dbo.Rc_SaleContact')`)).recordset[0];
  if (!ready.V) { console.log('ยังไม่ได้ติดตั้ง Quotation_List.sql (ไม่มี v_Qt_FollowUpDue)'); return []; }
  return (await p.request().query(`
    SELECT d.QNNo, d.CustomerName, d.ControlBy, d.AgeDays, d.Reason, d.QuoPrice,
           Email = ISNULL(NULLIF(sc.Email, N''), NULLIF(kp.Email, N''))
    FROM dbo.v_Qt_FollowUpDue d
    LEFT JOIN dbo.Rc_SaleContact  sc ON sc.SaleName = d.ControlBy AND sc.IsActive = 1
    LEFT JOIN dbo.Kpi_SalesPerson kp ON kp.SaleName = d.ControlBy AND kp.IsActive = 1
    ORDER BY d.ControlBy, d.AgeDays DESC, d.QNNo`)).recordset;
}

function textFor(sale, list) {
  const m = n => Number(n || 0).toLocaleString('th-TH');
  const lines = [
    `เรียน ${sale}`,
    `มีใบเสนอราคาที่ต้องติดตามลูกค้าจำนวน ${list.length} ใบ กรุณาติดตามและบันทึกผลในหน้า Quotation List`,
    '',
  ];
  for (const r of list) {
    lines.push(`- ${r.QNNo}  ${r.CustomerName || ''}  มูลค่า ${m(r.QuoPrice)}  ${r.Reason || ''}`);
  }
  return lines.join('\n');
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const rows = await dueRows();
  if (!rows.length) { console.log('วันนี้ไม่มีใบเสนอราคาที่ต้องติดตาม'); return; }
  const by = new Map();
  for (const r of rows) {
    const key = r.ControlBy || '(ไม่มี Sale)';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(r);
  }
  let sent = 0, skipped = 0;
  for (const [sale, list] of by) {
    const email = list[0].Email;
    const text = textFor(sale, list);
    const subject = `[แจ้งเตือน] ใบเสนอราคารอ PO ที่ต้องติดตาม ${list.length} ใบ`;
    if (dry) {
      console.log(`--- ${sale} (${email || 'ไม่มีอีเมล'}) ${list.length} ใบ`);
      console.log(text);
      continue;
    }
    if (!email) { console.log('ข้าม', sale, '(ไม่มีอีเมลใน Rc_SaleContact / Kpi_SalesPerson)'); skipped++; continue; }
    await enqueue('FOLLOWUP', sale, { to: email, subject, text });
    console.log('เข้าคิวให้', sale, email, list.length, 'ใบ');
    sent++;
  }
  console.log(`เข้าคิวให้ Sale ${sent} คน${skipped ? ` ข้าม ${skipped} คน (ไม่มีอีเมล)` : ''}`);
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });