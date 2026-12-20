/* โมดูล crm : ลูกค้า งานของฉัน ไปป์ไลน์ งานรอ PO Recall สถานะงาน ความพึงพอใจและข้อร้องเรียน
   สต็อกสินค้าอยู่ที่โมดูล procurement  ข้อมูล KPI เซลล์สอบเทียบอยู่ที่โมดูล kpi
   เส้นทางอ่านเพิ่มเดิม (paths.js) ปิดแล้ว 20 ธ.ค. 2026 : ไม่มีหน้าจอเรียก และ log มีแต่ผู้ใช้ทดสอบ */
const api = require('./crm');
module.exports = {
  api,
  recall: require('./recall'),
  status: require('./status'),
  pipeline: require('./pipeline'),
  customer: require('./customer'),
  portal: require('./portal').publicRouter,
};
