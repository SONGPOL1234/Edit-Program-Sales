/* สรุปเช้าทางอีเมลของแต่ละคน (Usability_Common.sql ขั้น 68)
   ส่งเฉพาะคนที่เลือกรับเองที่หน้ามือถือ (Sys_UserPref brief.mail = '1') และมีอีเมลใน Sys_User  ค่าเริ่มต้นไม่ส่ง
   เนื้อหา : นัดวันนี้ (CRM + ติดตามใบเสนอราคา) ใบที่ถึงรอบติดตาม ใบที่ลูกค้าเปิดดูแล้วยังไม่ได้คุย แจ้งเตือนที่ยังไม่อ่าน
   ไม่มีอะไรเลย = ไม่ส่ง  เข้าคิว outbox (EventType BRIEF) แล้ว outbox-worker ส่งจริง
   APP_URL = ที่อยู่ของระบบ ใส่เป็นลิงก์ในอีเมล (เหมือน notify-send.js)
   รันทุกเช้า : node tools/morning-brief.js        ดูตัวอย่างไม่ส่ง : node tools/morning-brief.js --dry-run */
const { sql, pool } = require('../db');
const { enqueue } = require('./outbox');

const SK = col => `REPLACE(REPLACE(LOWER(${col}), N' ', N''), N'.', N'')`;
const money = v => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 0 });

async function people(p) {
  const ready = (await p.request().query(`SELECT P = OBJECT_ID('dbo.Sys_UserPref')`)).recordset[0];
  if (!ready.P) { console.log('ยังไม่ได้ติดตั้งฐานข้อมูลขั้น 68 (Usability_Common.sql)'); return []; }
  return (await p.request().query(`
    SELECT u.LoginName, u.DisplayName, u.SaleName, Email = LTRIM(RTRIM(u.Email))
    FROM dbo.Sys_UserPref f
    JOIN dbo.Sys_User u ON u.LoginName = f.LoginName AND u.IsActive = 1
    WHERE f.PrefKey = 'brief.mail' AND f.Value = '1' AND NULLIF(LTRIM(u.Email), '') IS NOT NULL
    ORDER BY u.LoginName`)).recordset;
}

async function briefOf(p, u) {
  const has = (await p.request().query(`
    SELECT F = OBJECT_ID('dbo.v_Qt_FollowState'), A = OBJECT_ID('dbo.Crm_Activity'), N = OBJECT_ID('dbo.Sys_Notify')`)).recordset[0];
  const r = p.request().input('L', sql.NVarChar(128), u.LoginName).input('S', sql.NVarChar(100), u.SaleName || '');
  const parts = [];
  if (has.A) parts.push(`
    SELECT TOP (20) a.CustomerNo, a.Subject, a.NextAction, a.QNNo
    FROM dbo.Crm_Activity a
    WHERE a.NextDate = CAST(GETDATE() AS DATE) AND a.DoneAt IS NULL AND a.VoidAt IS NULL
      AND (a.CreatedLogin = @L OR (@S <> N'' AND ${SK('a.SaleName')} = ${SK('@S')}))
    ORDER BY a.ActivityID;`); else parts.push('SELECT TOP (0) CustomerNo = NULL, Subject = NULL, NextAction = NULL, QNNo = NULL;');
  if (has.F) parts.push(`
    SELECT TOP (20) f.QNNo, f.CustomerName, f.QuoPrice, f.Why, f.NextFollow
    FROM dbo.v_Qt_FollowState f
    WHERE @S <> N'' AND ${SK('f.ControlBy')} = ${SK('@S')} AND (f.IsDue = 1 OR f.NextFollow = CAST(GETDATE() AS DATE))
    ORDER BY f.QuoPrice DESC;
    SELECT TOP (20) f.QNNo, f.CustomerName, f.QuoPrice, OpenLast = CONVERT(CHAR(10), CAST(f.OpenLast AS DATE), 23), f.Opens
    FROM dbo.v_Qt_FollowState f
    WHERE @S <> N'' AND ${SK('f.ControlBy')} = ${SK('@S')} AND f.OpenLast IS NOT NULL
      AND (f.LastContact IS NULL OR f.LastContact < CAST(f.OpenLast AS DATE))
    ORDER BY f.OpenLast DESC;`); else parts.push('SELECT TOP (0) QNNo = NULL; SELECT TOP (0) QNNo = NULL;');
  if (has.N) parts.push(`
    SELECT TOP (15) Title, Body FROM dbo.Sys_Notify WHERE LoginName = @L AND ReadAt IS NULL ORDER BY NotifyID DESC;
    SELECT N = COUNT(*) FROM dbo.Sys_Notify WHERE LoginName = @L AND ReadAt IS NULL;`); else parts.push('SELECT TOP (0) Title = NULL; SELECT N = 0;');
  const q = await r.query('SET NOCOUNT ON;' + parts.join('\n'));
  const [acts, due, opened, notes, nNote] = q.recordsets;
  return { acts, due, opened, notes, unread: (nNote[0] || {}).N || 0 };
}

