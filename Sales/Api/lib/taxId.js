/* ตรวจเลขประจำตัวผู้เสียภาษี / บัตรประชาชน 13 หลัก (หลักที่ 13 เป็นเลขตรวจ)
   ย้ายจาก dbo.fn_Cus_TaxOk มาเป็น JS เพื่อให้ตรวจก่อนส่งและเทสต์แบบเดี่ยวได้
   กฎ : หลักที่ 1..12 คูณ 13..2 ตามลำดับ รวมแล้ว (11 - ผลรวม % 11) % 10 ต้องเท่ากับหลักที่ 13 */
function taxIdOk(v) {
  const s = String(v == null ? '' : v).trim();
  if (s.length !== 13 || !/^\d{13}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(s[12]);
}

module.exports = { taxIdOk };