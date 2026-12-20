/* ส่งออกอีเมล SMTP, webhook หรือ LINE
   ไม่ตั้งค่าใดเลย = ไม่ส่ง และไม่ถือว่าล้มเหลว (รายการในระบบยังอยู่)
   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_FROM
   NOTIFY_WEBHOOK = URL ที่รับ JSON { subject, text }
   LINE_TOKEN + LINE_TO = LINE Messaging API push ไปกลุ่มหรือผู้ใช้คนเดียว */
const net = require('net');
const tls = require('tls');

function configured() {
  return !!(process.env.SMTP_HOST || process.env.NOTIFY_WEBHOOK || (process.env.LINE_TOKEN && process.env.LINE_TO));
}

/* เนื้ออีเมล : ข้อความล้วน หรือ multipart/mixed เมื่อมีไฟล์แนบ (attachments = [{ name, type, bytes }]) */
function mimeBody({ from, to, cc, subject, text, attachments }) {
  const b64 = s => Buffer.from(s).toString('base64');
  const fold = s => s.replace(/.{1,76}/g, '$&\r\n');
  const head = `From: ${from}\r\nTo: ${to}\r\n${cc ? `Cc: ${cc}\r\n` : ''}Subject: =?UTF-8?B?${b64(subject)}?=\r\nMIME-Version: 1.0\r\n`;
  const plain = String(text || '').replace(/^\./gm, '..');
  if (!attachments || !attachments.length) return head + `Content-Type: text/plain; charset=UTF-8\r\n\r\n${plain}\r\n`;
  const bound = 'sales-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  let out = head + `Content-Type: multipart/mixed; boundary="${bound}"\r\n\r\n`
    + `--${bound}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${fold(b64(plain))}`;
  for (const a of attachments) {
    const name = `=?UTF-8?B?${b64(a.name)}?=`;
    out += `--${bound}\r\nContent-Type: ${a.type || 'application/octet-stream'}; name="${name}"\r\nContent-Transfer-Encoding: base64\r\n`
      + `Content-Disposition: attachment; filename="${name}"\r\n\r\n${fold(Buffer.from(a.bytes).toString('base64'))}`;
  }
  return out + `--${bound}--\r\n`;
}

function smtpSend({ to, cc, subject, text, attachments }) {
  const host = process.env.SMTP_HOST;
  const port = +(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASSWORD || '';
  const from = process.env.SMTP_FROM || user;
  const implicit = port === 465;
  return new Promise((resolve, reject) => {
    const fail = e => reject(e);
    let sock = implicit ? tls.connect({ host, port, servername: host }) : net.connect(port, host);
    let buf = '';
    let stage = 'banner';
    const say = line => sock.write(line + '\r\n');
    const b64 = s => Buffer.from(s).toString('base64');
    const body = mimeBody({ from, to, cc, subject, text, attachments }) + '.\r\n';
    const rcpts = [to].concat(cc ? String(cc).split(/[,;]\s*/) : []).filter(Boolean);
    function step(code) {
      if (stage === 'banner' && code === 220) { stage = 'ehlo'; say('EHLO sales-api'); return; }
      if (stage === 'ehlo' && code === 250) {
        if (!implicit && port !== 25) { stage = 'tls'; say('STARTTLS'); return; }
        stage = user ? 'auth' : 'mail';
        if (user) say('AUTH LOGIN'); else say(`MAIL FROM:<${from}>`);
        return;
      }
      if (stage === 'tls' && code === 220) {
        const plain = sock;
        sock = tls.connect({ socket: plain, servername: host });
        sock.on('error', fail);
        buf = '';
        stage = 'ehlo2';
        sock.on('data', onData);
        say('EHLO sales-api');
        return;
      }
      if (stage === 'ehlo2' && code === 250) { stage = user ? 'auth' : 'mail'; if (user) say('AUTH LOGIN'); else say(`MAIL FROM:<${from}>`); return; }
      if (stage === 'auth' && code === 334) { stage = 'user'; say(b64(user)); return; }
      if (stage === 'user' && code === 334) { stage = 'pass'; say(b64(pass)); return; }
      if (stage === 'pass' && code === 235) { stage = 'mail'; say(`MAIL FROM:<${from}>`); return; }
      if (stage === 'mail' && code === 250) { stage = 'rcpt'; say(`RCPT TO:<${rcpts.shift()}>`); return; }
      if (stage === 'rcpt' && code === 250) { if (rcpts.length) { say(`RCPT TO:<${rcpts.shift()}>`); return; } stage = 'data'; say('DATA'); return; }
      if (stage === 'data' && code === 354) { stage = 'body'; sock.write(body); return; }
      if (stage === 'body' && code === 250) { stage = 'quit'; say('QUIT'); resolve(true); return; }
      if (stage === 'quit') return;
      reject(new Error('SMTP ' + code + ' ที่ขั้น ' + stage));
    }
    function onData(d) {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line.length < 4 || line[3] === '-') continue;
        const code = +line.slice(0, 3);
        if (!code) continue;
        try { step(code); } catch (e) { fail(e); }
      }
    }
    sock.on('data', onData);
    sock.on('error', fail);
  });
}

async function deliver({ to, cc, subject, text, attachments, mailOnly }) {
  /* mailOnly : เอกสารถึงลูกค้า (e-Tax / statement) ส่งทางอีเมลเท่านั้น ไม่ส่งต่อ webhook / LINE ของบริษัท */
  const sent = [];
  if (process.env.NOTIFY_WEBHOOK && !mailOnly) {
    const r = await fetch(process.env.NOTIFY_WEBHOOK, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: to || null, subject, text }),
    });
    if (!r.ok) throw new Error('webhook ' + r.status);
    sent.push('webhook');
  }
  if (process.env.LINE_TOKEN && process.env.LINE_TO && !mailOnly) {
    const r = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.LINE_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: process.env.LINE_TO, messages: [{ type: 'text', text: (subject + '\n' + text).slice(0, 4900) }] }),
    });
    if (!r.ok) throw new Error('LINE ' + r.status);
    sent.push('line');
  }
  if (process.env.SMTP_HOST && to) {
    await smtpSend({ to, cc, subject, text, attachments });
    sent.push('smtp');
  }
  return sent;
}

module.exports = { configured, deliver, mimeBody };
