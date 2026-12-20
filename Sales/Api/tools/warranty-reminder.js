/* เตือนประกันงานซ่อมใกล้หมด / เพิ่งหมด (จาก Repair_Warranty.sql)
   อ่านวิว v_Qt_RepairWarranty เฉพาะ WarrantyState EXPIRING / EXPIRED (ย้อนหลังไม่เกิน 12 เดือน)
   - ปกติ : จับ Sale จาก ControlBy (ถ้าไม่มีใช้ ReferSaleName) แล้วหาอีเมลจาก Rc_SaleContact / Kpi_SalesPerson
            เข้าคิว outbox ให้ Sale ติดตามลูกค้าเป็นรายคน (worker ส่งผ่าน SMTP / LINE / webhook)
   - --summary : ส่งสรุปรวมให้ผู้บริหารตามบทบาทที่สมัครรับรายงาน WARRANTY (Sys_ReportSubscription)
   รันทุกเช้า : node tools/warranty-reminder.js
   ดูตัวอย่าง : node tools/warranty-reminder.js --dry-run */
const { pool } = require('../db');
const { enqueue } = require('./outbox');
const { reportSubscribers } = require('./recipients');

async function dueRows() {
  const p = await pool();
  const ready = (await p.request().query(`
    SELECT V = OBJECT_ID('dbo.v_Qt_RepairWarranty'), C = OBJECT_ID('dbo.Rc_SaleContact')`)).recordset[0];
  if (!ready.V) { console.log('ยังไม่ได้ติดตั้ง Repair_Warranty.sql (ไม่มี v_Qt_RepairWarranty)'); return []; }
  return (await p.request().query(`
    ;WITH w AS (
      SELECT j.QNNo, j.CustomerName, j.Model, j.SerialNo, j.DaysLeft,
             WEnd = CONVERT(CHAR(10), j.WarrantyEnd, 23), j.WarrantyState,
             Sale = COALESCE(NULLIF(j.ControlBy, N''), NULLIF(j.ReferSaleName, N''))
      FROM dbo.v_Qt_RepairWarranty j
      WHERE j.WarrantyState IN (N'EXPIRING', N'EXPIRED')
        AND j.WarrantyEnd >= DATEADD(MONTH, -12, CAST(GETDATE() AS DATE))
    )
    SELECT w.QNNo, w.CustomerName, w.Model, w.SerialNo, w.WEnd, w.DaysLeft, w.WarrantyState, w.Sale,
           Email = ISNULL(NULLIF(sc.Email, N''), NULLIF(kp.Email, N''))
    FROM w
    LEFT JOIN dbo.Rc_SaleContact  sc ON sc.SaleName = w.Sale AND sc.IsActive = 1
    LEFT JOIN dbo.Kpi_SalesPerson kp ON kp.SaleName = w.Sale AND kp.IsActive = 1
    ORDER BY w.Sale, w.WarrantyState, w.WEnd, w.QNNo`)).recordset;
}

/* ข้อความแจ้ง Sale (รายคน) */
function textFor(sale, list) {
  const expiring = list.filter(x => x.WarrantyState === 'EXPIRING');
  const expired = list.filter(x => x.WarrantyState === 'EXPIRED');
  const lines = [
    `เรียน ${sale}`,
    `มีประกันงานซ่อมที่ต้องติดตามลูกค้าจำนวน ${list.length} เครื่อง (ใกล้หมดอายุ ${expiring.length} · หมดอายุแล้ว ${expired.length})`,
    '',
  ];
  const row = r => `- ${r.QNNo}  ${r.CustomerName || ''}  ${r.Model || ''}${r.SerialNo ? ' (' + r.SerialNo + ')' : ''}  ${r.DaysLeft > 0 ? 'เหลือ ' + r.DaysLeft + ' วัน' : 'หมดแล้ว ' + (-r.DaysLeft) + ' วัน'}  (${r.WEnd})`;
  if (expiring.length) { lines.push('ใกล้หมดอายุ:'); for (const r of expiring) lines.push(row(r)); lines.push(''); }
  if (expired.length) { lines.push('หมดอายุแล้ว:'); for (const r of expired) lines.push(row(r)); }
  return lines.join('\n');
}

