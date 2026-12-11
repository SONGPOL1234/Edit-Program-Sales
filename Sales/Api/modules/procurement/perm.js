/* สิทธิ์จัดซื้อ : อ่านได้ทุกคนที่เข้าระบบ (Sale ดูอย่างเดียว)
   ผู้ขายและใบสั่ง = เจ้าหน้าที่ ผู้จัดการ   รับของ = เจ้าหน้าที่ บัญชี ผู้จัดการ   จ่ายเจ้าหนี้ = บัญชี ผู้จัดการ
   อนุมัติใบสั่ง = ผู้จัดการเท่านั้น (ADMIN ไม่ผ่านอัตโนมัติ) ขั้น 2 ต้อง GM / MD ตรวจใน sp_Pd_ApprovePO
   วงเงินอนุมัติ = GM / MD */
const { need, needStrict, MANAGERS } = require('../../routes/auth');

module.exports = {
  PURCHASE: need('STAFF', ...MANAGERS),
  APPROVE: needStrict(...MANAGERS),
  RECEIVE: need('STAFF', 'ACCOUNT', ...MANAGERS),
  PAY: need('ACCOUNT', ...MANAGERS),
  SETTING: need('GM', 'MD'),
  ASK: need('SALE', 'STAFF', 'TECH', 'ACCOUNT', ...MANAGERS),
};