function textOf(u, b, base) {
  const L = [`สวัสดีตอนเช้า ${u.DisplayName || u.LoginName}`, ''];
  const link = p => base ? base + p : p;
  if (b.acts.length) {
    L.push(`นัดวันนี้ ${b.acts.length} เรื่อง`);
    b.acts.forEach(a => L.push(`- ${a.CustomerNo || ''} ${a.NextAction || a.Subject || ''}${a.QNNo ? ' (' + a.QNNo + ')' : ''}`));
    L.push('');
  }
  if (b.due.length) {
    L.push(`ใบเสนอราคาที่ถึงรอบติดตาม ${b.due.length} ใบ`);
    b.due.forEach(x => L.push(`- ${x.QNNo} ${x.CustomerName || ''} ${money(x.QuoPrice)} บาท${x.Why ? ' · ' + x.Why : ''}`));
    L.push(link('/quotation/#f=FU'), '');
  }
  if (b.opened.length) {
    L.push(`ลูกค้าเปิดดูใบแล้วยังไม่ได้คุยต่อ ${b.opened.length} ใบ`);
    b.opened.forEach(x => L.push(`- ${x.QNNo} ${x.CustomerName || ''} เปิดล่าสุด ${x.OpenLast} (${x.Opens} ครั้ง)`));
    L.push(link('/quotation/#f=HOT'), '');
  }
  if (b.unread) {
    L.push(`แจ้งเตือนที่ยังไม่อ่าน ${b.unread} เรื่อง`);
    b.notes.forEach(x => L.push(`- ${x.Title}`));
    L.push('');
  }
  L.push('—', 'ส่งเพราะคุณเลือกรับสรุปเช้า ยกเลิกได้ที่หน้าออกพบลูกค้า (มือถือ) ' + link('/m/'));
  return L.join('\n');
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const base = (process.env.APP_URL || '').replace(/\/+$/, '');
  const p = await pool();
  const list = await people(p);
  if (!list.length) { console.log('ไม่มีผู้ที่เลือกรับสรุปเช้า'); return; }
  let sent = 0, empty = 0;
  const today = new Date().toLocaleDateString('sv-SE');
  for (const u of list) {
    const b = await briefOf(p, u);
    const n = b.acts.length + b.due.length + b.opened.length + b.unread;
    if (!n) { empty++; continue; }
    const subject = `สรุปเช้า ${today} : นัด ${b.acts.length} · ตามใบ ${b.due.length} · เปิดดูแล้ว ${b.opened.length} · แจ้งเตือน ${b.unread}`;
    const text = textOf(u, b, base);
    if (dry) { console.log(`--- ${u.LoginName} <${u.Email}>\n${subject}\n${text}\n`); continue; }
    await enqueue('BRIEF', u.LoginName + ':' + today, { to: u.Email, subject, text, mailOnly: true });
    sent++;
  }
  console.log(`สรุปเช้า : เข้าคิว ${sent} คน${empty ? ` · ไม่มีเรื่อง ${empty} คน (ไม่ส่ง)` : ''}`);
}

if (require.main === module) main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
module.exports = { briefOf, textOf, people };