/* สรุปรวมให้ผู้บริหาร */
function summaryText(rows) {
  const expiring = rows.filter(x => x.WarrantyState === 'EXPIRING');
  const expired = rows.filter(x => x.WarrantyState === 'EXPIRED');
  const lines = [
    'สรุปประกันงานซ่อม',
    `ใกล้หมดอายุ ${expiring.length} เครื่อง · หมดอายุแล้ว ${expired.length} เครื่อง`,
    '',
  ];
  const row = r => `- ${r.QNNo}  ${r.CustomerName || ''}  ${r.Model || ''}${r.SerialNo ? ' (' + r.SerialNo + ')' : ''}  ${r.DaysLeft > 0 ? 'เหลือ ' + r.DaysLeft + ' วัน' : 'หมดแล้ว ' + (-r.DaysLeft) + ' วัน'}  (${r.WEnd})`;
  if (expiring.length) {
    lines.push('ใกล้หมดอายุ:');
    for (const r of expiring.slice(0, 20)) lines.push(row(r));
    if (expiring.length > 20) lines.push(`  ...และอีก ${expiring.length - 20} เครื่อง`);
  }
  if (expired.length) {
    lines.push('', 'หมดอายุแล้ว:');
    for (const r of expired.slice(0, 20)) lines.push(row(r));
    if (expired.length > 20) lines.push(`  ...และอีก ${expired.length - 20} เครื่อง`);
  }
  return lines.join('\n');
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const summary = process.argv.includes('--summary');
  const rows = await dueRows();
  if (!rows.length) { console.log('วันนี้ไม่มีประกันงานซ่อมที่ต้องเตือน'); return; }

  if (summary) {
    const expiring = rows.filter(x => x.WarrantyState === 'EXPIRING').length;
    const expired = rows.filter(x => x.WarrantyState === 'EXPIRED').length;
    const text = summaryText(rows);
    const subject = `[แจ้งเตือน] ประกันงานซ่อมใกล้หมด ${expiring} หมดแล้ว ${expired}`;
    if (dry) { console.log(text); return; }
    const people = await reportSubscribers('WARRANTY');
    if (!people.length) {
      await enqueue('WARRANTY', 'summary', { to: null, subject, text });
      console.log('ไม่มีอีเมลผู้รับ ส่งผ่าน webhook / LINE อย่างเดียว');
      return;
    }
    for (const p of people) {
      await enqueue('WARRANTY', 'summary', { to: p.Email, subject, text });
      console.log('เข้าคิวสรุปให้', p.DisplayName, p.Email);
    }
    return;
  }

  const by = new Map();
  for (const r of rows) {
    const key = r.Sale || '(ไม่มี Sale)';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(r);
  }
  let sent = 0, skipped = 0;
  for (const [sale, list] of by) {
    const email = list[0].Email;
    const text = textFor(sale, list);
    const subject = `[แจ้งเตือน] ประกันงานซ่อมที่ต้องติดตาม ${list.length} เครื่อง`;
    if (dry) {
      console.log(`--- ${sale} (${email || 'ไม่มีอีเมล'}) ${list.length} เครื่อง`);
      console.log(text);
      continue;
    }
    if (!email) { console.log('ข้าม', sale, '(ไม่มีอีเมลใน Rc_SaleContact / Kpi_SalesPerson)'); skipped++; continue; }
    await enqueue('WARRANTY', sale, { to: email, subject, text });
    console.log('เข้าคิวให้', sale, email, list.length, 'เครื่อง');
    sent++;
  }
  console.log(`เข้าคิวให้ Sale ${sent} คน${skipped ? ` ข้าม ${skipped} คน (ไม่มีอีเมล)` : ''}`);
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
}

module.exports = { dueRows, textFor, summaryText };