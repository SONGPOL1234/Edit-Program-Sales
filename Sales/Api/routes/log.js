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

/* structured log : สำหรับเหตุการณ์ที่ต้องเชื่อมกับ request (req.id / ref) อ่านด้วยเครื่องมือได้ */
function json(fields) {
  const text = JSON.stringify({ ts: new Date().toISOString(), ...fields });
  console.error(text);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'server.log'), text + '\n');
  } catch (_) { /* ดิสก์เต็มก็ยังตอบผู้ใช้ได้ */ }
  return text;
}

module.exports = { line, ref, json };
