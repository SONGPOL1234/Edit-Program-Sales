/* แปลงจำนวนเงินเป็นตัวอักษรภาษาไทย (ใช้ในเอกสาร PDF)
   bahtText(1234.50) --> "หนึ่งพันสองร้อยสามสิบสี่บาทห้าสิบสตางค์" */
const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];

function part(s) {
  let out = '';
  s = String(+s);
  if (s.length > 6) return part(s.slice(0, -6)) + 'ล้าน' + part(s.slice(-6));
  for (let i = 0; i < s.length; i++) {
    const d = +s[i], p = s.length - i - 1;
    if (!d) continue;
    if (p === 1 && d === 1) out += 'สิบ';
    else if (p === 1 && d === 2) out += 'ยี่สิบ';
    else if (p === 0 && d === 1 && s.length > 1) out += 'เอ็ด';
    else out += D[d] + P[p];
  }
  return out;
}

function bahtText(v) {
  const [b, s] = (Math.round((+v || 0) * 100) / 100).toFixed(2).split('.');
  return (b === '0' ? 'ศูนย์บาท' : part(b) + 'บาท') + (+s ? part(s) + 'สตางค์' : 'ถ้วน');
}

module.exports = { bahtText };