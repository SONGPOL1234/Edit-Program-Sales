/* ผู้ใช้ทดสอบ E2E : ค่าคงที่ที่ global-setup ใช้สร้าง และ spec ใช้พิมพ์ลงหน้าจอ
   ใช้เฉพาะฐาน TestKit (global-setup ตรวจ dbo.zz_TestKit ก่อนเสมอ) */
module.exports = {
  login: 'zz_t_e2e',
  password: 'E2ePass2026x',
  name: 'ผู้ทดสอบ E2E',
  role: 'ADMIN',
};