/* ข้อความ QR พร้อมเพย์ (มาตรฐาน EMVCo / Thai QR Payment) สำหรับพิมพ์บนใบแจ้งหนี้และใบวางบิล
   id : เลขผู้เสียภาษี / บัตรประชาชน 13 หลัก, เบอร์มือถือ 10 หลัก (0xxxxxxxxx) หรือ e-Wallet 15 หลัก
   amount : ยอดที่ให้ลูกค้าจ่าย (ไม่ใส่ = ลูกค้ากรอกยอดเอง)
   หมายเหตุ : QR แบบโอนพร้อมเพย์ (tag 29) ไม่มีช่องเลขอ้างอิงที่ธนาคารส่งกลับ  ถ้าต้องการจับคู่ด้วยเลขใบ ต้องใช้ Bill Payment (tag 30) ที่ธนาคารออกรหัสผู้รับให้ */
const f = (tag, v) => tag + String(v.length).padStart(2, '0') + v;

function crc16(s) {
  let crc = 0xFFFF;
  for (const b of Buffer.from(s, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function normalizeId(raw) {
  const id = String(raw || '').replace(/[^0-9]/g, '');
  if (id.length === 10 && id.startsWith('0')) return { type: '01', value: '0066' + id.slice(1) };   // เบอร์มือถือ → 0066xxxxxxxxx
  if (id.length === 13) return { type: '02', value: id };
  if (id.length === 15) return { type: '03', value: id };
  return null;
}

function payload(rawId, amount) {
  const id = normalizeId(rawId);
  if (!id) throw new Error('เลขพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก เลข 13 หลัก หรือ e-Wallet 15 หลัก');
  const amt = amount == null || amount === '' ? null : Math.round(Number(amount) * 100) / 100;
  if (amt != null && !(amt > 0 && amt < 1e10)) throw new Error('ยอดเงินไม่ถูกต้อง');
  let s = f('00', '01') + f('01', amt == null ? '11' : '12')
    + f('29', f('00', 'A000000677010111') + f(id.type, id.value))
    + f('58', 'TH') + f('53', '764') + (amt == null ? '' : f('54', amt.toFixed(2)));
  s += '6304';
  return s + crc16(s);
}

module.exports = { payload, crc16, normalizeId };
