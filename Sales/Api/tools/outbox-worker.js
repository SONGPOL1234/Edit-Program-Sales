/* ตัวส่งงานค้างจาก outbox : webhook / SMTP / LINE พร้อม retry แบบทวีคูณ
   รันรอบเดียว (ตั้ง SQL Agent / Task Scheduler ทุกนาที) :  node tools/outbox-worker.js
   รันวนเฝ้าตลอด (สำหรับพัฒนา) :                            node tools/outbox-worker.js --watch
   ช่องทางส่งและตัวแปรต่าง ๆ ใช้ร่วมกับ tools/outbound.js */
const { sql, pool } = require('../db');
const { configured, deliver } = require('./outbound');

const MAX_ATTEMPTS = Math.max(1, +process.env.OUTBOX_MAX_ATTEMPTS || 5);
const BACKOFF_MIN = Math.max(1, +process.env.OUTBOX_BACKOFF_MIN || 1);
const MAX_BACKOFF_MIN = 60;

function nextWaitMin(attempts) {
  const a = Math.max(0, Number(attempts) || 0);
  return Math.min(BACKOFF_MIN * Math.pow(2, a), MAX_BACKOFF_MIN);
}

async function drain() {
  const p = await pool();
  const ready = (await p.request().query("SELECT T = OBJECT_ID('dbo.Sys_Outbox')")).recordset[0];
  if (!ready.T) { console.log('ยังไม่ได้ติดตั้ง Outbox.sql'); return 0; }
  const rows = (await p.request().query(`
    SELECT TOP (50) OutboxID, EventType, RefNo, Payload, Attempts
    FROM dbo.Sys_Outbox WITH (UPDLOCK, READPAST)
    WHERE Status = 'PENDING' AND NextTryAt <= SYSDATETIME()
    ORDER BY OutboxID`)).recordset;
  let sent = 0;
  for (const row of rows) {
    const id = row.OutboxID;
    let payload = {};
    try { payload = row.Payload ? JSON.parse(row.Payload) : {}; } catch (_) { /* payload ไม่ครบ ยังใช้ค่าเริ่มต้นได้ */ }
    try {
      if (!configured()) throw new Error('ไม่ได้ตั้ง SMTP_HOST, NOTIFY_WEBHOOK หรือ LINE_TOKEN');
      /* e-Tax Invoice by Email : สร้าง PDF/A-3 ตอนส่ง (ข้อมูลล่าสุดของเอกสาร) แนบไปกับอีเมล */
      let attachments = null;
      if (payload.etax && payload.etax.kind && payload.etax.no) {
        const f = await require('../modules/finance/etax').pdfOf(payload.etax.kind, payload.etax.no);
        attachments = [{ name: f.name, type: 'application/pdf', bytes: f.bytes }];
      }
      const ch = await deliver({ to: payload.to || null, cc: payload.cc || null, subject: payload.subject || row.EventType, text: payload.text || '',
        attachments, mailOnly: !!payload.mailOnly });
      if (!ch.length) throw new Error('ไม่มีช่องทางที่ตรงข้อมูล (เช่น SMTP แต่ผู้รับไม่มีอีเมล)');
      await p.request().input('Id', sql.BigInt, id)
        .query("UPDATE dbo.Sys_Outbox SET Status = 'SENT', SentAt = SYSDATETIME(), LastError = NULL WHERE OutboxID = @Id");
      sent++; console.log('ส่งแล้ว', row.EventType, row.RefNo || '', ch.join('+'));
    } catch (e) {
      const msg = String(e.message || e).slice(0, 500);
      const wait = nextWaitMin(row.Attempts);
      await p.request().input('Id', sql.BigInt, id).input('Wait', sql.Int, wait)
        .input('Max', sql.Int, MAX_ATTEMPTS).input('Err', sql.NVarChar(500), msg)
        .query(`UPDATE dbo.Sys_Outbox SET Attempts = Attempts + 1,
          NextTryAt = DATEADD(MINUTE, @Wait, SYSDATETIME()), LastError = @Err,
          Status = CASE WHEN Attempts + 1 >= @Max THEN 'FAILED' ELSE 'PENDING' END
          WHERE OutboxID = @Id`);
      console.error('ยังส่งไม่ได้', row.EventType, row.RefNo || '', (row.Attempts + 1) >= MAX_ATTEMPTS ? '(เลิกแล้ว) ' + msg : msg + ' · ลองใหม่ใน ' + wait + ' นาที');
    }
  }
  return sent;
}

async function main() {
  const watch = process.argv.includes('--watch');
  while (true) {
    try { await drain(); } catch (e) { console.error('รอบล้มเหลว', e.message); }
    if (!watch) break;
    await new Promise(r => setTimeout(r, 30000));
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });