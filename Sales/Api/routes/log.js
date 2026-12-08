/* บันทึกข้อผิดพลาดลง console และไฟล์ logs/server.log */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = path.join(__dirname, '..', 'logs');

function line(...parts) {
  const text = [new Date().toISOString(), ...parts.map(p => {
    if (p instanceof Error) return p.stack || p.message;
    return String(p);
  })].join(' ');
  console.error(text);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'server.log'), text + '\n');
  } catch (_) { /* ดิสก์เต็มก็ยังตอบผู้ใช้ได้ */ }
  return text;
}

const ref = () => crypto.randomBytes(4).toString('hex');

module.exports = { line, ref };
